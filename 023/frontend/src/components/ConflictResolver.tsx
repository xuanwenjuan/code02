import { useState, useCallback } from 'react';
import { ConflictLine, MergeConflict, MergeResolution, CompileResult } from '../types';

interface ConflictResolverProps {
  mergePreview: {
    hasConflicts: boolean;
    vertex_shader: string;
    fragment_shader: string;
    conflicts: MergeConflict[];
    source_branch: { name: string };
    target_branch: { name: string };
  };
  onResolve: (resolutions: MergeResolution[], vertex: string, fragment: string) => void;
  onCancel: () => void;
  compileResult?: CompileResult | null;
}

export const ConflictResolver = ({
  mergePreview,
  onResolve,
  onCancel,
  compileResult
}: ConflictResolverProps) => {
  const [selectedTab, setSelectedTab] = useState<'vertex' | 'fragment'>('vertex');
  const [resolutions, setResolutions] = useState<Map<string, 'source' | 'target' | 'both'>>(new Map());

  const allConflicts = mergePreview.conflicts;
  const vertexConflicts = allConflicts.find(c => c.editorType === 'vertex')?.conflicts || [];
  const fragmentConflicts = allConflicts.find(c => c.editorType === 'fragment')?.conflicts || [];
  const currentConflicts = selectedTab === 'vertex' ? vertexConflicts : fragmentConflicts;

  const totalConflicts = vertexConflicts.length + fragmentConflicts.length;
  const resolvedCount = resolutions.size;

  const handleResolve = useCallback((editorType: 'vertex' | 'fragment', lineNumber: number, choice: 'source' | 'target' | 'both') => {
    setResolutions(prev => {
      const next = new Map(prev);
      const key = `${editorType}-${lineNumber}`;
      next.set(key, choice);
      return next;
    });
  }, []);

  const handleResolveAll = useCallback((choice: 'source' | 'target' | 'both') => {
    const next = new Map<string, 'source' | 'target' | 'both'>();
    vertexConflicts.forEach(c => next.set(`vertex-${c.lineNumber}`, choice));
    fragmentConflicts.forEach(c => next.set(`fragment-${c.lineNumber}`, choice));
    setResolutions(next);
  }, [vertexConflicts, fragmentConflicts]);

  const handleApply = useCallback(() => {
    const resolutionList: MergeResolution[] = [];
    resolutions.forEach((choice, key) => {
      const [editorType, lineNumberStr] = key.split('-');
      resolutionList.push({
        editorType: editorType as 'vertex' | 'fragment',
        lineNumber: parseInt(lineNumberStr),
        choice
      });
    });
    onResolve(resolutionList, mergePreview.vertex_shader, mergePreview.fragment_shader);
  }, [resolutions, mergePreview.vertex_shader, mergePreview.fragment_shader, onResolve]);

  const allResolved = resolvedCount >= totalConflicts;

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      background: 'rgba(0, 0, 0, 0.7)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 1000,
      fontFamily: 'system-ui, sans-serif'
    }}>
      <div style={{
        background: '#1e1e2e',
        borderRadius: '8px',
        width: '90%',
        maxWidth: '1000px',
        maxHeight: '85vh',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        border: '1px solid #45475a'
      }}>
        <div style={{
          padding: '16px 20px',
          borderBottom: '1px solid #313244',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between'
        }}>
          <div>
            <h2 style={{ margin: 0, color: '#f38ba8', fontSize: '18px', fontWeight: 600 }}>
              ⚠️ 合并冲突 ({resolvedCount}/{totalConflicts} 已解决)
            </h2>
            <p style={{ margin: '8px 0 0 0', color: '#6c7086', fontSize: '13px' }}>
              将 <span style={{ color: '#f9e2af', fontWeight: 500 }}>{mergePreview.source_branch.name}</span> 合并到
              <span style={{ color: '#89b4fa', fontWeight: 500 }}> {mergePreview.target_branch.name}</span>
            </p>
          </div>
          <button
            onClick={onCancel}
            style={{
              padding: '6px 12px',
              background: 'transparent',
              color: '#cdd6f4',
              border: '1px solid #45475a',
              borderRadius: '4px',
              cursor: 'pointer',
              fontSize: '13px'
            }}
            onMouseEnter={(e) => { e.currentTarget.style.background = '#313244'; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
          >
            取消
          </button>
        </div>

        {compileResult && !compileResult.success && (
          <div style={{
            padding: '12px 20px',
            background: 'rgba(243, 139, 168, 0.1)',
            borderBottom: '1px solid #f38ba8',
            color: '#f38ba8',
            fontSize: '13px'
          }}>
            ⚠️ 合并后的代码存在编译错误，请先解决冲突后再尝试。
          </div>
        )}

        <div style={{
          padding: '12px 20px',
          borderBottom: '1px solid #313244',
          display: 'flex',
          gap: '8px',
          alignItems: 'center',
          flexWrap: 'wrap'
        }}>
          <div style={{
            display: 'flex',
            background: '#181825',
            borderRadius: '6px',
            padding: '2px',
            marginRight: 'auto'
          }}>
            <button
              onClick={() => setSelectedTab('vertex')}
              style={{
                padding: '6px 16px',
                background: selectedTab === 'vertex' ? '#313244' : 'transparent',
                color: selectedTab === 'vertex' ? '#cdd6f4' : '#6c7086',
                border: 'none',
                borderRadius: '4px',
                cursor: 'pointer',
                fontSize: '12px',
                fontWeight: 500
              }}
            >
              顶点着色器 ({vertexConflicts.length})
            </button>
            <button
              onClick={() => setSelectedTab('fragment')}
              style={{
                padding: '6px 16px',
                background: selectedTab === 'fragment' ? '#313244' : 'transparent',
                color: selectedTab === 'fragment' ? '#cdd6f4' : '#6c7086',
                border: 'none',
                borderRadius: '4px',
                cursor: 'pointer',
                fontSize: '12px',
                fontWeight: 500
              }}
            >
              片元着色器 ({fragmentConflicts.length})
            </button>
          </div>

          <span style={{ fontSize: '11px', color: '#6c7086', marginRight: '8px' }}>全部：</span>
          <button
            onClick={() => handleResolveAll('target')}
            style={quickActionBtnStyle}
          >
            保留目标
          </button>
          <button
            onClick={() => handleResolveAll('source')}
            style={quickActionBtnStyle}
          >
            保留来源
          </button>
          <button
            onClick={() => handleResolveAll('both')}
            style={quickActionBtnStyle}
          >
            保留双方
          </button>
        </div>

        <div style={{
          flex: 1,
          overflowY: 'auto',
          padding: '16px 20px'
        }}>
          {currentConflicts.length === 0 ? (
            <div style={{
              textAlign: 'center',
              padding: '40px',
              color: '#a6e3a1',
              fontSize: '14px'
            }}>
              ✅ {selectedTab === 'vertex' ? '顶点' : '片元'}着色器没有冲突
            </div>
          ) : (
            currentConflicts.map((conflict, index) => (
              <ConflictBlock
                key={`${selectedTab}-${conflict.lineNumber}-${index}`}
                conflict={conflict}
                editorType={selectedTab}
                resolvedChoice={resolutions.get(`${selectedTab}-${conflict.lineNumber}`)}
                onResolve={handleResolve}
                sourceBranch={mergePreview.source_branch.name}
                targetBranch={mergePreview.target_branch.name}
              />
            ))
          )}
        </div>

        <div style={{
          padding: '16px 20px',
          borderTop: '1px solid #313244',
          display: 'flex',
          justifyContent: 'flex-end',
          gap: '12px'
        }}>
          <button
            onClick={onCancel}
            style={{
              padding: '10px 20px',
              background: 'transparent',
              color: '#cdd6f4',
              border: '1px solid #45475a',
              borderRadius: '6px',
              cursor: 'pointer',
              fontSize: '13px',
              fontWeight: 500
            }}
            onMouseEnter={(e) => { e.currentTarget.style.background = '#313244'; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
          >
            取消
          </button>
          <button
            onClick={handleApply}
            disabled={!allResolved}
            style={{
              padding: '10px 24px',
              background: allResolved ? '#a6e3a1' : '#313244',
              color: allResolved ? '#1e1e2e' : '#6c7086',
              border: 'none',
              borderRadius: '6px',
              cursor: allResolved ? 'pointer' : 'not-allowed',
              fontSize: '13px',
              fontWeight: 600
            }}
            onMouseEnter={(e) => {
              if (allResolved) e.currentTarget.style.background = '#94e2d5';
            }}
            onMouseLeave={(e) => {
              if (allResolved) e.currentTarget.style.background = '#a6e3a1';
            }}
          >
            {allResolved ? '✅ 应用合并' : `还需解决 ${totalConflicts - resolvedCount} 个冲突`}
          </button>
        </div>
      </div>
    </div>
  );
};

interface ConflictBlockProps {
  conflict: ConflictLine;
  editorType: 'vertex' | 'fragment';
  resolvedChoice?: 'source' | 'target' | 'both';
  onResolve: (editorType: 'vertex' | 'fragment', lineNumber: number, choice: 'source' | 'target' | 'both') => void;
  sourceBranch: string;
  targetBranch: string;
}

const ConflictBlock = ({
  conflict,
  editorType,
  resolvedChoice,
  onResolve,
  sourceBranch,
  targetBranch
}: ConflictBlockProps) => {
  const isResolved = !!resolvedChoice;

  return (
    <div style={{
      marginBottom: '16px',
      border: `1px solid ${isResolved ? '#a6e3a1' : '#f38ba8'}`,
      borderRadius: '6px',
      overflow: 'hidden',
      transition: 'all 0.2s'
    }}>
      <div style={{
        padding: '8px 12px',
        background: isResolved ? 'rgba(166, 227, 161, 0.1)' : 'rgba(243, 139, 168, 0.1)',
        borderBottom: `1px solid ${isResolved ? '#a6e3a1' : '#f38ba8'}`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between'
      }}>
        <span style={{
          color: isResolved ? '#a6e3a1' : '#f38ba8',
          fontSize: '12px',
          fontWeight: 500
        }}>
          第 {conflict.lineNumber} 行 {isResolved && `· 已选择: ${resolvedChoice === 'source' ? `来源 (${sourceBranch})` : resolvedChoice === 'target' ? `目标 (${targetBranch})` : '双方'}`}
        </span>
        <div style={{ display: 'flex', gap: '4px' }}>
          <button
            onClick={() => onResolve(editorType, conflict.lineNumber, 'target')}
            style={choiceBtnStyle(resolvedChoice === 'target', '#89b4fa')}
          >
            保留目标
          </button>
          <button
            onClick={() => onResolve(editorType, conflict.lineNumber, 'source')}
            style={choiceBtnStyle(resolvedChoice === 'source', '#f9e2af')}
          >
            保留来源
          </button>
          <button
            onClick={() => onResolve(editorType, conflict.lineNumber, 'both')}
            style={choiceBtnStyle(resolvedChoice === 'both', '#a6e3a1')}
          >
            保留双方
          </button>
        </div>
      </div>

      <div style={{
        display: 'flex',
        background: '#181825',
        fontSize: '12px',
        fontFamily: 'JetBrains Mono, Menlo, monospace',
        lineHeight: '1.6'
      }}>
        <div style={{
          flex: 1,
          borderRight: '1px solid #313244'
        }}>
          <div style={{
            padding: '6px 12px',
            background: 'rgba(137, 180, 250, 0.15)',
            color: '#89b4fa',
            borderBottom: '1px solid #313244',
            fontSize: '11px',
            fontWeight: 600
          }}>
            🎯 目标 ({targetBranch})
          </div>
          <pre style={{
            margin: 0,
            padding: '12px',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-all',
            color: resolvedChoice === 'target' || resolvedChoice === 'both' ? '#cdd6f4' : '#6c7086',
            textDecoration: resolvedChoice === 'source' ? 'line-through' : 'none'
          }}>{conflict.targetLine || '(空行)'}</pre>
        </div>
        <div style={{
          flex: 1
        }}>
          <div style={{
            padding: '6px 12px',
            background: 'rgba(249, 226, 175, 0.15)',
            color: '#f9e2af',
            borderBottom: '1px solid #313244',
            fontSize: '11px',
            fontWeight: 600
          }}>
            📥 来源 ({sourceBranch})
          </div>
          <pre style={{
            margin: 0,
            padding: '12px',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-all',
            color: resolvedChoice === 'source' || resolvedChoice === 'both' ? '#cdd6f4' : '#6c7086',
            textDecoration: resolvedChoice === 'target' ? 'line-through' : 'none'
          }}>{conflict.sourceLine || '(空行)'}</pre>
        </div>
      </div>
    </div>
  );
};

const quickActionBtnStyle: React.CSSProperties = {
  padding: '5px 12px',
  background: '#313244',
  color: '#cdd6f4',
  border: 'none',
  borderRadius: '4px',
  cursor: 'pointer',
  fontSize: '11px',
  fontWeight: 500
};

const choiceBtnStyle = (isSelected: boolean, color: string): React.CSSProperties => ({
  padding: '4px 10px',
  background: isSelected ? color : 'transparent',
  color: isSelected ? '#1e1e2e' : '#cdd6f4',
  border: `1px solid ${isSelected ? color : '#45475a'}`,
  borderRadius: '4px',
  cursor: 'pointer',
  fontSize: '11px',
  fontWeight: isSelected ? 600 : 400
});
