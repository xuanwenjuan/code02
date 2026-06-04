import { Pool } from 'pg';
import fs from 'fs';
import path from 'path';

const pool = new Pool({
  user: process.env.DB_USER || 'postgres',
  host: process.env.DB_HOST || 'localhost',
  database: process.env.DB_NAME || 'shader_db',
  password: process.env.DB_PASSWORD || 'postgres',
  port: parseInt(process.env.DB_PORT || '5432'),
});

export const initDatabase = async () => {
  try {
    const initSqlPath = path.join(__dirname, '../init.sql');
    const initSql = fs.readFileSync(initSqlPath, 'utf-8');
    await pool.query(initSql);
    console.log('Database initialized successfully');

    const result = await pool.query('SELECT COUNT(*) FROM shaders');
    if (parseInt(result.rows[0].count) === 0) {
      await pool.query(
        'INSERT INTO shaders (id, name) VALUES ($1, $2)',
        ['00000000-0000-0000-0000-000000000000', 'Default Shader']
      );

      const branchResult = await pool.query(
        'INSERT INTO branches (id, shader_id, name, is_default) VALUES ($1, $2, $3, $4) RETURNING id',
        ['11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'main', true]
      );

      const defaultBranchId = branchResult.rows[0].id;
      const versionResult = await pool.query(
        'INSERT INTO shader_versions (id, shader_id, branch_id, vertex_shader, fragment_shader, version_name) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
        [
          '22222222-2222-2222-2222-222222222222',
          '00000000-0000-0000-0000-000000000000',
          defaultBranchId,
          `attribute vec4 a_position;
attribute vec4 a_color;

uniform mat4 u_modelViewMatrix;
uniform mat4 u_projectionMatrix;

varying vec4 v_color;

void main() {
  gl_Position = u_projectionMatrix * u_modelViewMatrix * a_position;
  v_color = a_color;
}`,
          `precision mediump float;

varying vec4 v_color;

void main() {
  gl_FragColor = v_color;
}`,
          'Initial Version'
        ]
      );

      await pool.query(
        'UPDATE branches SET head_version_id = $1 WHERE id = $2',
        [versionResult.rows[0].id, defaultBranchId]
      );

      console.log('Default shader, branch and version created');
    }
  } catch (error) {
    console.error('Database initialization error:', error);
  }
};

export default pool;
