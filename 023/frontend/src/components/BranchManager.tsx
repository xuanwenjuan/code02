import { Branch, UserRole } from '../types';

interface BranchManagerProps {
  branches: Branch[];
  currentBranchId: string;
  userId: string;
  role: UserRole;
  onSwitch: (branch: Branch) => void;
  onCreate: () => void;
  onDelete: (branch: Branch) => void;
  onMerge: (sourceBranch: Branch) => void;
  onTimeline: (branch: Branch) => void;
  disabled: boolean;
}

export const BranchManager = ({
  branches,
  currentBranchId,
  userId,
  role,
  onSwitch,
  onCreate,
  onDelete,
  onMerge,
  onTimeline,
  disabled
}: BranchManagerProps) => {
  const canModify = (branch: Branch): boolean => {
    if (role === 'admin') return true;
    if (branch.is_default) return false;
    if (!branch.owner_id) return true;
    return branch.owner_id === userId;
  };

  return (
    <div style={{
      padding: '12px 16px',
      background: '#1e1e2e',
      borderBottom: '1px solid #313244',
      fontFamily: 'system-ui, sans-serif'
    }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: '10px'
      }}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px'
        }}>
          <span style={{ fontSize: '14px' }}>🌿</span>
          <span style={{
            color: '#cdd6f4',
            fontSize: '13px',
            fontWeight: 600
          }}>
            分支管理
          </span>
          <span style={{
            fontSize: '10px',
            padding: '2px 6px',
            background: role === 'admin' ? '#f38ba8' : '#45475a',
            color: role === 'admin' ? '#1e1e2e' : '#cdd6f4',
            borderRadius: '3px',
            fontWeight: 600
          }}>
            {role === 'admin' ? '管理员' : '普通用户'}
          </span>
        </div>
        <button
          onClick={onCreate}
          disabled={disabled}
          style={{
            padding: '4px 10px',
            fontSize: '11px',
            background: disabled ? '#313244' : '#a6e3a1',
            color: disabled ? '#6c7086' : '#1e1e2e',
            border: 'none',
            borderRadius: '4px',
            cursor: disabled ? 'not-allowed' : 'pointer',
            fontWeight: 600,
            transition: 'background 0.2s'
          }}
          onMouseEnter={(e) => {
            if (!disabled) e.currentTarget.style.background = '#94e2d5';
          }}
          onMouseLeave={(e) => {
            if (!disabled) e.currentTarget.style.background = '#a6e3a1';
          }}
        >
          + 新建分支
        </button>
      </div>

      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '6px',
        alignItems: 'center'
      }}>
        {branches.map((branch) => {
          const isCurrent = branch.id === currentBranchId;
          const isDefault = branch.is_default;
          const canEdit = canModify(branch);
          const isOwner = branch.owner_id === userId;

          return (
            <div
              key={branch.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '4px 6px 4px 10px',
                background: isCurrent ? 'rgba(166, 227, 161, 0.15)' : '#181825',
                border: `1px solid ${isCurrent ? '#a6e3a1' : isDefault ? '#89b4fa' : '#313244'}`,
                borderRadius: '12px',
                fontSize: '11px',
                transition: 'all 0.2s'
              }}
            >
              <span
                onClick={() => !isCurrent && onSwitch(branch)}
                style={{
                  color: isCurrent ? '#a6e3a1' : isDefault ? '#89b4fa' : '#cdd6f4',
                  cursor: isCurrent ? 'default' : 'pointer',
                  fontWeight: isCurrent ? 600 : 400,
                  userSelect: 'none'
                }}
              >
                {isDefault && '★ '}{branch.name}
              </span>

              {branch.owner_id && (
                <span style={{
                  fontSize: '9px',
                  padding: '1px 4px',
                  background: isOwner ? 'rgba(166, 227, 161, 0.2)' : 'rgba(69, 71, 90, 0.5)',
                  color: isOwner ? '#a6e3a1' : '#6c7086',
                  borderRadius: '3px'
                }}>
                  {isOwner ? '我' : branch.owner_id.substring(0, 6)}
                </span>
              )}

              <button
                onClick={() => onTimeline(branch)}
                title={`播放 ${branch.name} 的时间轴`}
                style={{
                  padding: '2px 4px',
                  fontSize: '9px',
                  background: 'rgba(250, 179, 135, 0.2)',
                  color: '#fab387',
                  border: 'none',
                  borderRadius: '3px',
                  cursor: 'pointer',
                  fontWeight: 600,
                  lineHeight: 1
                }}
              >
                🎬
              </button>

              {!isCurrent && (
                <button
                  onClick={() => onMerge(branch)}
                  disabled={disabled || !canEdit}
                  title={canEdit ? `合并 ${branch.name} 到当前分支` : '无权限合并到此分支'}
                  style={{
                    padding: '2px 4px',
                    fontSize: '9px',
                    background: canEdit ? 'rgba(137, 180, 250, 0.2)' : 'rgba(69, 71, 90, 0.3)',
                    color: canEdit ? '#89b4fa' : '#6c7086',
                    border: 'none',
                    borderRadius: '3px',
                    cursor: canEdit ? 'pointer' : 'not-allowed',
                    fontWeight: 600,
                    lineHeight: 1
                  }}
                >
                  合并
                </button>
              )}

              {!isDefault && (
                <button
                  onClick={() => onDelete(branch)}
                  disabled={disabled || !canEdit}
                  title={canEdit ? `删除分支 ${branch.name}` : '无权限删除此分支'}
                  style={{
                    padding: '2px 4px',
                    fontSize: '10px',
                    background: canEdit ? 'rgba(239, 68, 68, 0.15)' : 'rgba(69, 71, 90, 0.3)',
                    color: canEdit ? '#f38ba8' : '#6c7086',
                    border: 'none',
                    borderRadius: '3px',
                    cursor: canEdit ? 'pointer' : 'not-allowed',
                    lineHeight: 1
                  }}
                >
                  ×
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
