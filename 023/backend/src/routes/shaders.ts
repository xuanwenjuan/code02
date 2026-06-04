import { Router, Request, Response } from 'express';
import pool from '../db';
import { v4 as uuidv4 } from 'uuid';
import { simulateGPUCompile, generateMergePreview, resolveConflicts, computeVersionDiff } from '../utils/shaderUtils';
import { MergeResolution, UserRole } from '../types';

const router = Router();
const DEFAULT_SHADER_ID = '00000000-0000-0000-0000-000000000000';

const getUserRole = (req: Request): UserRole => {
  const role = req.headers['x-user-role'] as string;
  return role === 'admin' ? 'admin' : 'user';
};

const getUserId = (req: Request): string => {
  return (req.headers['x-user-id'] as string) || 'anonymous';
};

const canModifyBranch = (userId: string, branch: any, role: UserRole): boolean => {
  if (role === 'admin') return true;
  if (branch.is_default) return false;
  if (!branch.owner_id) return true;
  return branch.owner_id === userId;
};

router.get('/', async (req: Request, res: Response) => {
  try {
    const result = await pool.query('SELECT * FROM shaders ORDER BY created_at DESC');
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching shaders:', error);
    res.status(500).json({ error: 'Failed to fetch shaders' });
  }
});

router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const result = await pool.query('SELECT * FROM shaders WHERE id = $1', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Shader not found' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error fetching shader:', error);
    res.status(500).json({ error: 'Failed to fetch shader' });
  }
});

router.post('/', async (req: Request, res: Response) => {
  try {
    const { name } = req.body;
    if (!name) {
      return res.status(400).json({ error: 'Name is required' });
    }

    const id = uuidv4();
    const result = await pool.query(
      'INSERT INTO shaders (id, name) VALUES ($1, $2) RETURNING *',
      [id, name]
    );

    const branchId = uuidv4();
    await pool.query(
      'INSERT INTO branches (id, shader_id, name, is_default) VALUES ($1, $2, $3, $4)',
      [branchId, id, 'main', true]
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Error creating shader:', error);
    res.status(500).json({ error: 'Failed to create shader' });
  }
});

// ===================== Branch Routes =====================

router.get('/:shaderId/branches', async (req: Request, res: Response) => {
  try {
    const { shaderId } = req.params;
    const result = await pool.query(
      `SELECT b.*, sv.vertex_shader, sv.fragment_shader, sv.version_name as head_version_name
       FROM branches b
       LEFT JOIN shader_versions sv ON b.head_version_id = sv.id
       WHERE b.shader_id = $1
       ORDER BY b.is_default DESC, b.created_at ASC`,
      [shaderId]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching branches:', error);
    res.status(500).json({ error: 'Failed to fetch branches' });
  }
});

router.post('/:shaderId/branches', async (req: Request, res: Response) => {
  try {
    const { shaderId } = req.params;
    const { name, from_branch_id } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Branch name is required' });
    }

    const existing = await pool.query(
      'SELECT * FROM branches WHERE shader_id = $1 AND name = $2',
      [shaderId, name.trim()]
    );
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'Branch name already exists' });
    }

    let headVersionId = null;
    if (from_branch_id) {
      const sourceBranch = await pool.query(
        'SELECT head_version_id FROM branches WHERE id = $1 AND shader_id = $2',
        [from_branch_id, shaderId]
      );
      if (sourceBranch.rows.length > 0) {
        headVersionId = sourceBranch.rows[0].head_version_id;
      }
    } else {
      const defaultBranch = await pool.query(
        'SELECT head_version_id FROM branches WHERE shader_id = $1 AND is_default = true',
        [shaderId]
      );
      if (defaultBranch.rows.length > 0) {
        headVersionId = defaultBranch.rows[0].head_version_id;
      }
    }

    const branchId = uuidv4();
    const ownerId = getUserId(req);
    const result = await pool.query(
      'INSERT INTO branches (id, shader_id, name, head_version_id, is_default, owner_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
      [branchId, shaderId, name.trim(), headVersionId, false, ownerId]
    );

    if (headVersionId) {
      const sourceVersion = await pool.query(
        'SELECT vertex_shader, fragment_shader, version_name FROM shader_versions WHERE id = $1',
        [headVersionId]
      );
      if (sourceVersion.rows.length > 0) {
        const versionId = uuidv4();
        await pool.query(
          'INSERT INTO shader_versions (id, shader_id, branch_id, vertex_shader, fragment_shader, version_name) VALUES ($1, $2, $3, $4, $5, $6)',
          [versionId, shaderId, branchId, sourceVersion.rows[0].vertex_shader, sourceVersion.rows[0].fragment_shader, `Branch: ${name.trim()}`]
        );
        await pool.query(
          'UPDATE branches SET head_version_id = $1 WHERE id = $2',
          [versionId, branchId]
        );
        result.rows[0].head_version_id = versionId;
      }
    }

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Error creating branch:', error);
    res.status(500).json({ error: 'Failed to create branch' });
  }
});

