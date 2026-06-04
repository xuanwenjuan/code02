import { useRef, useCallback, useEffect, useMemo } from 'react';
import Editor, { OnMount, EditorProps } from '@monaco-editor/react';
import type { editor } from 'monaco-editor';
import { CursorPosition, CompileError, ConflictLine } from '../types';

interface ShaderEditorProps {
  type: 'vertex' | 'fragment';
  value: string;
  onChange: (value: string) => void;
  onCursorChange: (position: { lineNumber: number; column: number }) => void;
  remoteCursors: Map<string, CursorPosition>;
  errors?: CompileError[];
  conflicts?: ConflictLine[];
  readOnly?: boolean;
}

const cursorColors = [
  '#ef4444', '#f97316', '#eab308', '#22c55e',
  '#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899'
];

const getCursorColor = (userId: string) => {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = userId.charCodeAt(i) + ((hash << 5) - hash);
  }
  return cursorColors[Math.abs(hash) % cursorColors.length];
};

export const ShaderEditor = ({
  type,
  value,
  onChange,
  onCursorChange,
  remoteCursors,
  errors = [],
  conflicts = [],
  readOnly = false
}: ShaderEditorProps) => {
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const decorationsRef = useRef<string[]>([]);
  const monacoRef = useRef<typeof import('monaco-editor') | null>(null);
  const markersRef = useRef<string>('');

  const conflictMarkers = useMemo(() => {
    const markers: editor.IModelDeltaDecoration[] = [];
    const conflictSet = new Set(conflicts.map(c => c.lineNumber));

    const lines = value.split('\n');
    let inConflict = false;
    let conflictStart = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineNum = i + 1;

      if (line.trim() === '<<<<<<< TARGET') {
        inConflict = true;
        conflictStart = lineNum;
        markers.push({
          range: { startLineNumber: lineNum, startColumn: 1, endLineNumber: lineNum, endColumn: 100 },
          options: {
            isWholeLine: true,
            className: 'conflict-marker-target',
            linesDecorationsClassName: 'conflict-gutter-target'
          }
        });
      } else if (line.trim() === '=======' && inConflict) {
        markers.push({
          range: { startLineNumber: lineNum, startColumn: 1, endLineNumber: lineNum, endColumn: 100 },
          options: {
            isWholeLine: true,
            className: 'conflict-marker-divider',
            linesDecorationsClassName: 'conflict-gutter-divider'
          }
        });
      } else if (line.trim() === '>>>>>>> SOURCE' && inConflict) {
        inConflict = false;
        markers.push({
          range: { startLineNumber: lineNum, startColumn: 1, endLineNumber: lineNum, endColumn: 100 },
          options: {
            isWholeLine: true,
            className: 'conflict-marker-source',
            linesDecorationsClassName: 'conflict-gutter-source'
          }
        });
      } else if (inConflict) {
        const isSourceSide = conflictStart > 0 && lineNum > conflictStart && lines.slice(conflictStart - 1, lineNum - 1).some(l => l.trim() === '=======');
        markers.push({
          range: { startLineNumber: lineNum, startColumn: 1, endLineNumber: lineNum, endColumn: 100 },
          options: {
            isWholeLine: true,
            className: isSourceSide ? 'conflict-line-source' : 'conflict-line-target',
            linesDecorationsClassName: isSourceSide ? 'conflict-gutter-line-source' : 'conflict-gutter-line-target'
          }
        });
      }

      if (conflictSet.has(lineNum) && !inConflict) {
        markers.push({
          range: { startLineNumber: lineNum, startColumn: 1, endLineNumber: lineNum, endColumn: 100 },
          options: {
            isWholeLine: true,
            className: 'conflict-line',
            linesDecorationsClassName: 'conflict-gutter'
          }
        });
      }
    }

    return markers;
  }, [value, conflicts]);

  const handleEditorMount: OnMount = useCallback((editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;

    editor.onDidChangeCursorPosition((e) => {
      onCursorChange({
        lineNumber: e.position.lineNumber,
        column: e.position.column
      });
    });

    monaco.languages.register({ id: 'glsl' });
    monaco.languages.setMonarchTokensProvider('glsl', {
      keywords: [
        'attribute', 'const', 'uniform', 'varying', 'break', 'continue',
        'do', 'for', 'while', 'if', 'else', 'in', 'out', 'inout',
        'float', 'int', 'void', 'bool', 'true', 'false', 'lowp',
        'mediump', 'highp', 'precision', 'invariant', 'discard',
        'return', 'mat2', 'mat3', 'mat4', 'vec2', 'vec3', 'vec4',
        'ivec2', 'ivec3', 'ivec4', 'bvec2', 'bvec3', 'bvec4',
        'sampler2D', 'samplerCube', 'struct', 'gl_Position', 'gl_FragColor'
      ],
      typeKeywords: [
        'float', 'int', 'void', 'bool', 'mat2', 'mat3', 'mat4',
        'vec2', 'vec3', 'vec4', 'ivec2', 'ivec3', 'ivec4',
        'bvec2', 'bvec3', 'bvec4', 'sampler2D', 'samplerCube'
      ],
      operators: [
        '=', '>', '<', '!', '~', '?', ':', '==', '<=', '>=', '!=',
        '&&', '||', '++', '--', '+', '-', '*', '/', '&', '|', '^', '%',
        '<<', '>>', '>>>', '+=', '-=', '*=', '/=', '&=', '|=', '^=',
        '%=', '<<=', '>>=', '>>>='
      ],
      symbols: /[=><!~?:&|+\-*\/\^%]+/,
      escapes: /\\(?:[abfnrtv\\"']|x[0-9A-Fa-f]{1,4}|u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8})/,
      tokenizer: {
        root: [
          [/[a-z_$][\w$]*/, {
            cases: {
              '@typeKeywords': 'keyword',
              '@keywords': 'keyword',
              '@default': 'identifier'
            }
          }],
          [/[A-Z][\w\$]*/, 'type.identifier'],
          { include: '@whitespace' },
          [/[{}()\[\]]/, '@brackets'],
          [/[<>](?!@symbols)/, '@brackets'],
          [/@symbols/, {
            cases: {
              '@operators': 'operator',
              '@default': ''
            }
          }],
          [/\d*\.\d+([eE][\-+]?\d+)?/, 'number.float'],
          [/0[xX][0-9a-fA-F]+/, 'number.hex'],
          [/\d+/, 'number'],
          [/[;,.]/, 'delimiter'],
          [/"([^"\\]|\\.)*$/, 'string.invalid'],
          [/"/, { token: 'string.quote', bracket: '@open', next: '@string' }],
          [/'[^\\']'/, 'string'],
          [/(')(@escapes)(')/, ['string', 'string.escape', 'string']],
          [/'/, 'string.invalid']
        ],
        comment: [
          [/[^\/*]+/, 'comment'],
          [/\/\*/, 'comment', '@push'],
          [/\*\//, 'comment', '@pop'],
          [/[\/*]/, 'comment']
        ],
        string: [
          [/[^\\"]+/, 'string'],
          [/@escapes/, 'string.escape'],
          [/\\./, 'string.escape.invalid'],
          [/"/, { token: 'string.quote', bracket: '@close', next: '@pop' }]
        ],
        whitespace: [
          [/[ \t\r\n]+/, 'white'],
          [/\/\*/, 'comment', '@comment'],
          [/\/\/.*$/, 'comment']
        ]
      }
    });
  }, [onCursorChange]);

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco) return;

    const model = editor.getModel();
    if (!model) return;

    const errorMarkers = errors
      .filter(err => err.message && !err.message.includes('正常') && !err.message.includes('缺少分号'))
      .map(err => ({
        severity: err.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
        startLineNumber: err.line,
        startColumn: 1,
        endLineNumber: err.line,
        endColumn: 100,
        message: err.message
      }));

    const markerKey = errors.map(e => `${e.line}:${e.message}`).join('|');
    if (markerKey !== markersRef.current) {
      markersRef.current = markerKey;
      monaco.editor.setModelMarkers(model, 'shader-compiler', errorMarkers);
    }

    const decorations: editor.IModelDeltaDecoration[] = [];

    errors.forEach(error => {
      const isError = error.severity === 'error';
      const isImportant = isError && error.message && !error.message.includes('可能缺少分号') && !error.message.includes('正常');
      if (isImportant || error.severity === 'warning') {
        decorations.push({
          range: new monaco.Range(error.line, 1, error.line, 100),
          options: {
            isWholeLine: true,
            className: isError ? 'error-line' : 'warning-line',
            linesDecorationsClassName: isError ? 'error-gutter' : 'warning-gutter',
            overviewRuler: {
              color: isError ? '#ef4444' : '#f59e0b',
              position: monaco.editor.OverviewRulerLane.Full
            },
            minimap: {
              color: isError ? '#ef4444' : '#f59e0b',
              position: monaco.editor.MinimapPosition.Gutter
            },
            hoverMessage: {
              value: `**${isError ? '❌ 错误' : '⚠️ 警告'}** (${type === 'vertex' ? '顶点' : '片元'}着色器 第 ${error.line} 行):\n\n${error.message}`
            }
          }
        });
      }
    });

    remoteCursors.forEach((cursor, userId) => {
      if (cursor.editorType === type && Date.now() - cursor.timestamp < 10000) {
        const color = getCursorColor(userId);
        decorations.push({
          range: new monaco.Range(
            cursor.lineNumber,
            cursor.column,
            cursor.lineNumber,
            cursor.column + 1
          ),
          options: {
            isWholeLine: false,
            className: 'remote-cursor',
            beforeContentClassName: 'remote-cursor-before',
            hoverMessage: { value: `**${cursor.userName}**` },
            minimap: {
              color: color,
              position: monaco.editor.MinimapPosition.Gutter
            },
            zIndex: 100
          }
        });
      }
    });

    decorations.push(...conflictMarkers);

    decorationsRef.current = editor.deltaDecorations(decorationsRef.current, decorations);
  }, [remoteCursors, type, errors, conflictMarkers]);

  useEffect(() => {
    return () => {
      const monaco = monacoRef.current;
      const editor = editorRef.current;
      if (monaco && editor) {
        const model = editor.getModel();
        if (model) {
          monaco.editor.setModelMarkers(model, 'shader-compiler', []);
        }
      }
    };
  }, []);

  const handleChange: EditorProps['onChange'] = useCallback((value: string | undefined) => {
    onChange(value || '');
  }, [onChange]);

  const errorCount = errors.filter(e => e.severity === 'error' && e.message && !e.message.includes('可能缺少分号') && !e.message.includes('正常')).length;
  const warningCount = errors.filter(e => e.severity === 'warning' || (e.message && e.message.includes('可能缺少分号'))).length;

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <div style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        padding: '6px 12px',
        background: '#1e1e2e',
        borderBottom: '1px solid #313244',
        fontSize: '12px',
        color: '#cdd6f4',
        fontFamily: 'system-ui, sans-serif',
        zIndex: 5,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span style={{ fontWeight: 600 }}>
            {type === 'vertex' ? '顶点着色器 (Vertex Shader)' : '片元着色器 (Fragment Shader)'}
          </span>
          {errorCount > 0 && (
            <span style={{
              padding: '2px 8px',
              background: 'rgba(239, 68, 68, 0.2)',
              color: '#f38ba8',
              borderRadius: '4px',
              fontSize: '11px',
              fontWeight: 600
            }}>
              ❌ {errorCount} 个错误
            </span>
          )}
          {warningCount > 0 && errorCount === 0 && (
            <span style={{
              padding: '2px 8px',
              background: 'rgba(245, 158, 11, 0.2)',
              color: '#f9e2af',
              borderRadius: '4px',
              fontSize: '11px',
              fontWeight: 600
            }}>
              ⚠️ {warningCount} 个警告
            </span>
          )}
          {errorCount === 0 && warningCount === 0 && errors.length > 0 && (
            <span style={{
              padding: '2px 8px',
              background: 'rgba(34, 197, 94, 0.2)',
              color: '#a6e3a1',
              borderRadius: '4px',
              fontSize: '11px',
              fontWeight: 600
            }}>
              ✅ 验证通过
            </span>
          )}
        </div>
        <span style={{ fontSize: '11px', color: '#89b4fa' }}>.glsl</span>
      </div>
      <div style={{ position: 'absolute', top: '32px', left: 0, right: 0, bottom: 0 }}>
        <Editor
          height="100%"
          defaultLanguage="glsl"
          language="glsl"
          value={value}
          onChange={handleChange}
          onMount={handleEditorMount}
          theme="vs-dark"
          options={{
            fontSize: 13,
            fontFamily: 'JetBrains Mono, Menlo, Monaco, Consolas, monospace',
            lineNumbers: 'on',
            minimap: { enabled: true },
            scrollBeyondLastLine: false,
            automaticLayout: true,
            tabSize: 2,
            insertSpaces: true,
            wordWrap: 'on',
            padding: { top: 10, bottom: 10 },
            renderLineHighlight: 'all',
            readOnly: readOnly,
            domReadOnly: readOnly
          }}
        />
      </div>
      <style>{`
        .remote-cursor {
          border-left: 2px solid var(--cursor-color, #ef4444);
          margin-left: -1px;
        }
        .remote-cursor-before {
          content: '';
          display: block;
          width: 0;
          height: 0;
        }
        .error-line {
          background: rgba(239, 68, 68, 0.15);
          border-left: 3px solid #ef4444;
        }
        .error-gutter {
          background: rgba(239, 68, 68, 0.3);
        }
        .warning-line {
          background: rgba(245, 158, 11, 0.1);
          border-left: 3px solid #f59e0b;
        }
        .warning-gutter {
          background: rgba(245, 158, 11, 0.2);
        }
        .conflict-line {
          background: rgba(243, 139, 168, 0.15);
          border-left: 3px solid #f38ba8;
        }
        .conflict-gutter {
          background: rgba(243, 139, 168, 0.3);
        }
        .conflict-marker-target {
          background: rgba(137, 180, 250, 0.2);
          border-left: 3px solid #89b4fa;
        }
        .conflict-gutter-target {
          background: rgba(137, 180, 250, 0.4);
        }
        .conflict-marker-divider {
          background: rgba(137, 180, 250, 0.1);
          border-left: 3px dashed #89b4fa;
        }
        .conflict-gutter-divider {
          background: rgba(137, 180, 250, 0.3);
        }
        .conflict-marker-source {
          background: rgba(249, 226, 175, 0.2);
          border-left: 3px solid #f9e2af;
        }
        .conflict-gutter-source {
          background: rgba(249, 226, 175, 0.4);
        }
        .conflict-line-target {
          background: rgba(137, 180, 250, 0.1);
        }
        .conflict-gutter-line-target {
          background: rgba(137, 180, 250, 0.2);
        }
        .conflict-line-source {
          background: rgba(249, 226, 175, 0.1);
        }
        .conflict-gutter-line-source {
          background: rgba(249, 226, 175, 0.2);
        }
      `}</style>
    </div>
  );
};
