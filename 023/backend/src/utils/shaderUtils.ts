import { CompileResult, CompileError, MergeConflict, MergePreview, ConflictLine, MergeResolution, DiffLine, VersionDiff } from '../types';

const vertexShaderKeywords = ['attribute', 'varying', 'uniform', 'mat4', 'vec4', 'gl_Position'];
const fragmentShaderKeywords = ['precision', 'varying', 'uniform', 'vec4', 'gl_FragColor', 'texture2D'];

const commonPatterns: { regex: RegExp; message: string; severity: 'error' | 'warning' }[] = [
  { regex: /^\s*void\s+main\s*\(\s*\)\s*\{/, message: 'main 函数定义正常', severity: 'warning' },
  { regex: /^\s*attribute\s+\w+\s+\w+\s*;/, message: '', severity: 'warning' },
  { regex: /^\s*varying\s+\w+\s+\w+\s*;/, message: '', severity: 'warning' },
  { regex: /^\s*uniform\s+\w+\s+\w+\s*;/, message: '', severity: 'warning' },
  { regex: /^\s*precision\s+\w+\s+\w+\s*;/, message: '', severity: 'warning' },
  { regex: /missing\s+semicolon|;{0}\s*$/, message: '可能缺少分号', severity: 'error' },
  { regex: /undefined\s+variable|not\s+declared/, message: '变量未声明', severity: 'error' },
  { regex: /type\s+mismatch|incompatible\s+types/, message: '类型不匹配', severity: 'error' },
];

const syntaxErrors: { regex: RegExp; message: string }[] = [
  { regex: /^\s*(\w+)\s+(\w+)\s*\([^)]*\)\s*\{?\s*$/, message: '' },
  { regex: /\{[^}]*$/, message: '缺少闭合大括号 }' },
  { regex: /\([^)]*$/, message: '缺少闭合小括号 )' },
  { regex: /\[[^\]]*$/, message: '缺少闭合中括号 ]' },
  { regex: /"[^"]*$/, message: '未闭合的字符串' },
  { regex: /\/\*[^*]*\*?[^/]*$/, message: '未闭合的块注释' },
];

export const simulateGPUCompile = (vertexSource: string, fragmentSource: string): CompileResult => {
  const vertexErrors: CompileError[] = [];
  const fragmentErrors: CompileError[] = [];
  const vertexLines = vertexSource.split('\n');
  const fragmentLines = fragmentSource.split('\n');

  analyzeShader(vertexLines, vertexErrors, 'vertex');
  analyzeShader(fragmentLines, fragmentErrors, 'fragment');

  if (!vertexSource.includes('void main')) {
    vertexErrors.push({ line: 1, message: '顶点着色器缺少 main 函数', severity: 'error' });
  }
  if (!fragmentSource.includes('void main')) {
    fragmentErrors.push({ line: 1, message: '片元着色器缺少 main 函数', severity: 'error' });
  }
  if (vertexSource.includes('gl_FragColor')) {
    vertexErrors.push({ line: vertexSource.split('gl_FragColor')[0].split('\n').length, message: 'gl_FragColor 只能在片元着色器中使用', severity: 'error' });
  }
  if (fragmentSource.includes('attribute')) {
    fragmentErrors.push({ line: fragmentSource.split('attribute')[0].split('\n').length, message: 'attribute 只能在顶点着色器中使用', severity: 'error' });
  }

  const hasVertexErrors = vertexErrors.some(e => e.severity === 'error');
  const hasFragmentErrors = fragmentErrors.some(e => e.severity === 'error');
  const success = !hasVertexErrors && !hasFragmentErrors;

  return {
    success,
    vertex_errors: vertexErrors,
    fragment_errors: fragmentErrors,
    message: success ? '编译验证通过' : '存在编译错误'
  };
};

