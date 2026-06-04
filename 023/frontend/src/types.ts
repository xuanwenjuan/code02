export interface Shader {
  id: string;
  name: string;
  created_at: string;
}

export interface Branch {
  id: string;
  shader_id: string;
  name: string;
  head_version_id: string | null;
  is_default: boolean;
  created_at: string;
  owner_id?: string;
  vertex_shader?: string;
  fragment_shader?: string;
  head_version_name?: string;
}

export interface ShaderVersion {
  id: string;
  shader_id: string;
  branch_id: string;
  vertex_shader: string;
  fragment_shader: string;
  version_name: string;
  created_at: string;
}

export interface CursorPosition {
  userId: string;
  userName: string;
  lineNumber: number;
  column: number;
  editorType: 'vertex' | 'fragment';
  timestamp: number;
}

export type UserRole = 'admin' | 'user';

export interface ConnectedUser {
  userId: string;
  userName: string;
  currentBranch: string;
  role: UserRole;
  cursor?: CursorPosition;
}

export interface WebSocketMessage {
  type: 'cursor' | 'join' | 'leave' | 'users' | 'rename' | 'branch' | 'role';
  payload: any;
}

export interface CompileError {
  line: number;
  message: string;
  severity: 'error' | 'warning';
}

export interface CompileResult {
  success: boolean;
  vertex_errors: CompileError[];
  fragment_errors: CompileError[];
  message: string;
}

export interface ConflictLine {
  lineNumber: number;
  sourceLine: string;
  targetLine: string;
  baseLine?: string;
}

export interface MergeConflict {
  editorType: 'vertex' | 'fragment';
  conflicts: ConflictLine[];
}

export interface MergePreview {
  hasConflicts: boolean;
  vertex_shader: string;
  fragment_shader: string;
  conflicts: MergeConflict[];
  conflictMarkers: string;
  source_branch: Branch;
  target_branch: Branch;
}

export interface MergeResolution {
  editorType: 'vertex' | 'fragment';
  lineNumber: number;
  choice: 'source' | 'target' | 'both';
}

export interface DiffLine {
  lineNumber: number;
  type: 'add' | 'remove' | 'unchanged';
  content: string;
}

export interface VersionDiff {
  vertex_diff: DiffLine[];
  fragment_diff: DiffLine[];
  stats: {
    vertex_additions: number;
    vertex_deletions: number;
    fragment_additions: number;
    fragment_deletions: number;
  };
}

export interface TimelineEntry {
  id: string;
  shader_id: string;
  branch_id: string;
  version_name: string;
  created_at: string;
}
