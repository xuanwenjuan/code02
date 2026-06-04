import initSqlJs from 'sql.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_FILE = path.join(__dirname, 'data', 'p2p-cache.db');

class Database {
  constructor() {
    this.db = null;
    this.readyPromise = this._init();
  }

  async _init() {
    const SQL = await initSqlJs();
    
    const dataDir = path.dirname(DB_FILE);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }

    if (fs.existsSync(DB_FILE)) {
      const fileBuffer = fs.readFileSync(DB_FILE);
      this.db = new SQL.Database(fileBuffer);
    } else {
      this.db = new SQL.Database();
    }

    this._createTables();
    this._startAutoSave();
    
    console.log('SQLite database initialized');
  }

  _createTables() {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS share_codes (
        code TEXT PRIMARY KEY,
        resource_url TEXT NOT NULL,
        resource_name TEXT,
        resource_size INTEGER,
        resource_hash TEXT,
        peer_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        access_count INTEGER DEFAULT 0,
        last_accessed INTEGER
      )
    `);

    this.db.run(`
      CREATE INDEX IF NOT EXISTS idx_share_codes_resource_url ON share_codes(resource_url)
    `);

    this.db.run(`
      CREATE INDEX IF NOT EXISTS idx_share_codes_created_at ON share_codes(created_at)
    `);
  }

  _startAutoSave() {
    setInterval(() => {
      this._saveToDisk();
    }, 30000);
  }

  _saveToDisk() {
    try {
      const data = this.db.export();
      const buffer = Buffer.from(data);
      fs.writeFileSync(DB_FILE, buffer);
    } catch (error) {
      console.error('Failed to save database:', error);
    }
  }

  async ready() {
    return this.readyPromise;
  }

  generateShareCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 8; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  }

  async createShareCode(resourceUrl, resourceName, resourceSize, resourceHash, peerId) {
    await this.ready();

    const existing = this.db.exec(`
      SELECT code FROM share_codes 
      WHERE resource_url = ? AND peer_id = ?
      ORDER BY created_at DESC LIMIT 1
    `, [resourceUrl, peerId]);

    if (existing.length > 0 && existing[0].values.length > 0) {
      return existing[0].values[0][0];
    }

    let code;
    let attempts = 0;
    do {
      code = this.generateShareCode();
      const result = this.db.exec('SELECT code FROM share_codes WHERE code = ?', [code]);
      if (result[0]?.values.length === 0) {
        break;
      }
      attempts++;
    } while (attempts < 10);

    if (attempts >= 10) {
      throw new Error('Failed to generate unique share code');
    }

    const now = Date.now();
    this.db.run(`
      INSERT INTO share_codes (code, resource_url, resource_name, resource_size, resource_hash, peer_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [code, resourceUrl, resourceName || null, resourceSize || null, resourceHash || null, peerId, now]);

    this._saveToDisk();
    return code;
  }

  async getShareCode(code) {
    await this.ready();
    
    const result = this.db.exec(`
      SELECT code, resource_url, resource_name, resource_size, resource_hash, peer_id, created_at, access_count
      FROM share_codes WHERE code = ?
    `, [code.toUpperCase()]);

    if (result.length === 0 || result[0].values.length === 0) {
      return null;
    }

    const row = result[0].values[0];
    const shareCode = {
      code: row[0],
      resourceUrl: row[1],
      resourceName: row[2],
      resourceSize: row[3],
      resourceHash: row[4],
      peerId: row[5],
      createdAt: row[6],
      accessCount: row[7]
    };

    this.db.run(`
      UPDATE share_codes 
      SET access_count = access_count + 1, last_accessed = ?
      WHERE code = ?
    `, [Date.now(), code.toUpperCase()]);

    return shareCode;
  }

  async getShareCodesByPeer(peerId) {
    await this.ready();
    
    const result = this.db.exec(`
      SELECT code, resource_url, resource_name, resource_size, resource_hash, created_at, access_count
      FROM share_codes WHERE peer_id = ?
      ORDER BY created_at DESC
    `, [peerId]);

    if (result.length === 0) {
      return [];
    }

    return result[0].values.map(row => ({
      code: row[0],
      resourceUrl: row[1],
      resourceName: row[2],
      resourceSize: row[3],
      resourceHash: row[4],
      createdAt: row[5],
      accessCount: row[6]
    }));
  }

  async getAllShareCodes(limit = 100) {
    await this.ready();
    
    const result = this.db.exec(`
      SELECT code, resource_url, resource_name, resource_size, resource_hash, peer_id, created_at, access_count
      FROM share_codes
      ORDER BY created_at DESC
      LIMIT ?
    `, [limit]);

    if (result.length === 0) {
      return [];
    }

    return result[0].values.map(row => ({
      code: row[0],
      resourceUrl: row[1],
      resourceName: row[2],
      resourceSize: row[3],
      resourceHash: row[4],
      peerId: row[5],
      createdAt: row[6],
      accessCount: row[7]
    }));
  }

  async deleteShareCode(code, peerId) {
    await this.ready();
    
    const result = this.db.run(`
      DELETE FROM share_codes WHERE code = ? AND peer_id = ?
    `, [code.toUpperCase(), peerId]);

    this._saveToDisk();
    return result.changes > 0;
  }

  close() {
    this._saveToDisk();
    this.db.close();
  }
}

export const database = new Database();
