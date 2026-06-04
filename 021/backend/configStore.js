const { db } = require('./db');

const ConfigStore = {
  createApp(name, description = '') {
    const info = db.prepare('INSERT INTO apps (name, description) VALUES (?, ?)').run(name, description);
    return db.prepare('SELECT * FROM apps WHERE id = ?').get(info.lastInsertRowid);
  },

  listApps() {
    return db.prepare('SELECT * FROM apps ORDER BY id').all();
  },

  getApp(appId) {
    return db.prepare('SELECT * FROM apps WHERE id = ?').get(appId);
  },

  deleteApp(appId) {
    db.prepare('DELETE FROM apps WHERE id = ?').run(appId);
  },

  setConfig(appId, key, value, isGray = false) {
    const row = db.prepare(
      'SELECT COALESCE(MAX(version), 0) as max_ver FROM configs WHERE app_id = ? AND key = ? AND is_gray = ?'
    ).get(appId, key, isGray ? 1 : 0);
    const newVersion = row.max_ver + 1;

    const info = db.prepare(
      'INSERT INTO configs (app_id, key, value, version, is_gray) VALUES (?, ?, ?, ?, ?)'
    ).run(appId, key, value, newVersion, isGray ? 1 : 0);

    return db.prepare('SELECT * FROM configs WHERE id = ?').get(info.lastInsertRowid);
  },

  setConfigBatch(appId, configs, isGray = false) {
    const results = [];
    const insertConfig = db.prepare(
      'INSERT INTO configs (app_id, key, value, version, is_gray) VALUES (?, ?, ?, ?, ?)'
    );
    const getMaxVersion = db.prepare(
      'SELECT COALESCE(MAX(version), 0) as max_ver FROM configs WHERE app_id = ? AND key = ? AND is_gray = ?'
    );

    const transaction = db.transaction(() => {
      for (const { key, value } of configs) {
        const row = getMaxVersion.get(appId, key, isGray ? 1 : 0);
        const newVersion = row.max_ver + 1;
        const info = insertConfig.run(appId, key, value, newVersion, isGray ? 1 : 0);
        results.push(db.prepare('SELECT * FROM configs WHERE id = ?').get(info.lastInsertRowid));
      }
    });
    transaction();
    return results;
  },

  getConfig(appId, key, version = null, isGray = false) {
    if (version) {
      return db.prepare(
        'SELECT * FROM configs WHERE app_id = ? AND key = ? AND version = ? AND is_gray = ?'
      ).get(appId, key, version, isGray ? 1 : 0);
    }
    return db.prepare(
      'SELECT * FROM configs WHERE app_id = ? AND key = ? AND is_gray = ? ORDER BY version DESC LIMIT 1'
    ).get(appId, key, isGray ? 1 : 0);
  },

  getAllConfigVersions(appId, key, isGray = false) {
    return db.prepare(
      'SELECT * FROM configs WHERE app_id = ? AND key = ? AND is_gray = ? ORDER BY version DESC'
    ).all(appId, key, isGray ? 1 : 0);
  },

  getLatestConfigs(appId, isGray = false) {
    const rows = db.prepare(
      `SELECT * FROM configs WHERE app_id = ? AND is_gray = ? ORDER BY key, version DESC`
    ).all(appId, isGray ? 1 : 0);

    const seen = new Set();
    return rows.filter(r => {
      if (seen.has(r.key)) return false;
      seen.add(r.key);
      return true;
    });
  },

  getConfigAtVersion(appId, version, isGray = false) {
    const rows = db.prepare(
      `SELECT * FROM configs WHERE app_id = ? AND is_gray = ? AND version <= ? ORDER BY key, version DESC`
    ).all(appId, isGray ? 1 : 0, version);

    const seen = new Set();
    return rows.filter(r => {
      if (seen.has(r.key)) return false;
      seen.add(r.key);
      return true;
    });
  },

  getGlobalMaxVersion(appId, isGray = false) {
    const row = db.prepare(
      'SELECT COALESCE(MAX(version), 0) as max_ver FROM configs WHERE app_id = ? AND is_gray = ?'
    ).get(appId, isGray ? 1 : 0);
    return row.max_ver;
  },

  getAllKeysWithVersions(appId) {
    const normal = db.prepare(
      `SELECT key, MAX(version) as latest_version FROM configs 
       WHERE app_id = ? AND is_gray = 0 
       GROUP BY key ORDER BY key`
    ).all(appId);
    const gray = db.prepare(
      `SELECT key, MAX(version) as latest_version FROM configs 
       WHERE app_id = ? AND is_gray = 1 
       GROUP BY key ORDER BY key`
    ).all(appId);
    return { normal, gray };
  },
};

module.exports = ConfigStore;
