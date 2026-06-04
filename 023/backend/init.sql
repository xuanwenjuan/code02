CREATE TABLE IF NOT EXISTS shaders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shader_id UUID REFERENCES shaders(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  head_version_id UUID,
  is_default BOOLEAN DEFAULT FALSE,
  owner_id VARCHAR(255),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(shader_id, name)
);

CREATE TABLE IF NOT EXISTS shader_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shader_id UUID REFERENCES shaders(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES branches(id) ON DELETE CASCADE,
  vertex_shader TEXT NOT NULL,
  fragment_shader TEXT NOT NULL,
  version_name VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_branches_shader_id ON branches(shader_id);
CREATE INDEX IF NOT EXISTS idx_shader_versions_shader_id ON shader_versions(shader_id);
CREATE INDEX IF NOT EXISTS idx_shader_versions_branch_id ON shader_versions(branch_id);
CREATE INDEX IF NOT EXISTS idx_shader_versions_created_at ON shader_versions(created_at DESC);
