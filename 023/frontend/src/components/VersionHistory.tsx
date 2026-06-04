import { ShaderVersion } from '../types';

interface VersionHistoryProps {
  versions: ShaderVersion[];
  onRestore: (version: ShaderVersion) => void;
}

export const VersionHistory = ({ versions, onRestore }: VersionHistoryProps) => {
  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  };

  return (
    <div style={{
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      background: '#181825',
      borderLeft: '1px solid #313244'
    }}>
      <div style={{
        padding: '12px 16px',
        borderBottom: '1px solid #313244',
        fontWeight: 600,
        color: '#cdd6f4',
        fontSize: '14px',
        fontFamily: 'system-ui, sans-serif'
      }}>
        📜 版本历史
      </div>

      <div style={{
        flex: 1,
        overflowY: 'auto',
        padding: '8px'
      }}>
        {versions.length === 0 ? (
          <div style={{
            padding: '20px',
            textAlign: 'center',
            color: '#6c7086',
            fontSize: '13px',
            fontFamily: 'system-ui, sans-serif'
          }}>
            暂无保存的版本
          </div>
        ) : (
          versions.map((version, index) => (
            <div
              key={version.id}
              style={{
                padding: '12px',
                marginBottom: '8px',
                background: index === 0 ? '#1e1e2e' : '#1e1e2e',
                border: index === 0 ? '1px solid #89b4fa' : '1px solid #313244',
                borderRadius: '6px',
                cursor: 'pointer',
                transition: 'all 0.2s',
                fontFamily: 'system-ui, sans-serif'
              }}
              onClick={() => onRestore(version)}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = '#313244';
                e.currentTarget.style.transform = 'translateX(-2px)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = '#1e1e2e';
                e.currentTarget.style.transform = 'translateX(0)';
              }}
            >
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '6px'
              }}>
                <span style={{
                  color: index === 0 ? '#89b4fa' : '#cdd6f4',
                  fontWeight: index === 0 ? 600 : 500,
                  fontSize: '13px'
                }}>
                  {version.version_name}
                </span>
                {index === 0 && (
                  <span style={{
                    fontSize: '10px',
                    padding: '2px 6px',
                    background: '#89b4fa',
                    color: '#1e1e2e',
                    borderRadius: '3px',
                    fontWeight: 600
                  }}>
                    最新
                  </span>
                )}
              </div>
              <div style={{
                fontSize: '11px',
                color: '#6c7086'
              }}>
                {formatDate(version.created_at)}
              </div>
              <div style={{
                fontSize: '10px',
                color: '#7f849c',
                marginTop: '4px',
                fontFamily: 'monospace'
              }}>
                ID: {version.id.substring(0, 8)}...
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
