const path = require('path');
const fs = require('fs');
const initSqlJs = require('sql.js');
const logger = require('./logger');

const DB_PATH = path.join(__dirname, '..', 'data', 'requests.db');

const BATCH_FLUSH_INTERVAL = 100;
const BATCH_MAX_SIZE = 200;
const CACHE_MAX_SIZE = 200;
const SAVE_TO_FILE_MIN_INTERVAL = 5000;
const MAX_DB_ROWS = 10000;

class RequestDatabase {
  constructor() {
    this.db = null;
    this.SQL = null;
    
    this.writeQueue = [];
    this.queueFlushTimer = null;
    this.isFlushing = false;
    
    this.requestCache = new Map();
    this.cacheOrder = [];
    
    this.statsCache = {
      overall: null,
      overallTimestamp: 0,
      overallTTL: 2000,
      anomaly: null,
      anomalyTimestamp: 0,
      anomalyTTL: 2000,
      timeseries: null,
      timeseriesTimestamp: 0,
      timeseriesTTL: 5000
    };
    
    this.lastSaveTime = 0;
    this.saveTimer = null;
    this.pendingTaskId = 0;
    
    this.init();
    this.startBatchFlush();
  }

  async init() {
    try {
      const dbDir = path.dirname(DB_PATH);
      if (!fs.existsSync(dbDir)) {
        fs.mkdirSync(dbDir, { recursive: true });
      }

      this.SQL = await initSqlJs();

      if (fs.existsSync(DB_PATH)) {
        const fileBuffer = fs.readFileSync(DB_PATH);
        this.db = new this.SQL.Database(fileBuffer);
        logger.info('Database loaded from file');
      } else {
        this.db = new this.SQL.Database();
        logger.info('New database created');
      }

      this.db.run(`
        CREATE TABLE IF NOT EXISTS requests (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
          hex_data TEXT NOT NULL,
          payload_length INTEGER,
          command_id INTEGER,
          command_name TEXT,
          payload TEXT,
          parsed_payload TEXT,
          is_valid BOOLEAN,
          errors TEXT,
          source_ip TEXT,
          anomaly_type TEXT,
          fuzz_session_id TEXT
        )
      `);

      this.db.run(`
        CREATE TABLE IF NOT EXISTS fuzz_sessions (
          id TEXT PRIMARY KEY,
          start_time DATETIME DEFAULT CURRENT_TIMESTAMP,
          end_time DATETIME,
          config TEXT,
          total_packets INTEGER DEFAULT 0,
          success_count INTEGER DEFAULT 0,
          crash_count INTEGER DEFAULT 0,
          parse_error_count INTEGER DEFAULT 0,
          protocol_violation_count INTEGER DEFAULT 0,
          timeout_count INTEGER DEFAULT 0,
          status TEXT DEFAULT 'running'
        )
      `);

      this.db.run(`
        CREATE TABLE IF NOT EXISTS anomaly_stats (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
          anomaly_type TEXT NOT NULL,
          count INTEGER DEFAULT 0,
          session_id TEXT
        )
      `);

      const columns = this.db.exec("PRAGMA table_info(requests)");
      const colNames = columns[0]?.values.map(v => v[1]) || [];
      
      if (!colNames.includes('anomaly_type')) {
        this.db.run('ALTER TABLE requests ADD COLUMN anomaly_type TEXT');
      }
      if (!colNames.includes('fuzz_session_id')) {
        this.db.run('ALTER TABLE requests ADD COLUMN fuzz_session_id TEXT');
      }
      
      this.db.run('PRAGMA journal_mode = MEMORY');
      this.db.run('PRAGMA synchronous = OFF');
      this.db.run('PRAGMA temp_store = MEMORY');
      this.db.run('PRAGMA cache_size = 10000');
      
      this.saveToFile();
      logger.info('Database initialized with enhanced schema and performance optimizations');
    } catch (error) {
      logger.error('Database initialization failed', { error: error.message });
      throw error;
    }
  }