router.delete('/:shaderId/branches/:branchId', async (req: Request, res: Response) => {
  try {
    const { shaderId, branchId } = req.params;
    const role = getUserRole(req);
    const userId = getUserId(req);

    const branch = await pool.query(
      'SELECT * FROM branches WHERE id = $1 AND shader_id = $2',
      [branchId, shaderId]
    );
    if (branch.rows.length === 0) {
      return res.status(404).json({ error: 'Branch not found' });
    }
    if (branch.rows[0].is_default) {
      return res.status(400).json({ error: 'Cannot delete the default branch' });
    }
    if (!canModifyBranch(userId, branch.rows[0], role)) {
      return res.status(403).json({ error: 'Permission denied: cannot delete this branch' });
    }

    await pool.query('DELETE FROM branches WHERE id = $1', [branchId]);
    res.json({ message: 'Branch deleted successfully' });
  } catch (error) {
    console.error('Error deleting branch:', error);
    res.status(500).json({ error: 'Failed to delete branch' });
  }
});

router.post('/:shaderId/branches/merge/preview', async (req: Request, res: Response) => {
  try {
    const { shaderId } = req.params;
    const { source_branch_id, target_branch_id } = req.body;

    if (!source_branch_id || !target_branch_id) {
      return res.status(400).json({ error: 'source_branch_id and target_branch_id are required' });
    }
    if (source_branch_id === target_branch_id) {
      return res.status(400).json({ error: 'Cannot merge a branch into itself' });
    }

    const sourceBranch = await pool.query(
      'SELECT * FROM branches WHERE id = $1 AND shader_id = $2',
      [source_branch_id, shaderId]
    );
    if (sourceBranch.rows.length === 0 || !sourceBranch.rows[0].head_version_id) {
      return res.status(404).json({ error: 'Source branch not found or has no versions' });
    }

    const targetBranch = await pool.query(
      'SELECT * FROM branches WHERE id = $1 AND shader_id = $2',
      [target_branch_id, shaderId]
    );
    if (targetBranch.rows.length === 0) {
      return res.status(404).json({ error: 'Target branch not found' });
    }

    const sourceVersion = await pool.query(
      'SELECT vertex_shader, fragment_shader FROM shader_versions WHERE id = $1',
      [sourceBranch.rows[0].head_version_id]
    );
    if (sourceVersion.rows.length === 0) {
      return res.status(404).json({ error: 'Source version not found' });
    }

    let targetVertex = '', targetFragment = '';
    if (targetBranch.rows[0].head_version_id) {
      const targetVersion = await pool.query(
        'SELECT vertex_shader, fragment_shader FROM shader_versions WHERE id = $1',
        [targetBranch.rows[0].head_version_id]
      );
      if (targetVersion.rows.length > 0) {
        targetVertex = targetVersion.rows[0].vertex_shader;
        targetFragment = targetVersion.rows[0].fragment_shader;
      }
    }

    const preview = generateMergePreview(
      sourceVersion.rows[0].vertex_shader,
      targetVertex,
      sourceVersion.rows[0].fragment_shader,
      targetFragment
    );

    res.json({
      source_branch: sourceBranch.rows[0],
      target_branch: targetBranch.rows[0],
      ...preview
    });
  } catch (error) {
    console.error('Error previewing merge:', error);
    res.status(500).json({ error: 'Failed to preview merge' });
  }
});

