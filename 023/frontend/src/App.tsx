import { useState, useEffect, useCallback, useRef } from 'react';
import { ShaderEditor } from './components/ShaderEditor';
import { WebGLRenderer } from './components/WebGLRenderer';
import { VersionHistory } from './components/VersionHistory';
import { UserList } from './components/UserList';
import { BranchManager } from './components/BranchManager';
import { ConflictResolver } from './components/ConflictResolver';
import { VersionTimeline } from './components/VersionTimeline';
import { useWebSocket } from './hooks/useWebSocket';
import { api } from './api';
import { ShaderVersion, Branch, CompileResult, MergePreview, MergeResolution, ConflictLine, UserRole } from './types';

const DEFAULT_SHADER_ID = '00000000-0000-0000-0000-000000000000';

const defaultVertexShader = `attribute vec4 a_position;
attribute vec4 a_color;

uniform mat4 u_modelViewMatrix;
uniform mat4 u_projectionMatrix;

varying vec4 v_color;

void main() {
  gl_Position = u_projectionMatrix * u_modelViewMatrix * a_position;
  v_color = a_color;
}`;

const defaultFragmentShader = `precision mediump float;

varying vec4 v_color;

void main() {
  gl_FragColor = v_color;
}`;

function App() {
  const [vertexShader, setVertexShader] = useState(defaultVertexShader);
  const [fragmentShader, setFragmentShader] = useState(defaultFragmentShader);
  const [versions, setVersions] = useState<ShaderVersion[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [currentBranchId, setCurrentBranchId] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [serverStatus, setServerStatus] = useState<'checking' | 'online' | 'offline'>('checking');
  const [compileResult, setCompileResult] = useState<CompileResult | null>(null);
  const [mergePreview, setMergePreview] = useState<MergePreview | null>(null);
  const [mergeCompileResult, setMergeCompileResult] = useState<CompileResult | null>(null);
  const [timelineBranch, setTimelineBranch] = useState<Branch | null>(null);
  const saveTimeoutRef = useRef<NodeJS.Timeout>();
  const validateTimeoutRef = useRef<NodeJS.Timeout>();

  const {
    isConnected,
    userId,
    userName,
    currentBranch,
    role,
    users,
    remoteCursors,
    sendCursorPosition,
    renameUser,
    switchBranch,
    changeRole
  } = useWebSocket();

  const canModifyCurrentBranch = useCallback((): boolean => {
    if (role === 'admin') return true;
    const branch = branches.find(b => b.id === currentBranchId);
    if (!branch) return false;
    if (branch.is_default) return false;
    if (!branch.owner_id) return true;
    return branch.owner_id === userId;
  }, [role, branches, currentBranchId, userId]);

  const validateShaders = useCallback(async (vertex: string, fragment: string) => {
    if (serverStatus !== 'online') return;
    setIsValidating(true);
    try {
      const result = await api.validateShaders(vertex, fragment);
      setCompileResult(result);
    } catch (error) {
      console.error('Validation error:', error);
    } finally {
      setIsValidating(false);
    }
  }, [serverStatus]);

  useEffect(() => {
    if (validateTimeoutRef.current) {
      clearTimeout(validateTimeoutRef.current);
    }
    validateTimeoutRef.current = setTimeout(() => {
      validateShaders(vertexShader, fragmentShader);
    }, 1000);
    return () => {
      if (validateTimeoutRef.current) {
        clearTimeout(validateTimeoutRef.current);
      }
    };
  }, [vertexShader, fragmentShader, validateShaders]);

  const loadBranches = useCallback(async () => {
    try {
      const data = await api.getBranches(DEFAULT_SHADER_ID);
      setBranches(data);
      if (data.length > 0 && !currentBranchId) {
        const defaultBranch = data.find((b: Branch) => b.is_default) || data[0];
        setCurrentBranchId(defaultBranch.id);
        switchBranch(defaultBranch.name);
      }
    } catch (error) {
      console.error('Failed to load branches:', error);
    }
  }, [currentBranchId, switchBranch]);

  const loadVersions = useCallback(async (branchId?: string) => {
    try {
      let data: ShaderVersion[];
      if (branchId) {
        data = await api.getBranchVersions(DEFAULT_SHADER_ID, branchId);
      } else {
        data = await api.getVersions(DEFAULT_SHADER_ID);
      }
      setVersions(data);
    } catch (error) {
      console.error('Failed to load versions:', error);
    }
  }, []);

  useEffect(() => {
    const checkServer = async () => {
      const online = await api.healthCheck();
      setServerStatus(online ? 'online' : 'offline');
      if (online) {
        await loadBranches();
      }
    };
    checkServer();
  }, [loadBranches]);

  useEffect(() => {
    if (currentBranchId) {
      loadVersions(currentBranchId);
      const branch = branches.find(b => b.id === currentBranchId);
      if (branch && branch.vertex_shader && branch.fragment_shader) {
        setVertexShader(branch.vertex_shader);
        setFragmentShader(branch.fragment_shader);
      } else {
        api.getBranchHead(DEFAULT_SHADER_ID, currentBranchId).then((version) => {
          if (version) {
            setVertexShader(version.vertex_shader);
            setFragmentShader(version.fragment_shader);
          }
        });
      }
    }
  }, [currentBranchId]);

  const hasCompileErrors = compileResult && !compileResult.success;

  const handleSaveVersion = async () => {
    if (isSaving || !currentBranchId) return;

    if (!canModifyCurrentBranch()) {
      alert('⛔ 权限不足：普通用户只能修改个人分支');
      return;
    }

    await validateShaders(vertexShader, fragmentShader);
    if (hasCompileErrors) {
      const vertexErrors = compileResult?.vertex_errors?.filter(e => e.severity === 'error' && e.message && !e.message.includes('可能缺少分号') && !e.message.includes('正常')).length || 0;
      const fragmentErrors = compileResult?.fragment_errors?.filter(e => e.severity === 'error' && e.message && !e.message.includes('可能缺少分号') && !e.message.includes('正常')).length || 0;
      const totalErrors = vertexErrors + fragmentErrors;
      if (totalErrors > 0) {
        if (!window.confirm(`⚠️ 存在 ${totalErrors} 个编译错误，确定要保存吗？\n\n顶点着色器: ${vertexErrors} 个错误\n片元着色器: ${fragmentErrors} 个错误`)) {
          return;
        }
      }
    }

    const versionName = window.prompt('输入版本名称:', `v${versions.length + 1}`);
    if (!versionName || !versionName.trim()) return;

    setIsSaving(true);
    try {
      await api.saveVersion(
        DEFAULT_SHADER_ID,
        vertexShader,
        fragmentShader,
        versionName.trim(),
        currentBranchId
      );
      await loadVersions(currentBranchId);
      await loadBranches();
    } catch (error) {
      console.error('Failed to save version:', error);
      alert('保存版本失败，请检查后端服务是否运行');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRestoreVersion = (version: ShaderVersion) => {
    if (!canModifyCurrentBranch()) {
      alert('⛔ 权限不足：普通用户只能修改个人分支');
      return;
    }
    if (window.confirm(`恢复到版本 "${version.version_name}"？当前未保存的修改将丢失。`)) {
      setVertexShader(version.vertex_shader);
      setFragmentShader(version.fragment_shader);
    }
  };

  const handleCreateBranch = async () => {
    const branchName = window.prompt('输入新分支名称:');
    if (!branchName || !branchName.trim()) return;

    try {
      const newBranch = await api.createBranchWithAuth(
        DEFAULT_SHADER_ID,
        branchName.trim(),
        currentBranchId || undefined,
        userId,
        role
      );
      await loadBranches();
      handleSwitchBranch(newBranch);
    } catch (error: any) {
      alert(error.message || '创建分支失败');
    }
  };

  const handleSwitchBranch = (branch: Branch) => {
    setCurrentBranchId(branch.id);
    switchBranch(branch.name);
  };

  const handleDeleteBranch = async (branch: Branch) => {
    if (branch.is_default) {
      alert('不能删除默认分支');
      return;
    }
    if (!window.confirm(`确定删除分支 "${branch.name}"？该分支下的所有版本也将被删除。`)) return;

    try {
      await api.deleteBranchWithAuth(DEFAULT_SHADER_ID, branch.id, userId, role);
      if (branch.id === currentBranchId) {
        const defaultBranch = branches.find(b => b.is_default);
        if (defaultBranch) {
          handleSwitchBranch(defaultBranch);
        }
      }
      await loadBranches();
    } catch (error: any) {
      alert(error.message || '删除分支失败');
    }
  };

  const handleMergeBranch = async (sourceBranch: Branch) => {
    if (!currentBranchId) return;
    if (sourceBranch.id === currentBranchId) {
      alert('不能合并分支到自身');
      return;
    }

    const currentBranchObj = branches.find(b => b.id === currentBranchId);
    const canMergeTarget = role === 'admin' ||
      (!currentBranchObj?.is_default && (!currentBranchObj?.owner_id || currentBranchObj?.owner_id === userId));

    if (!canMergeTarget) {
      alert('⛔ 权限不足：只能合并到自己的分支');
      return;
    }

    const currentBranchName = currentBranchObj?.name || '当前分支';

    try {
      setMergeCompileResult(null);
      const preview = await api.previewMerge(
        DEFAULT_SHADER_ID,
        sourceBranch.id,
        currentBranchId
      );

      if (preview.hasConflicts) {
        if (role === 'admin') {
          const forceMerge = window.confirm(
            `合并 "${sourceBranch.name}" 到 "${currentBranchName}" 存在冲突！\n\n作为管理员，你可以选择：\n- 点击"确定"强制合并（来源覆盖目标）\n- 点击"取消"手动解决冲突`
          );
          if (forceMerge) {
            try {
              const mergedVersion = await api.mergeBranchWithAuth(
                DEFAULT_SHADER_ID,
                sourceBranch.id,
                currentBranchId,
                userId,
                role,
                undefined,
                true
              );
              setVertexShader(mergedVersion.vertex_shader);
              setFragmentShader(mergedVersion.fragment_shader);
              await loadVersions(currentBranchId);
              await loadBranches();
              alert(`✅ 强制合并成功！已将 "${sourceBranch.name}" 合并到 "${currentBranchName}"`);
              return;
            } catch (error: any) {
              alert(error.message || '强制合并失败');
              return;
            }
          }
        }
        setMergePreview(preview);
      } else {
        if (!window.confirm(
          `将分支 "${sourceBranch.name}" 的最新版本合并到 "${currentBranchName}"？\n\n无冲突，可以直接合并。`
        )) return;

        const mergedVersion = await api.mergeBranchWithAuth(
          DEFAULT_SHADER_ID,
          sourceBranch.id,
          currentBranchId,
          userId,
          role
        );
        setVertexShader(mergedVersion.vertex_shader);
        setFragmentShader(mergedVersion.fragment_shader);
        await loadVersions(currentBranchId);
        await loadBranches();
        alert(`✅ 合并成功！已将 "${sourceBranch.name}" 合并到 "${currentBranchName}"`);
      }
    } catch (error: any) {
      if ((error as any).compileResult) {
        setMergeCompileResult((error as any).compileResult);
      }
      alert(error.message || '合并分支失败');
    }
  };

  const handleResolveConflicts = async (
    resolutions: MergeResolution[],
    _vertex: string,
    _fragment: string
  ) => {
    if (!mergePreview || !currentBranchId) return;

    try {
      const sourceBranchId = mergePreview.source_branch.id;
      const sourceBranchName = mergePreview.source_branch.name;
      const targetBranchName = mergePreview.target_branch.name;

      const mergedVersion = await api.mergeBranchWithAuth(
        DEFAULT_SHADER_ID,
        sourceBranchId,
        currentBranchId,
        userId,
        role,
        resolutions
      );

      setVertexShader(mergedVersion.vertex_shader);
      setFragmentShader(mergedVersion.fragment_shader);
      setMergePreview(null);
      setMergeCompileResult(null);
      await loadVersions(currentBranchId);
      await loadBranches();
      alert(`✅ 合并成功！已将 "${sourceBranchName}" 合并到 "${targetBranchName}"`);
    } catch (error: any) {
      if ((error as any).compileResult) {
        setMergeCompileResult((error as any).compileResult);
        alert('⚠️ 合并后的代码存在编译错误，请重新解决冲突。');
      } else {
        alert(error.message || '合并分支失败');
      }
    }
  };

  const handleCancelMerge = () => {
    setMergePreview(null);
    setMergeCompileResult(null);
  };

  const handleTimelineSelect = (branch: Branch) => {
    setTimelineBranch(branch);
  };

  const handleTimelineVersionSelect = (version: ShaderVersion) => {
    setVertexShader(version.vertex_shader);
    setFragmentShader(version.fragment_shader);
  };

  const handleRoleToggle = () => {
    const newRole: UserRole = role === 'admin' ? 'user' : 'admin';
    changeRole(newRole);
  };

  const handleVertexCursorChange = useCallback((position: { lineNumber: number; column: number }) => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    saveTimeoutRef.current = setTimeout(() => {
      sendCursorPosition({
        ...position,
        editorType: 'vertex'
      });
    }, 100);
  }, [sendCursorPosition]);

  const handleFragmentCursorChange = useCallback((position: { lineNumber: number; column: number }) => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    saveTimeoutRef.current = setTimeout(() => {
      sendCursorPosition({
        ...position,
        editorType: 'fragment'
      });
    }, 100);
  }, [sendCursorPosition]);

  const currentBranchObj = branches.find(b => b.id === currentBranchId);

  const vertexErrors = compileResult?.vertex_errors || [];
  const fragmentErrors = compileResult?.fragment_errors || [];

  const vertexConflicts = mergePreview?.conflicts.find(c => c.editorType === 'vertex')?.conflicts || [];
  const fragmentConflicts = mergePreview?.conflicts.find(c => c.editorType === 'fragment')?.conflicts || [];

  const canEdit = canModifyCurrentBranch();

  return (
    <div style={{
      width: '100vw',
      height: '100vh',
      display: 'flex',
      flexDirection: 'column',
      background: '#11111b',
      overflow: 'hidden',
      fontFamily: 'system-ui, -apple-system, sans-serif'
    }}>
      <div style={{
        padding: '12px 20px',
        background: '#181825',
        borderBottom: '1px solid #313244',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between'
      }}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '12px'
        }}>
          <div style={{
            fontSize: '18px',
            fontWeight: 700,
            color: '#cdd6f4',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}>
            <span style={{ fontSize: '24px' }}>🎨</span>
            WebGL 着色器协同编辑系统
          </div>
          <div style={{
            padding: '4px 8px',
            background: serverStatus === 'online' ? 'rgba(34, 197, 94, 0.2)' : 'rgba(239, 68, 68, 0.2)',
            color: serverStatus === 'online' ? '#22c55e' : '#ef4444',
            fontSize: '11px',
            borderRadius: '4px',
            fontWeight: 500
          }}>
            {serverStatus === 'checking' ? '检查中...' :
             serverStatus === 'online' ? '后端在线' : '后端离线'}
          </div>
          {isValidating && (
            <div style={{
              padding: '4px 8px',
              background: 'rgba(249, 226, 175, 0.2)',
              color: '#f9e2af',
              fontSize: '11px',
              borderRadius: '4px',
              fontWeight: 500
            }}>
              🔍 验证中...
            </div>
          )}
          {currentBranchObj && (
            <div style={{
              padding: '4px 10px',
              background: 'rgba(166, 227, 161, 0.15)',
              color: '#a6e3a1',
              fontSize: '12px',
              borderRadius: '4px',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '4px'
            }}>
              🌿 {currentBranchObj.name}
            </div>
          )}
          {!canEdit && currentBranchId && (
            <div style={{
              padding: '4px 8px',
              background: 'rgba(243, 139, 168, 0.15)',
              color: '#f38ba8',
              fontSize: '11px',
              borderRadius: '4px',
              fontWeight: 500
            }}>
              🔒 只读
            </div>
          )}
        </div>

        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '10px'
        }}>
          <button
            onClick={handleRoleToggle}
            style={{
              padding: '4px 10px',
              background: role === 'admin' ? '#f38ba8' : '#45475a',
              color: role === 'admin' ? '#1e1e2e' : '#cdd6f4',
              border: 'none',
              borderRadius: '4px',
              fontSize: '11px',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.2s'
            }}
          >
            {role === 'admin' ? '👑 管理员' : '👤 普通用户'}
          </button>
          <button
            onClick={handleSaveVersion}
            disabled={isSaving || serverStatus !== 'online' || !currentBranchId || !canEdit}
            style={{
              padding: '8px 16px',
              background: isSaving ? '#6c7086' : !canEdit ? '#45475a' : hasCompileErrors ? '#f9e2af' : '#89b4fa',
              color: '#1e1e2e',
              border: 'none',
              borderRadius: '6px',
              fontSize: '13px',
              fontWeight: 600,
              cursor: isSaving || serverStatus !== 'online' || !currentBranchId || !canEdit ? 'not-allowed' : 'pointer',
              transition: 'all 0.2s',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
            onMouseEnter={(e) => {
              if (!isSaving && serverStatus === 'online' && currentBranchId && canEdit) {
                e.currentTarget.style.background = hasCompileErrors ? '#fab387' : '#b4befe';
              }
            }}
            onMouseLeave={(e) => {
              if (!isSaving && serverStatus === 'online' && currentBranchId && canEdit) {
                e.currentTarget.style.background = hasCompileErrors ? '#f9e2af' : '#89b4fa';
              }
            }}
          >
            <span>{canEdit ? '💾' : '🔒'}</span>
            {isSaving ? '保存中...' : !canEdit ? '只读分支' : hasCompileErrors ? '保存 (有警告)' : '保存版本'}
          </button>
        </div>
      </div>

      <BranchManager
        branches={branches}
        currentBranchId={currentBranchId}
        userId={userId}
        role={role}
        onSwitch={handleSwitchBranch}
        onCreate={handleCreateBranch}
        onDelete={handleDeleteBranch}
        onMerge={handleMergeBranch}
        onTimeline={handleTimelineSelect}
        disabled={serverStatus !== 'online'}
      />

      <UserList
        users={users}
        currentUserId={userId}
        currentUserName={userName}
        onRename={renameUser}
        isConnected={isConnected}
      />

      <div style={{
        flex: 1,
        display: 'flex',
        overflow: 'hidden'
      }}>
        <div style={{
          width: '50%',
          display: 'flex',
          flexDirection: 'column',
          borderRight: '1px solid #313244'
        }}>
          <div style={{
            flex: 1,
            borderBottom: '1px solid #313244'
          }}>
            <ShaderEditor
              type="vertex"
              value={vertexShader}
              onChange={setVertexShader}
              onCursorChange={handleVertexCursorChange}
              remoteCursors={remoteCursors}
              errors={vertexErrors}
              conflicts={vertexConflicts as ConflictLine[]}
              readOnly={!canEdit}
            />
          </div>
          <div style={{ flex: 1 }}>
            <ShaderEditor
              type="fragment"
              value={fragmentShader}
              onChange={setFragmentShader}
              onCursorChange={handleFragmentCursorChange}
              remoteCursors={remoteCursors}
              errors={fragmentErrors}
              conflicts={fragmentConflicts as ConflictLine[]}
              readOnly={!canEdit}
            />
          </div>
        </div>

        <div style={{
          flex: 1,
          display: 'flex',
          overflow: 'hidden'
        }}>
          <div style={{ flex: 1 }}>
            <WebGLRenderer
              vertexShaderSource={vertexShader}
              fragmentShaderSource={fragmentShader}
            />
          </div>
          <div style={{ width: '280px' }}>
            <VersionHistory
              versions={versions}
              onRestore={handleRestoreVersion}
            />
          </div>
        </div>
      </div>

      {mergePreview && (
        <ConflictResolver
          mergePreview={mergePreview}
          onResolve={handleResolveConflicts}
          onCancel={handleCancelMerge}
          compileResult={mergeCompileResult}
        />
      )}

      {timelineBranch && (
        <VersionTimeline
          shaderId={DEFAULT_SHADER_ID}
          branchId={timelineBranch.id}
          branchName={timelineBranch.name}
          onVersionSelect={handleTimelineVersionSelect}
          onClose={() => setTimelineBranch(null)}
        />
      )}
    </div>
  );
}

export default App;