  startBatchFlush() {
    this.queueFlushTimer = setInterval(() => {
      this.flushQueue();
    }, BATCH_FLUSH_INTERVAL);
    this.queueFlushTimer.unref();
  }

  stopBatchFlush() {
    if (this.queueFlushTimer) {
      clearInterval(this.queueFlushTimer);
      this.queueFlushTimer = null;
    }
    this.flushQueue(true);
  }

  async flushQueue(force = false) {
    if (this.isFlushing) return;
    if (this.writeQueue.length === 0) return;
    if (!force && this.writeQueue.length < 10) return;

    this.isFlushing = true;
    
    const batch = this.writeQueue.splice(0, Math.min(BATCH_MAX_SIZE, this.writeQueue.length));
    
    try {
      this.db.run('BEGIN TRANSACTION');
      
      for (const item of batch) {
        try {
          if (item.type === 'request') {
            item.result = this._insertRequestDirect(item.data);
          } else if (item.type === 'anomaly') {
            this._insertAnomalyStatDirect(item.data);
          } else if (item.type === 'fuzz_session') {
            this._createFuzzSessionDirect(item.data);
          } else if (item.type === 'update_session') {
            this._updateFuzzSessionDirect(item.data);
          }
        } catch (itemError) {
          logger.error('Batch item error', { type: item.type, error: itemError.message });
          item.error = itemError;
        }
      }
      
      this.db.run('COMMIT');
      this.saveToFile();
      
      this.invalidateStatsCache();
      
    } catch (error) {
      try { this.db.run('ROLLBACK'); } catch (e) {}
      logger.error('Batch flush failed', { error: error.message, count: batch.length });
    } finally {
      this.isFlushing = false;
      
      if (this.writeQueue.length >= BATCH_MAX_SIZE) {
        setImmediate(() => this.flushQueue());
      }
    }
  }

  saveToFile() {
    const now = Date.now();
    if (now - this.lastSaveTime < SAVE_TO_FILE_MIN_INTERVAL) {
      if (!this.saveTimer) {
        this.saveTimer = setTimeout(() => {
          this.saveTimer = null;
          this._doSave();
        }, SAVE_TO_FILE_MIN_INTERVAL - (now - this.lastSaveTime));
        this.saveTimer.unref();
      }
      return;
    }
    this._doSave();
  }

  _doSave() {
    try {
      const data = this.db.export();
      const buffer = Buffer.from(data);
      fs.writeFileSync(DB_PATH, buffer);
      this.lastSaveTime = Date.now();
    } catch (error) {
      logger.error('Failed to save database', { error: error.message });
    }
  }

  invalidateStatsCache() {
    this.statsCache.overall = null;
    this.statsCache.anomaly = null;
    this.statsCache.timeseries = null;
  }

  _cacheRequest(request) {
    if (!request || !request.id) return;
    
    if (this.requestCache.has(request.id)) {
      const idx = this.cacheOrder.indexOf(request.id);
      if (idx > -1) this.cacheOrder.splice(idx, 1);
    }
    
    this.requestCache.set(request.id, request);
    this.cacheOrder.unshift(request.id);
    
    while (this.cacheOrder.length > CACHE_MAX_SIZE) {
      const oldestId = this.cacheOrder.pop();
      this.requestCache.delete(oldestId);
    }
  }

  _getCachedRequest(id) {
    const cached = this.requestCache.get(id);
    if (cached) {
      const idx = this.cacheOrder.indexOf(id);
      if (idx > -1) {
        this.cacheOrder.splice(idx, 1);
        this.cacheOrder.unshift(id);
      }
    }
    return cached;
  }

