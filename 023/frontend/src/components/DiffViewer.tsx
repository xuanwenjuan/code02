import { DiffLine } from '../types';

interface DiffViewerProps {
  diff: DiffLine[];
  title: string;
  stats?: { additions: number; deletions: number };
}

export const DiffViewer = ({ diff, title, stats }: DiffViewerProps) => {
  const getLineStyle = (type: DiffLine['type']) => {
    switch (type) {
      case 'add': return { background: 'rgba(166, 227, 161, 0.12)', borderLeft: '3px solid #a6e3a1' };
      case 'remove': return { background: 'rgba(243, 139, 168, 0.12)', borderLeft: '3px solid #f38ba8' };
      default: return { background: 'transparent', borderLeft: '3px solid transparent' };
    }
  };

  const getTextColor = (type: DiffLine['type']) => {
    switch (type) {
      case 'add': return '#a6e3a1';
      case 'remove': return '#f38ba8';
      default: return '#cdd6f4';
    }
  };

  const getPrefix = (type: DiffLine['type']) => {
    switch (type) {
      case 'add': return '+';
      case 'remove': return '-';
      default: return ' ';
    }
  };

  return (
    <div style={{
      background: '#181825',
      borderRadius: '8px',
      border: '1px solid #313244',
      overflow: 'hidden',
      fontFamily: 'system-ui, sans-serif'
    }}>
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '8px 12px',
        background: '#1e1e2e',
        borderBottom: '1px solid #313244'
      }}>
        <span style={{ color: '#cdd6f4', fontSize: '12px', fontWeight: 600 }}>{title}</span>
        {stats && (
          <div style={{ display: 'flex', gap: '8px', fontSize: '11px' }}>
            <span style={{ color: '#a6e3a1' }}>+{stats.additions}</span>
            <span style={{ color: '#f38ba8' }}>-{stats.deletions}</span>
          </div>
        )}
      </div>

      <div style={{
        maxHeight: '300px',
        overflowY: 'auto',
        fontSize: '11px',
        fontFamily: "'Consolas', 'Monaco', monospace"
      }}>
        {diff.map((line, i) => (
          <div
            key={i}
            style={{
              ...getLineStyle(line.type),
              display: 'flex',
              alignItems: 'center',
              padding: '1px 8px 1px 0',
              minHeight: '18px',
              transition: 'background 0.15s'
            }}
          >
            <span style={{
              width: '36px',
              textAlign: 'right',
              paddingRight: '8px',
              color: '#6c7086',
              fontSize: '10px',
              flexShrink: 0,
              userSelect: 'none'
            }}>
              {line.lineNumber}
            </span>
            <span style={{
              width: '14px',
              textAlign: 'center',
              color: getTextColor(line.type),
              fontWeight: 700,
              flexShrink: 0,
              userSelect: 'none'
            }}>
              {getPrefix(line.type)}
            </span>
            <span style={{
              color: getTextColor(line.type),
              whiteSpace: 'pre',
              overflow: 'hidden',
              textOverflow: 'ellipsis'
            }}>
              {line.content}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
