const { db } = require('./db');

const AuditLogger = {
  OPERATION_TYPES: {
    CONFIG_CREATE: 'config_create',
    CONFIG_UPDATE: 'config_update',
    CONFIG_ROLLBACK: 'config_rollback',
    GRAY_RULE_UPDATE: 'gray_rule_update',
    GRAY_RULE_TOGGLE: 'gray_rule_toggle',
    APP_CREATE: 'app_create',
    APP_DELETE: 'app_delete',
  },

  log(appId, operation, data = {}) {
    const {
      operator = 'system',
      configKey = null,
      oldValue = null,
      newValue = null,
      version = null,
      isGray = false,
      details = null,
    } = data;

    const info = db.prepare(
      `INSERT INTO audit_logs 
       (app_id, operation, operator, config_key, old_value, new_value, version, is_gray, details)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      appId,
      operation,
      operator,
      configKey,
      oldValue,
      newValue,
      version,
      isGray ? 1 : 0,
      details ? JSON.stringify(details) : null
    );

    return db.prepare('SELECT * FROM audit_logs WHERE id = ?').get(info.lastInsertRowid);
  },

  getLogs(appId, filters = {}) {
    const { operation = null, limit = 100, offset = 0 } = filters;

    let query = 'SELECT * FROM audit_logs WHERE app_id = ?';
    const params = [appId];

    if (operation) {
      query += ' AND operation = ?';
      params.push(operation);
    }

    query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    return db.prepare(query).all(...params);
  },

  getLogCount(appId, filters = {}) {
    const { operation = null } = filters;

    let query = 'SELECT COUNT(*) as count FROM audit_logs WHERE app_id = ?';
    const params = [appId];

    if (operation) {
      query += ' AND operation = ?';
      params.push(operation);
    }

    return db.prepare(query).get(...params).count;
  },

  getOperationTypes() {
    return Object.values(this.OPERATION_TYPES);
  },
};

module.exports = AuditLogger;