router.post('/:shaderId/branches/merge', async (req: Request, res: Response) => {
  try {
    const { shaderId } = req.params;
    const { source_branch_id, target_branch_id, resolutions, merged_vertex, merged_fragment, force } = req.body;
    const role = getUserRole(req);
    const userId = getUserId(req);

    if (!source_branch_id || !target_branch_id) {
      return res.status(400).json({ error: 'source_branch_id and target_branch_id are required' });
    }

    if (source_branch_id === target_branch_id) {
      return res.status(400).json({ error: 'Cannot merge a branch into itself' });
    }

    const sourceBranch = await pool.query(
      'SELECT * FROM branches WHERE id = $1 AND shader_id = $2',
      [source_branch_id, shaderId]
    );
    if (sourceBranch.rows.length === 0) {
      return res.status(404).json({ error: 'Source branch not found' });
    }

    const targetBranch = await pool.query(
      'SELECT * FROM branches WHERE id = $1 AND shader_id = $2',
      [target_branch_id, shaderId]
    );
    if (targetBranch.rows.length === 0) {
      return res.status(404).json({ error: 'Target branch not found' });
    }

    if (!canModifyBranch(userId, targetBranch.rows[0], role)) {
      return res.status(403).json({ error: 'Permission denied: you can only merge into your own branches' });
    }

    if (force && role !== 'admin') {
      return res.status(403).json({ error: 'Permission denied: only admins can force merge' });
    }

    if (!sourceBranch.rows[0].head_version_id) {
      return res.status(400).json({ error: 'Source branch has no versions to merge' });
    }

    const sourceVersion = await pool.query(
      'SELECT * FROM shader_versions WHERE id = $1',
      [sourceBranch.rows[0].head_version_id]
    );
    if (sourceVersion.rows.length === 0) {
      return res.status(404).json({ error: 'Source version not found' });
    }

    let finalVertex = sourceVersion.rows[0].vertex_shader;
    let finalFragment = sourceVersion.rows[0].fragment_shader;

    if (resolutions && Array.isArray(resolutions) && resolutions.length > 0) {
      let targetVertex = '', targetFragment = '';
      if (targetBranch.rows[0].head_version_id) {
        const targetVersion = await pool.query(
          'SELECT vertex_shader, fragment_shader FROM shader_versions WHERE id = $1',
          [targetBranch.rows[0].head_version_id]
        );
        if (targetVersion.rows.length > 0) {
          targetVertex = targetVersion.rows[0].vertex_shader;
          targetFragment = targetVersion.rows[0].fragment_shader;
        }
      }
      finalVertex = resolveConflicts(
        sourceVersion.rows[0].vertex_shader,
        targetVertex,
        resolutions,
        'vertex'
      );
      finalFragment = resolveConflicts(
        sourceVersion.rows[0].fragment_shader,
        targetFragment,
        resolutions,
        'fragment'
      );
    } else if (merged_vertex && merged_fragment) {
      finalVertex = merged_vertex;
      finalFragment = merged_fragment;
    }

    const compileResult = simulateGPUCompile(finalVertex, finalFragment);
    if (!compileResult.success) {
      return res.status(422).json({
        error: 'Shader compilation failed after merge',
        compile_result: compileResult
      });
    }

    const versionId = uuidv4();
    const mergeVersionName = `Merge ${sourceBranch.rows[0].name} -> ${targetBranch.rows[0].name}`;
    const newVersion = await pool.query(
      'INSERT INTO shader_versions (id, shader_id, branch_id, vertex_shader, fragment_shader, version_name) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
      [
        versionId,
        shaderId,
        target_branch_id,
        finalVertex,
        finalFragment,
        mergeVersionName
      ]
    );

    await pool.query(
      'UPDATE branches SET head_version_id = $1 WHERE id = $2',
      [versionId, target_branch_id]
    );

    res.status(201).json(newVersion.rows[0]);
  } catch (error) {
    console.error('Error merging branches:', error);
    res.status(500).json({ error: 'Failed to merge branches' });
  }
});

router.get('/:shaderId/versions/:versionId1/diff/:versionId2', async (req: Request, res: Response) => {
  try {
    const { shaderId, versionId1, versionId2 } = req.params;

    const v1 = await pool.query(
      'SELECT vertex_shader, fragment_shader FROM shader_versions WHERE id = $1 AND shader_id = $2',
      [versionId1, shaderId]
    );
    if (v1.rows.length === 0) {
      return res.status(404).json({ error: 'Version 1 not found' });
    }

    const v2 = await pool.query(
      'SELECT vertex_shader, fragment_shader FROM shader_versions WHERE id = $1 AND shader_id = $2',
      [versionId2, shaderId]
    );
    if (v2.rows.length === 0) {
      return res.status(404).json({ error: 'Version 2 not found' });
    }

    const diff = computeVersionDiff(v1.rows[0], v2.rows[0]);
    res.json(diff);
  } catch (error) {
    console.error('Error computing diff:', error);
    res.status(500).json({ error: 'Failed to compute diff' });
  }
});