const analyzeShader = (lines: string[], errors: CompileError[], type: 'vertex' | 'fragment') => {
  const keywords = type === 'vertex' ? vertexShaderKeywords : fragmentShaderKeywords;
  const declaredVars = new Set<string>();
  let braceCount = 0;
  let parenCount = 0;
  let bracketCount = 0;
  let inBlockComment = false;
  let inString = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNum = i + 1;

    let processedLine = line;
    if (!inString) {
      const commentStart = processedLine.indexOf('//');
      if (commentStart !== -1) {
        processedLine = processedLine.substring(0, commentStart);
      }
    }

    if (inBlockComment) {
      const endComment = processedLine.indexOf('*/');
      if (endComment !== -1) {
        inBlockComment = false;
        processedLine = processedLine.substring(endComment + 2);
      } else {
        continue;
      }
    }

    const blockCommentStart = processedLine.indexOf('/*');
    if (blockCommentStart !== -1 && !inString) {
      const blockCommentEnd = processedLine.indexOf('*/', blockCommentStart + 2);
      if (blockCommentEnd === -1) {
        inBlockComment = true;
        errors.push({ line: lineNum, message: '未闭合的块注释', severity: 'error' });
      }
      processedLine = processedLine.substring(0, blockCommentStart);
    }

    for (let j = 0; j < processedLine.length; j++) {
      const char = processedLine[j];
      const prevChar = j > 0 ? processedLine[j - 1] : '';
      if (char === '"' && prevChar !== '\\') {
        inString = !inString;
      }
      if (!inString) {
        if (char === '{') braceCount++;
        if (char === '}') braceCount--;
        if (char === '(') parenCount++;
        if (char === ')') parenCount--;
        if (char === '[') bracketCount++;
        if (char === ']') bracketCount--;
      }
    }

    if (!inString && processedLine.trim().length > 0 && !processedLine.trim().endsWith(';') && !processedLine.trim().endsWith('{') && !processedLine.trim().endsWith('}') && !processedLine.trim().endsWith(',')) {
      const isControlFlow = /^\s*(if|else|for|while|do|switch)\b/.test(processedLine);
      const isFunctionDef = /^\s*\w+\s+\w+\s*\(/.test(processedLine) && processedLine.includes('{');
      const isPreprocessor = /^\s*#/.test(processedLine);
      if (!isControlFlow && !isFunctionDef && !isPreprocessor) {
        errors.push({ line: lineNum, message: '可能缺少分号', severity: 'error' });
      }
    }

    const varMatch = processedLine.match(/^\s*(attribute|varying|uniform|float|int|vec2|vec3|vec4|mat2|mat3|mat4|bool|sampler2D|samplerCube)\s+(\w+)\s*[;,]/);
    if (varMatch) {
      declaredVars.add(varMatch[2]);
    }

    if (processedLine.trim().length > 0 && !inString && !inBlockComment) {
      const tokens = processedLine.match(/[a-zA-Z_][a-zA-Z0-9_]*/g) || [];
      for (const token of tokens) {
        if (!declaredVars.has(token) && !keywords.includes(token) && !isGLSLBuiltin(token) && !isTypeKeyword(token)) {
          if (/^[a-zA-Z_]/.test(token) && token.length > 1) {
            const firstLetterMatch = processedLine.match(new RegExp(`\\b${token}\\b`));
            if (firstLetterMatch && firstLetterMatch.index !== undefined) {
              const beforeToken = processedLine.substring(0, firstLetterMatch.index);
              const isDefining = /(attribute|varying|uniform|float|int|vec[234]|mat[234]|bool|sampler2D|samplerCube)\s*$/.test(beforeToken);
              const isFunction = processedLine.substring(firstLetterMatch.index + token.length).match(/^\s*\(/);
              if (!isDefining && !isFunction) {
                errors.push({ line: lineNum, message: `可能未定义的变量: ${token}`, severity: 'warning' });
              }
            }
          }
        }
      }
    }
  }

  if (braceCount !== 0) {
    errors.push({ line: lines.length, message: `括号不匹配: 缺少 ${braceCount > 0 ? braceCount + ' 个 }' : -braceCount + ' 个 {'}`, severity: 'error' });
  }
  if (parenCount !== 0) {
    errors.push({ line: lines.length, message: `小括号不匹配: 缺少 ${parenCount > 0 ? parenCount + ' 个 )' : -parenCount + ' 个 ('}`, severity: 'error' });
  }
  if (bracketCount !== 0) {
    errors.push({ line: lines.length, message: `中括号不匹配: 缺少 ${bracketCount > 0 ? bracketCount + ' 个 ]' : -bracketCount + ' 个 ['}`, severity: 'error' });
  }
  if (inString) {
    errors.push({ line: lines.length, message: '未闭合的字符串', severity: 'error' });
  }
};

const isGLSLBuiltin = (token: string): boolean => {
  const builtins = ['gl_Position', 'gl_FragColor', 'gl_FragCoord', 'gl_PointSize',
    'gl_VertexID', 'gl_InstanceID', 'true', 'false', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan',
    'pow', 'exp', 'log', 'sqrt', 'abs', 'sign', 'floor', 'ceil', 'fract', 'mod', 'min', 'max',
    'clamp', 'mix', 'step', 'smoothstep', 'length', 'distance', 'dot', 'cross', 'normalize',
    'texture2D', 'textureCube'];
  return builtins.includes(token);
};

const isTypeKeyword = (token: string): boolean => {
  const types = ['float', 'int', 'bool', 'void', 'vec2', 'vec3', 'vec4', 'ivec2', 'ivec3', 'ivec4',
    'bvec2', 'bvec3', 'bvec4', 'mat2', 'mat3', 'mat4', 'sampler2D', 'samplerCube',
    'lowp', 'mediump', 'highp', 'precision', 'attribute', 'uniform', 'varying',
    'const', 'invariant', 'in', 'out', 'inout', 'struct'];
  return types.includes(token);
};

export const detectConflicts = (
  sourceSource: string,
  targetSource: string,
  baseSource?: string
): ConflictLine[] => {
  const sourceLines = sourceSource.split('\n');
  const targetLines = targetSource.split('\n');
  const baseLines = baseSource ? baseSource.split('\n') : null;
  const conflicts: ConflictLine[] = [];
  const maxLines = Math.max(sourceLines.length, targetLines.length);

  for (let i = 0; i < maxLines; i++) {
    const sourceLine = sourceLines[i] || '';
    const targetLine = targetLines[i] || '';
    const baseLine = baseLines ? (baseLines[i] || '') : undefined;

    if (sourceLine !== targetLine) {
      const sourceChanged = baseLine !== undefined ? sourceLine !== baseLine : true;
      const targetChanged = baseLine !== undefined ? targetLine !== baseLine : true;

      if (sourceChanged && targetChanged) {
        conflicts.push({
          lineNumber: i + 1,
          sourceLine,
          targetLine,
          baseLine
        });
      }
    }
  }

  return conflicts;
};

export const generateMergePreview = (
  sourceVertex: string,
  targetVertex: string,
  sourceFragment: string,
  targetFragment: string,
  baseVertex?: string,
  baseFragment?: string
): MergePreview => {
  const vertexConflicts = detectConflicts(sourceVertex, targetVertex, baseVertex);
  const fragmentConflicts = detectConflicts(sourceFragment, targetFragment, baseFragment);
  const hasConflicts = vertexConflicts.length > 0 || fragmentConflicts.length > 0;

  let mergedVertex = applyConflictMarkers(sourceVertex, targetVertex, vertexConflicts);
  let mergedFragment = applyConflictMarkers(sourceFragment, targetFragment, fragmentConflicts);

  if (!hasConflicts) {
    mergedVertex = sourceVertex;
    mergedFragment = sourceFragment;
  }

  return {
    hasConflicts,
    vertex_shader: mergedVertex,
    fragment_shader: mergedFragment,
    conflicts: [
      { editorType: 'vertex', conflicts: vertexConflicts },
      { editorType: 'fragment', conflicts: fragmentConflicts }
    ],
    conflictMarkers: hasConflicts ? 'yes' : 'no'
  };
};

export const applyConflictMarkers = (
  source: string,
  target: string,
  conflicts: ConflictLine[]
): string => {
  const sourceLines = source.split('\n');
  const targetLines = target.split('\n');
  const conflictMap = new Map(conflicts.map(c => [c.lineNumber, c]));
  const result: string[] = [];
  const maxLines = Math.max(sourceLines.length, targetLines.length);

  for (let i = 0; i < maxLines; i++) {
    const lineNum = i + 1;
    const conflict = conflictMap.get(lineNum);

    if (conflict) {
      result.push('<<<<<<< TARGET');
      result.push(conflict.targetLine);
      result.push('=======');
      result.push(conflict.sourceLine);
      result.push('>>>>>>> SOURCE');
    } else {
      const sourceLine = sourceLines[i] || '';
      const targetLine = targetLines[i] || '';
      result.push(sourceLine !== '' ? sourceLine : targetLine);
    }
  }

  return result.join('\n');
};

export const resolveConflicts = (
  source: string,
  target: string,
  resolutions: MergeResolution[],
  editorType: 'vertex' | 'fragment'
): string => {
  const sourceLines = source.split('\n');
  const targetLines = target.split('\n');
  const resolutionMap = new Map(
    resolutions
      .filter(r => r.editorType === editorType)
      .map(r => [r.lineNumber, r.choice])
  );
  const result: string[] = [];
  const maxLines = Math.max(sourceLines.length, targetLines.length);

  for (let i = 0; i < maxLines; i++) {
    const lineNum = i + 1;
    const choice = resolutionMap.get(lineNum);
    const sourceLine = sourceLines[i] || '';
    const targetLine = targetLines[i] || '';

    if (choice === 'source') {
      result.push(sourceLine);
    } else if (choice === 'target') {
      result.push(targetLine);
    } else if (choice === 'both') {
      if (targetLine.trim()) result.push(targetLine);
      if (sourceLine.trim() && sourceLine !== targetLine) result.push(sourceLine);
    } else {
      result.push(sourceLine !== '' ? sourceLine : targetLine);
    }
  }

  return result.join('\n');
};

export const computeDiff = (oldText: string, newText: string): DiffLine[] => {
  const oldLines = oldText.split('\n');
  const newLines = newText.split('\n');
  const result: DiffLine[] = [];

  const maxLen = Math.max(oldLines.length, newLines.length);

  for (let i = 0; i < maxLen; i++) {
    const oldLine = oldLines[i];
    const newLine = newLines[i];

    if (i >= oldLines.length) {
      result.push({ lineNumber: i + 1, type: 'add', content: newLine });
    } else if (i >= newLines.length) {
      result.push({ lineNumber: i + 1, type: 'remove', content: oldLine });
    } else if (oldLine === newLine) {
      result.push({ lineNumber: i + 1, type: 'unchanged', content: newLine });
    } else {
      result.push({ lineNumber: i + 1, type: 'remove', content: oldLine });
      result.push({ lineNumber: i + 1, type: 'add', content: newLine });
    }
  }

  return result;
};

export const computeVersionDiff = (
  oldVersion: { vertex_shader: string; fragment_shader: string },
  newVersion: { vertex_shader: string; fragment_shader: string }
): VersionDiff => {
  const vertexDiff = computeDiff(oldVersion.vertex_shader, newVersion.vertex_shader);
  const fragmentDiff = computeDiff(oldVersion.fragment_shader, newVersion.fragment_shader);

  return {
    vertex_diff: vertexDiff,
    fragment_diff: fragmentDiff,
    stats: {
      vertex_additions: vertexDiff.filter(d => d.type === 'add').length,
      vertex_deletions: vertexDiff.filter(d => d.type === 'remove').length,
      fragment_additions: fragmentDiff.filter(d => d.type === 'add').length,
      fragment_deletions: fragmentDiff.filter(d => d.type === 'remove').length,
    }
  };
};
