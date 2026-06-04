import { ConnectedUser } from '../types';

interface UserListProps {
  users: ConnectedUser[];
  currentUserId: string;
  currentUserName: string;
  onRename: (newName: string) => void;
  isConnected: boolean;
}

const userColors = [
  '#ef4444', '#f97316', '#eab308', '#22c55e',
  '#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899'
];

const getUserColor = (userId: string) => {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = userId.charCodeAt(i) + ((hash << 5) - hash);
  }
  return userColors[Math.abs(hash) % userColors.length];
};

export const UserList = ({
  users,
  currentUserId,
  currentUserName,
  onRename,
  isConnected
}: UserListProps) => {
  const handleRename = () => {
    const newName = window.prompt('输入新的用户名:', currentUserName);
    if (newName && newName.trim()) {
      onRename(newName.trim());
    }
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
          <div style={{
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            background: isConnected ? '#22c55e' : '#ef4444',
            animation: isConnected ? 'pulse 2s infinite' : 'none'
          }} />
          <span style={{
            color: '#cdd6f4',
            fontSize: '13px',
            fontWeight: 500
          }}>
            在线用户: {users.length}
          </span>
        </div>
        <button
          onClick={handleRename}
          style={{
            padding: '4px 8px',
            fontSize: '11px',
            background: '#313244',
            color: '#cdd6f4',
            border: 'none',
            borderRadius: '4px',
            cursor: 'pointer',
            transition: 'background 0.2s'
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = '#45475a';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = '#313244';
          }}
        >
          改名
        </button>
      </div>

      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '6px'
      }}>
        {users.map((user) => (
          <div
            key={user.userId}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '4px 8px',
              background: user.userId === currentUserId ? '#313244' : '#181825',
              border: `1px solid ${user.userId === currentUserId ? getUserColor(user.userId) : '#313244'}`,
              borderRadius: '12px',
              fontSize: '11px'
            }}
          >
            <div style={{
              width: '6px',
              height: '6px',
              borderRadius: '50%',
              background: getUserColor(user.userId)
            }} />
            <span style={{
              color: user.userId === currentUserId ? '#89b4fa' : '#cdd6f4'
            }}>
              {user.userName}
              {user.userId === currentUserId && ' (你)'}
            </span>
            {user.role === 'admin' && (
              <span style={{
                fontSize: '9px',
                padding: '1px 4px',
                background: 'rgba(243, 139, 168, 0.2)',
                color: '#f38ba8',
                borderRadius: '3px',
                fontWeight: 600
              }}>
                管理员
              </span>
            )}
            {user.currentBranch && (
              <span style={{
                fontSize: '9px',
                padding: '1px 4px',
                background: 'rgba(166, 227, 161, 0.15)',
                color: '#a6e3a1',
                borderRadius: '3px',
                fontWeight: 500
              }}>
                🌿 {user.currentBranch}
              </span>
            )}
          </div>
        ))}
      </div>

      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }
      `}</style>
    </div>
  );
};