  classifyAnomaly(parsed, responseSuccess) {
    if (!parsed.isValid) {
      const errors = parsed.errors || [];
      for (const err of errors) {
        if (/length/i.test(err) || /Length/.test(err)) {
          return 'PROTOCOL_VIOLATION_LENGTH';
        }
        if (/command/i.test(err) || /command ID/i.test(err)) {
          return 'PROTOCOL_VIOLATION_COMMAND';
        }
        if (/JSON/i.test(err) || /parse/i.test(err)) {
          return 'PARSE_ERROR';
        }
      }
      return 'PROTOCOL_VIOLATION';
    }
    if (!responseSuccess) {
      return 'REJECTED';
    }
    return null;
  }

  _insertRequestDirect(data) {
    const { parsed, sourceIp, responseSuccess, sessionId } = data;
    const hexData = parsed.hex;
    const payloadLength = parsed.payloadLength;
    const commandId = parsed.commandId;
    const commandName = parsed.commandName;
    const payload = typeof parsed.payload === 'string' ? parsed.payload : (parsed.payload ? parsed.payload.toString('hex') : null);
    
    let parsedPayload = null;
    if (parsed.parsedPayload !== null && parsed.parsedPayload !== undefined) {
      if (typeof parsed.parsedPayload === 'string') {
        try {
          JSON.parse(parsed.parsedPayload);
          parsedPayload = parsed.parsedPayload;
        } catch (e) {
          parsedPayload = JSON.stringify(parsed.parsedPayload);
        }
      } else {
        try {
          parsedPayload = JSON.stringify(parsed.parsedPayload);
        } catch (e) {
          parsedPayload = JSON.stringify(String(parsed.parsedPayload));
        }
      }
    }
    
    const isValid = parsed.isValid ? 1 : 0;
    const errors = JSON.stringify(parsed.errors || []);
    const anomalyType = this.classifyAnomaly(parsed, responseSuccess);

    this.db.run(
      `INSERT INTO requests 
       (hex_data, payload_length, command_id, command_name, payload, parsed_payload, is_valid, errors, source_ip, anomaly_type, fuzz_session_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [hexData, payloadLength, commandId, commandName, payload, parsedPayload, isValid, errors, sourceIp, anomalyType, sessionId]
    );
    
    const result = this.db.exec('SELECT last_insert_rowid() as id');
    const id = result[0].values[0][0];

    if (anomalyType) {
      this.db.run(
        'INSERT INTO anomaly_stats (anomaly_type, count, session_id) VALUES (?, 1, ?)',
        [anomalyType, sessionId]
      );
    }

    if (id % 1000 === 0) {
      this._trimOldRows();
    }
    
    const request = {
      id,
      payloadLength,
      commandId,
      commandName,
      isValid: parsed.isValid,
      sourceIp,
      anomalyType,
      fuzzSessionId: sessionId,
      timestamp: new Date().toISOString()
    };
    
    this._cacheRequest(request);
    
    return request;
  }

  _trimOldRows() {
    try {
      const count = this.db.exec('SELECT COUNT(*) FROM requests');
      const total = count[0]?.values[0]?.[0] || 0;
      if (total > MAX_DB_ROWS) {
        const deleteCount = total - MAX_DB_ROWS + 1000;
        this.db.run(`DELETE FROM requests WHERE id IN (SELECT id FROM requests ORDER BY id ASC LIMIT ${deleteCount})`);
        this.db.run(`DELETE FROM anomaly_stats WHERE id NOT IN (SELECT MIN(id) FROM anomaly_stats GROUP BY anomaly_type, session_id)`);
        logger.info('Trimmed old database rows', { deleted: deleteCount, remaining: total - deleteCount });
      }
    } catch (e) {
      logger.error('Failed to trim old rows', { error: e.message });
    }
  }

  _insertAnomalyStatDirect(data) {
    const { anomalyType, sessionId } = data;
    this.db.run(
      'INSERT INTO anomaly_stats (anomaly_type, count, session_id) VALUES (?, 1, ?)',
      [anomalyType, sessionId]
    );
  }

  _createFuzzSessionDirect(data) {
    const { sessionId, config } = data;
    this.db.run(
      'INSERT INTO fuzz_sessions (id, config, status) VALUES (?, ?, ?)',
      [sessionId, JSON.stringify(config), 'running']
    );
  }

  _updateFuzzSessionDirect(data) {
    const { sessionId, stats } = data;
    this.db.run(
      `UPDATE fuzz_sessions SET 
        end_time = CURRENT_TIMESTAMP,
        total_packets = ?,
        success_count = ?,
        crash_count = ?,
        parse_error_count = ?,
        protocol_violation_count = ?,
        timeout_count = ?,
        status = ?
       WHERE id = ?`,
      [
        stats.sent || 0,
        stats.success || 0,
        stats.crash || 0,
        stats.parse_error || 0,
        stats.protocol_violation || 0,
        stats.timeout || 0,
        'completed',
        sessionId
      ]
    );
  }

  insertRequest(parsed, sourceIp, responseSuccess = true, sessionId = null) {
    const taskId = ++this.pendingTaskId;
    
    this.writeQueue.push({
      type: 'request',
      data: { parsed, sourceIp, responseSuccess, sessionId },
      taskId
    });

    if (this.writeQueue.length >= BATCH_MAX_SIZE) {
      setImmediate(() => this.flushQueue());
    }

    return taskId;
  }

  createFuzzSession(sessionId, config) {
    this.writeQueue.push({
      type: 'fuzz_session',
      data: { sessionId, config }
    });
    logger.info('Fuzz session queued for creation', { sessionId });
    return sessionId;
  }

  updateFuzzSession(sessionId, stats) {
    this.writeQueue.push({
      type: 'update_session',
      data: { sessionId, stats }
    });
    logger.info('Fuzz session update queued', { sessionId });
  }

  getFuzzSessions(limit = 50) {
    try {
      const results = this.db.exec(
        `SELECT * FROM fuzz_sessions ORDER BY start_time DESC LIMIT ${parseInt(limit)}`
      );
      
      if (results.length === 0) return [];
      
      const columns = results[0].columns;
      const values = results[0].values;
      
      return values.map(row => {
        const obj = {};
        for (let i = 0; i < columns.length; i++) {
          obj[columns[i]] = row[i];
        }
        return {
          id: obj.id,
          startTime: obj.start_time,
          endTime: obj.end_time,
          config: obj.config ? JSON.parse(obj.config) : null,
          totalPackets: obj.total_packets,
          successCount: obj.success_count,
          crashCount: obj.crash_count,
          parseErrorCount: obj.parse_error_count,
          protocolViolationCount: obj.protocol_violation_count,
          timeoutCount: obj.timeout_count,
          status: obj.status
        };
      });
    } catch (error) {
      logger.error('Failed to get fuzz sessions', { error: error.message });
      return [];
    }
  }

  getAnomalyStats(sessionId = null, timeRangeHours = 24) {
    const now = Date.now();
    const cacheKey = `anomaly_${sessionId || 'all'}_${timeRangeHours}`;
    
    if (this.statsCache.anomaly && 
        this.statsCache.anomalyKey === cacheKey &&
        (now - this.statsCache.anomalyTimestamp) < this.statsCache.anomalyTTL) {
      return this.statsCache.anomaly;
    }
    
    try {
      let sql = `
        SELECT anomaly_type, SUM(count) as total 
        FROM anomaly_stats 
        WHERE timestamp >= datetime('now', '-${timeRangeHours} hours')
      `;
      if (sessionId) {
        sql += ` AND session_id = '${sessionId}'`;
      }
      sql += ' GROUP BY anomaly_type ORDER BY total DESC';

      const results = this.db.exec(sql);
      
      let data = [];
      if (results.length > 0) {
        const columns = results[0].columns;
        const values = results[0].values;
        
        data = values.map(row => {
          const obj = {};
          for (let i = 0; i < columns.length; i++) {
            obj[columns[i]] = row[i];
          }
          return {
            type: obj.anomaly_type,
            count: obj.total
          };
        });
      }
      
      this.statsCache.anomaly = data;
      this.statsCache.anomalyKey = cacheKey;
      this.statsCache.anomalyTimestamp = now;
      
      return data;
    } catch (error) {
      logger.error('Failed to get anomaly stats', { error: error.message });
      return [];
    }
  }

  getTimeSeriesStats(timeRangeHours = 24) {
    const now = Date.now();
    const cacheKey = `timeseries_${timeRangeHours}`;
    
    if (this.statsCache.timeseries && 
        this.statsCache.timeseriesKey === cacheKey &&
        (now - this.statsCache.timeseriesTimestamp) < this.statsCache.timeseriesTTL) {
      return this.statsCache.timeseries;
    }
    
    try {
      const results = this.db.exec(`
        SELECT 
          strftime('%Y-%m-%d %H:00:00', timestamp) as hour,
          COUNT(*) as total,
          SUM(CASE WHEN anomaly_type IS NOT NULL THEN 1 ELSE 0 END) as anomalies,
          SUM(CASE WHEN anomaly_type LIKE 'PROTOCOL_VIOLATION%' THEN 1 ELSE 0 END) as protocol_violations,
          SUM(CASE WHEN anomaly_type = 'PARSE_ERROR' THEN 1 ELSE 0 END) as parse_errors,
          SUM(CASE WHEN anomaly_type = 'CRASH' THEN 1 ELSE 0 END) as crashes
        FROM requests
        WHERE timestamp >= datetime('now', '-${timeRangeHours} hours')
        GROUP BY hour
        ORDER BY hour ASC
      `);
      
      let data = [];
      if (results.length > 0) {
        const columns = results[0].columns;
        const values = results[0].values;
        
        data = values.map(row => {
          const obj = {};
          for (let i = 0; i < columns.length; i++) {
            obj[columns[i]] = row[i];
          }
          return {
            time: obj.hour,
            total: obj.total,
            anomalies: obj.anomalies,
            protocolViolations: obj.protocol_violations,
            parseErrors: obj.parse_errors,
            crashes: obj.crashes
          };
        });
      }
      
      this.statsCache.timeseries = data;
      this.statsCache.timeseriesKey = cacheKey;
      this.statsCache.timeseriesTimestamp = now;
      
      return data;
    } catch (error) {
      logger.error('Failed to get time series stats', { error: error.message });
      return [];
    }
  }

  getOverallStats() {
    const now = Date.now();
    
    if (this.statsCache.overall && 
        (now - this.statsCache.overallTimestamp) < this.statsCache.overallTTL) {
      return this.statsCache.overall;
    }
    
    try {
      const reqResults = this.db.exec('SELECT COUNT(*) as total FROM requests');
      const totalRequests = reqResults[0]?.values[0]?.[0] || 0;

      const anomalyResults = this.db.exec(`
        SELECT anomaly_type, COUNT(*) as count
        FROM requests
        WHERE anomaly_type IS NOT NULL
        GROUP BY anomaly_type
      `);

      const anomalyCounts = {};
      if (anomalyResults.length > 0) {
        const columns = anomalyResults[0].columns;
        const values = anomalyResults[0].values;
        for (const row of values) {
          const obj = {};
          for (let i = 0; i < columns.length; i++) {
            obj[columns[i]] = row[i];
          }
          anomalyCounts[obj.anomaly_type] = obj.count;
        }
      }

      const validResults = this.db.exec('SELECT COUNT(*) as valid FROM requests WHERE is_valid = 1');
      const validRequests = validResults[0]?.values[0]?.[0] || 0;

      const invalidResults = this.db.exec('SELECT COUNT(*) as invalid FROM requests WHERE is_valid = 0');
      const invalidRequests = invalidResults[0]?.values[0]?.[0] || 0;

      const data = {
        totalRequests,
        validRequests,
        invalidRequests,
        anomalyRate: totalRequests > 0 ? (invalidRequests / totalRequests * 100).toFixed(2) : 0,
        anomalyBreakdown: anomalyCounts
      };
      
      this.statsCache.overall = data;
      this.statsCache.overallTimestamp = now;
      
      return data;
    } catch (error) {
      logger.error('Failed to get overall stats', { error: error.message });
      return {
        totalRequests: 0,
        validRequests: 0,
        invalidRequests: 0,
        anomalyRate: 0,
        anomalyBreakdown: {}
      };
    }
  }

  getAllRequests(limit = 100) {
    try {
      const results = this.db.exec(
        `SELECT * FROM requests ORDER BY timestamp DESC LIMIT ${parseInt(limit)}`
      );
      
      if (results.length === 0) return [];
      
      const columns = results[0].columns;
      const values = results[0].values;
      
      return values.map(row => {
        const obj = {};
        for (let i = 0; i < columns.length; i++) {
          obj[columns[i]] = row[i];
        }
        const request = {
          id: obj.id,
          timestamp: obj.timestamp,
          hex: obj.hex_data,
          payloadLength: obj.payload_length,
          commandId: obj.command_id,
          commandName: obj.command_name,
          payload: obj.payload,
          parsedPayload: obj.parsed_payload ? JSON.parse(obj.parsed_payload) : null,
          isValid: obj.is_valid === 1,
          errors: obj.errors ? JSON.parse(obj.errors) : [],
          sourceIp: obj.source_ip,
          anomalyType: obj.anomaly_type,
          fuzzSessionId: obj.fuzz_session_id
        };
        this._cacheRequest(request);
        return request;
      });
    } catch (error) {
      logger.error('Failed to get all requests', { error: error.message });
      return [];
    }
  }

  getRequestById(id) {
    try {
      const results = this.db.exec(
        `SELECT * FROM requests WHERE id = ${parseInt(id)}`
      );
      
      if (results.length === 0 || results[0].values.length === 0) return null;
      
      const columns = results[0].columns;
      const row = {};
      for (let i = 0; i < columns.length; i++) {
        row[columns[i]] = results[0].values[0][i];
      }
      
      let parsedPayload = null;
      if (row.parsed_payload) {
        try {
          parsedPayload = JSON.parse(row.parsed_payload);
        } catch (e) {
          parsedPayload = row.parsed_payload;
        }
      }
      let errors = [];
      if (row.errors) {
        try {
          errors = JSON.parse(row.errors);
        } catch (e) {
          errors = [row.errors];
        }
      }
      
      const request = {
        id: row.id,
        timestamp: row.timestamp,
        hex: row.hex_data,
        payloadLength: row.payload_length,
        commandId: row.command_id,
        commandName: row.command_name,
        payload: row.payload,
        parsedPayload,
        isValid: row.is_valid === 1,
        errors,
        sourceIp: row.source_ip,
        anomalyType: row.anomaly_type,
        fuzzSessionId: row.fuzz_session_id
      };
      
      return request;
    } catch (error) {
      logger.error('Failed to get request by id', { error: error.message, id });
      return null;
    }
  }

  getQueueStats() {
    return {
      pendingWrites: this.writeQueue.length,
      cacheSize: this.requestCache.size,
      isFlushing: this.isFlushing
    };
  }

  clearAll() {
    try {
      this.writeQueue = [];
      this.requestCache.clear();
      this.cacheOrder = [];
      this.invalidateStatsCache();
      
      this.db.run('DELETE FROM requests');
      this.db.run('DELETE FROM anomaly_stats');
      this.db.run('DELETE FROM fuzz_sessions');
      this.saveToFile();
      
      const result = this.db.exec('SELECT changes() as count');
      const count = result[0].values[0][0];
      
      logger.info('Database cleared', { rowsDeleted: count });
      return count;
    } catch (error) {
      logger.error('Failed to clear database', { error: error.message });
      return 0;
    }
  }
}

const dbInstance = new RequestDatabase();

process.on('SIGINT', () => {
  dbInstance.stopBatchFlush();
  process.exit(0);
});

process.on('SIGTERM', () => {
  dbInstance.stopBatchFlush();
  process.exit(0);
});

module.exports = dbInstance;
