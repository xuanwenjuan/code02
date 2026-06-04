import { Shader, ShaderVersion, Branch, CompileResult, MergePreview, MergeResolution, VersionDiff, TimelineEntry, UserRole } from './types';

const API_BASE = 'http://localhost:3001/api';

const authHeaders = (userId: string, role: UserRole) => ({
  'Content-Type': 'application/json',
  'x-user-id': userId,
  'x-user-role': role
});

export const api = {
  getShaders: async (): Promise<Shader[]> => {
    const res = await fetch(`${API_BASE}/shaders`);
    if (!res.ok) throw new Error('Failed to fetch shaders');
    return res.json();
  },

  getShader: async (id: string): Promise<Shader> => {
    const res = await fetch(`${API_BASE}/shaders/${id}`);
    if (!res.ok) throw new Error('Failed to fetch shader');
    return res.json();
  },

  validateShaders: async (vertexShader: string, fragmentShader: string): Promise<CompileResult> => {
    const res = await fetch(`${API_BASE}/shaders/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vertex_shader: vertexShader,
        fragment_shader: fragmentShader
      })
    });
    if (!res.ok) throw new Error('Failed to validate shaders');
    return res.json();
  },

  // ===================== Branch APIs =====================

  getBranches: async (shaderId: string): Promise<Branch[]> => {
    const res = await fetch(`${API_BASE}/shaders/${shaderId}/branches`);
    if (!res.ok) throw new Error('Failed to fetch branches');
    return res.json();
  },

  createBranch: async (shaderId: string, name: string, fromBranchId?: string): Promise<Branch> => {
    const res = await fetch(`${API_BASE}/shaders/${shaderId}/branches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, from_branch_id: fromBranchId })
    });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || 'Failed to create branch');
    }
    return res.json();
  },

  deleteBranch: async (shaderId: string, branchId: string): Promise<void> => {
    const res = await fetch(`${API_BASE}/shaders/${shaderId}/branches/${branchId}`, {
      method: 'DELETE'
    });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || 'Failed to delete branch');
    }
  },

  previewMerge: async (shaderId: string, sourceBranchId: string, targetBranchId: string): Promise<MergePreview> => {
    const res = await fetch(`${API_BASE}/shaders/${shaderId}/branches/merge/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source_branch_id: sourceBranchId,
        target_branch_id: targetBranchId
      })
    });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || 'Failed to preview merge');
    }
    return res.json();
  },

  mergeBranch: async (
    shaderId: string,
    sourceBranchId: string,
    targetBranchId: string,
    resolutions?: MergeResolution[],
    mergedVertex?: string,
    mergedFragment?: string
  ): Promise<ShaderVersion> => {
    const body: any = {
      source_branch_id: sourceBranchId,
      target_branch_id: targetBranchId
    };
    if (resolutions && resolutions.length > 0) {
      body.resolutions = resolutions;
    }
    if (mergedVertex && mergedFragment) {
      body.merged_vertex = mergedVertex;
      body.merged_fragment = mergedFragment;
    }

    const res = await fetch(`${API_BASE}/shaders/${shaderId}/branches/merge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      const data = await res.json();
      if (data.compile_result) {
        const error = new Error(data.error || 'Merge failed due to compilation errors');
        (error as any).compileResult = data.compile_result;
        throw error;
      }
      throw new Error(data.error || 'Failed to merge branches');
    }
    return res.json();
  },

  getBranchHead: async (shaderId: string, branchId: string): Promise<ShaderVersion | null> => {
    try {
      const res = await fetch(`${API_BASE}/shaders/${shaderId}/branches/${branchId}/head`);
      if (!res.ok) return null;
      return res.json();
    } catch {
      return null;
    }
  },

  // ===================== Version APIs =====================

  getVersions: async (shaderId: string): Promise<ShaderVersion[]> => {
    const res = await fetch(`${API_BASE}/shaders/${shaderId}/versions`);
    if (!res.ok) throw new Error('Failed to fetch versions');
    return res.json();
  },

  getBranchVersions: async (shaderId: string, branchId: string): Promise<ShaderVersion[]> => {
    const res = await fetch(`${API_BASE}/shaders/${shaderId}/branches/${branchId}/versions`);
    if (!res.ok) throw new Error('Failed to fetch branch versions');
    return res.json();
  },

  getLatestVersion: async (shaderId: string, branchId?: string): Promise<ShaderVersion | null> => {
    try {
      const url = branchId
        ? `${API_BASE}/shaders/${shaderId}/versions/latest?branch_id=${branchId}`
        : `${API_BASE}/shaders/${shaderId}/versions/latest`;
      const res = await fetch(url);
      if (!res.ok) return null;
      return res.json();
    } catch {
      return null;
    }
  },

  getVersion: async (shaderId: string, versionId: string): Promise<ShaderVersion> => {
    const res = await fetch(`${API_BASE}/shaders/${shaderId}/versions/${versionId}`);
    if (!res.ok) throw new Error('Failed to fetch version');
    return res.json();
  },

  saveVersion: async (
    shaderId: string,
    vertexShader: string,
    fragmentShader: string,
    versionName: string,
    branchId?: string
  ): Promise<ShaderVersion> => {
    const res = await fetch(`${API_BASE}/shaders/${shaderId}/versions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vertex_shader: vertexShader,
        fragment_shader: fragmentShader,
        version_name: versionName,
        branch_id: branchId
      })
    });
    if (!res.ok) throw new Error('Failed to save version');
    return res.json();
  },

  createShader: async (name: string): Promise<Shader> => {
    const res = await fetch(`${API_BASE}/shaders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });
    if (!res.ok) throw new Error('Failed to create shader');
    return res.json();
  },

  getDefaultVertexShader: async (): Promise<string> => {
    const res = await fetch(`${API_BASE}/shaders/default/vertex`);
    const data = await res.json();
    return data.shader;
  },

  getDefaultFragmentShader: async (): Promise<string> => {
    const res = await fetch(`${API_BASE}/shaders/default/fragment`);
    const data = await res.json();
    return data.shader;
  },

  healthCheck: async (): Promise<boolean> => {
    try {
      const res = await fetch(`${API_BASE}/health`);
      return res.ok;
    } catch {
      return false;
    }
  },

  getVersionDiff: async (shaderId: string, versionId1: string, versionId2: string): Promise<VersionDiff> => {
    const res = await fetch(`${API_BASE}/shaders/${shaderId}/versions/${versionId1}/diff/${versionId2}`);
    if (!res.ok) throw new Error('Failed to fetch version diff');
    return res.json();
  },

  getBranchTimeline: async (shaderId: string, branchId: string): Promise<TimelineEntry[]> => {
    const res = await fetch(`${API_BASE}/shaders/${shaderId}/branches/${branchId}/timeline`);
    if (!res.ok) throw new Error('Failed to fetch timeline');
    return res.json();
  },

  createBranchWithAuth: async (shaderId: string, name: string, fromBranchId: string | undefined, userId: string, role: UserRole): Promise<Branch> => {
    const res = await fetch(`${API_BASE}/shaders/${shaderId}/branches`, {
      method: 'POST',
      headers: authHeaders(userId, role),
      body: JSON.stringify({ name, from_branch_id: fromBranchId })
    });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || 'Failed to create branch');
    }
    return res.json();
  },

  deleteBranchWithAuth: async (shaderId: string, branchId: string, userId: string, role: UserRole): Promise<void> => {
    const res = await fetch(`${API_BASE}/shaders/${shaderId}/branches/${branchId}`, {
      method: 'DELETE',
      headers: authHeaders(userId, role)
    });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || 'Failed to delete branch');
    }
  },

  mergeBranchWithAuth: async (
    shaderId: string,
    sourceBranchId: string,
    targetBranchId: string,
    userId: string,
    role: UserRole,
    resolutions?: MergeResolution[],
    force?: boolean
  ): Promise<ShaderVersion> => {
    const body: any = {
      source_branch_id: sourceBranchId,
      target_branch_id: targetBranchId
    };
    if (resolutions && resolutions.length > 0) body.resolutions = resolutions;
    if (force) body.force = true;

    const res = await fetch(`${API_BASE}/shaders/${shaderId}/branches/merge`, {
      method: 'POST',
      headers: authHeaders(userId, role),
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      const data = await res.json();
      if (data.compile_result) {
        const error = new Error(data.error || 'Merge failed');
        (error as any).compileResult = data.compile_result;
        throw error;
      }
      throw new Error(data.error || 'Failed to merge branches');
    }
    return res.json();
  }
};