router.get('/:shaderId/branches/:branchId/timeline', async (req: Request, res: Response) => {
  try {
    const { shaderId, branchId } = req.params;
    const result = await pool.query(
      'SELECT id, shader_id, branch_id, version_name, created_at FROM shader_versions WHERE shader_id = $1 AND branch_id = $2 ORDER BY created_at ASC',
      [shaderId, branchId]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching timeline:', error);
    res.status(500).json({ error: 'Failed to fetch timeline' });
  }
});

router.post('/validate', async (req: Request, res: Response) => {
  try {
    const { vertex_shader, fragment_shader } = req.body;

    if (!vertex_shader || !fragment_shader) {
      return res.status(400).json({ error: 'vertex_shader and fragment_shader are required' });
    }

    const result = simulateGPUCompile(vertex_shader, fragment_shader);
    res.json(result);
  } catch (error) {
    console.error('Error validating shader:', error);
    res.status(500).json({ error: 'Failed to validate shader' });
  }
});

router.get('/:shaderId/branches/:branchId/head', async (req: Request, res: Response) => {
  try {
    const { shaderId, branchId } = req.params;
    const branch = await pool.query(
      'SELECT * FROM branches WHERE id = $1 AND shader_id = $2',
      [branchId, shaderId]
    );
    if (branch.rows.length === 0) {
      return res.status(404).json({ error: 'Branch not found' });
    }
    if (!branch.rows[0].head_version_id) {
      return res.status(404).json({ error: 'Branch has no versions' });
    }

    const result = await pool.query(
      'SELECT * FROM shader_versions WHERE id = $1',
      [branch.rows[0].head_version_id]
    );
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error fetching branch head:', error);
    res.status(500).json({ error: 'Failed to fetch branch head' });
  }
});

// ===================== Version Routes =====================

router.get('/:shaderId/branches/:branchId/versions', async (req: Request, res: Response) => {
  try {
    const { shaderId, branchId } = req.params;
    const result = await pool.query(
      'SELECT * FROM shader_versions WHERE shader_id = $1 AND branch_id = $2 ORDER BY created_at DESC',
      [shaderId, branchId]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching versions:', error);
    res.status(500).json({ error: 'Failed to fetch versions' });
  }
});

router.get('/:id/versions', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'SELECT * FROM shader_versions WHERE shader_id = $1 ORDER BY created_at DESC',
      [id]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Error fetching versions:', error);
    res.status(500).json({ error: 'Failed to fetch versions' });
  }
});

router.get('/:id/versions/latest', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { branch_id } = req.query;

    let query = 'SELECT * FROM shader_versions WHERE shader_id = $1';
    const params: string[] = [id];

    if (branch_id) {
      query += ' AND branch_id = $2';
      params.push(branch_id as string);
    }

    query += ' ORDER BY created_at DESC LIMIT 1';

    const result = await pool.query(query, params);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'No versions found' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error fetching latest version:', error);
    res.status(500).json({ error: 'Failed to fetch latest version' });
  }
});

router.get('/:id/versions/:versionId', async (req: Request, res: Response) => {
  try {
    const { id, versionId } = req.params;
    const result = await pool.query(
      'SELECT * FROM shader_versions WHERE shader_id = $1 AND id = $2',
      [id, versionId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Version not found' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error fetching version:', error);
    res.status(500).json({ error: 'Failed to fetch version' });
  }
});

router.post('/:id/versions', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { vertex_shader, fragment_shader, version_name, branch_id } = req.body;

    if (!vertex_shader || !fragment_shader || !version_name) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const shaderResult = await pool.query('SELECT * FROM shaders WHERE id = $1', [id]);
    if (shaderResult.rows.length === 0) {
      return res.status(404).json({ error: 'Shader not found' });
    }

    let targetBranchId = branch_id;
    if (!targetBranchId) {
      const defaultBranch = await pool.query(
        'SELECT id FROM branches WHERE shader_id = $1 AND is_default = true',
        [id]
      );
      if (defaultBranch.rows.length > 0) {
        targetBranchId = defaultBranch.rows[0].id;
      } else {
        return res.status(400).json({ error: 'No branch specified and no default branch found' });
      }
    }

    const versionId = uuidv4();
    const result = await pool.query(
      'INSERT INTO shader_versions (id, shader_id, branch_id, vertex_shader, fragment_shader, version_name) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
      [versionId, id, targetBranchId, vertex_shader, fragment_shader, version_name]
    );

    await pool.query(
      'UPDATE branches SET head_version_id = $1 WHERE id = $2',
      [versionId, targetBranchId]
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Error saving version:', error);
    res.status(500).json({ error: 'Failed to save version' });
  }
});

router.get('/default/vertex', (req: Request, res: Response) => {
  res.json({
    shader: `attribute vec4 a_position;
attribute vec4 a_color;

uniform mat4 u_modelViewMatrix;
uniform mat4 u_projectionMatrix;

varying vec4 v_color;

void main() {
  gl_Position = u_projectionMatrix * u_modelViewMatrix * a_position;
  v_color = a_color;
}`
  });
});

router.get('/default/fragment', (req: Request, res: Response) => {
  res.json({
    shader: `precision mediump float;

varying vec4 v_color;

void main() {
  gl_FragColor = v_color;
}`
  });
});

export default router;
