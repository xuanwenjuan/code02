const net = require('net');
const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');
const os = require('os');
const { Worker } = require('worker_threads');
const path = require('path');
const logger = require('./logger');
const { buildResponse, buildPacket, COMMANDS } = require('./protocolParser');
const db = require('./database');

const RPC_PORT = 9000;
const HTTP_PORT = 3001;
const WS_PORT = 3002;

const NUM_WORKERS = Math.max(2, Math.min(os.cpus().length - 1, 8));
const MAX_QUEUE_SIZE = 10000;
const QUEUE_HIGH_WATER = 8000;
const QUEUE_LOW_WATER = 2000;

let currentTemperature = 25.0;
let dbReady = false;

class WorkerPool {
  constructor(size, workerPath) {
    this.size = size;
    this.workerPath = workerPath;
    this.workers = [];
    this.availableWorkers = [];
    this.taskQueue = [];
    this.taskIdCounter = 0;
    this.pendingTasks = new Map();
    this.isInitialized = false;
  }

  async init() {
    for (let i = 0; i < this.size; i++) {
      const worker = new Worker(this.workerPath, {
        workerData: { ping: true }
      });
      
      worker.on('message', (msg) => this.handleWorkerMessage(worker, msg));
      worker.on('error', (err) => this.handleWorkerError(worker, err));
      worker.on('exit', (code) => this.handleWorkerExit(worker, code));
      
      await new Promise((resolve) => {
        const onReady = (msg) => {
          if (msg.type === 'ready') {
            worker.removeListener('message', onReady);
            resolve();
          }
        };
        worker.on('message', onReady);
      });
      
      this.workers.push(worker);
      this.availableWorkers.push(worker);
    }
    
    this.isInitialized = true;
    logger.info(`Worker pool initialized with ${this.size} workers`);
  }

  handleWorkerMessage(worker, msg) {
    if (msg.id !== undefined && this.pendingTasks.has(msg.id)) {
      const task = this.pendingTasks.get(msg.id);
      this.pendingTasks.delete(msg.id);
      
      this.availableWorkers.push(worker);
      this.processQueue();
      
      if (msg.type === 'error') {
        task.reject(new Error(msg.error));
      } else {
        task.resolve(msg.data);
      }
    }
  }

  handleWorkerError(worker, err) {
    logger.error('Worker error', { error: err.message });
    this.replaceWorker(worker);
  }

  handleWorkerExit(worker, code) {
    if (code !== 0) {
      logger.warn(`Worker exited with code ${code}, replacing...`);
      this.replaceWorker(worker);
    }
  }

  async replaceWorker(oldWorker) {
    const idx = this.workers.indexOf(oldWorker);
    if (idx > -1) this.workers.splice(idx, 1);
    
    const availIdx = this.availableWorkers.indexOf(oldWorker);
    if (availIdx > -1) this.availableWorkers.splice(availIdx, 1);
    
    try {
      const worker = new Worker(this.workerPath, {
        workerData: { ping: true }
      });
      
      worker.on('message', (msg) => this.handleWorkerMessage(worker, msg));
      worker.on('error', (err) => this.handleWorkerError(worker, err));
      worker.on('exit', (code) => this.handleWorkerExit(worker, code));
      
      this.workers.push(worker);
      this.availableWorkers.push(worker);
    } catch (err) {
      logger.error('Failed to replace worker', { error: err.message });
    }
  }

  execute(type, data) {
    return new Promise((resolve, reject) => {
      const taskId = ++this.taskIdCounter;
      const task = { id: taskId, type, data, resolve, reject };
      
      if (this.availableWorkers.length > 0) {
        this.runTask(task);
      } else {
        if (this.taskQueue.length >= MAX_QUEUE_SIZE) {
          reject(new Error('Task queue overflow'));
          return;
        }
        this.taskQueue.push(task);
      }
    });
  }

  runTask(task) {
    const worker = this.availableWorkers.shift();
    this.pendingTasks.set(task.id, task);
    worker.postMessage({
      id: task.id,
      type: task.type,
      ...task.data
    });
  }

  processQueue() {
    while (this.taskQueue.length > 0 && this.availableWorkers.length > 0) {
      const task = this.taskQueue.shift();
      this.runTask(task);
    }
  }

  getStats() {
    return {
      totalWorkers: this.workers.length,
      availableWorkers: this.availableWorkers.length,
      pendingTasks: this.pendingTasks.size,
      queuedTasks: this.taskQueue.length
    };
  }

  async terminate() {
    for (const worker of this.workers) {
      try {
        await worker.terminate();
      } catch (e) {}
    }
    this.workers = [];
    this.availableWorkers = [];
  }
}

class RequestQueue {
  constructor() {
    this.queue = [];
    this.processing = false;
    this.droppedCount = 0;
    this.processedCount = 0;
    this.isPaused = false;
  }

  enqueue(item) {
    if (this.queue.length >= MAX_QUEUE_SIZE) {
      this.droppedCount++;
      if (this.droppedCount % 100 === 0) {
        logger.warn(`Request queue dropped ${this.droppedCount} packets due to overflow`);
      }
      return false;
    }
    
    if (this.queue.length >= QUEUE_HIGH_WATER && !this.isPaused) {
      this.isPaused = true;
      logger.warn(`Request queue high water mark reached (${this.queue.length}), pausing TCP reads`);
    }
    
    this.queue.push(item);
    this.process();
    return true;
  }

  async process() {
    if (this.processing || this.queue.length === 0) return;
    
    this.processing = true;
    
    while (this.queue.length > 0) {
      const item = this.queue.shift();
      this.processedCount++;
      
      if (this.queue.length <= QUEUE_LOW_WATER && this.isPaused) {
        this.isPaused = false;
        logger.info(`Request queue low water mark reached (${this.queue.length}), resuming TCP reads`);
      }
      
      try {
        await item.handler();
      } catch (err) {
        logger.error('Request processing error', { error: err.message });
      }
    }
    
    this.processing = false;
  }

  getStats() {
    return {
      size: this.queue.length,
      dropped: this.droppedCount,
      processed: this.processedCount,
      isPaused: this.isPaused
    };
  }
}

const workerPool = new WorkerPool(NUM_WORKERS, path.join(__dirname, 'packetWorker.js'));
const requestQueue = new RequestQueue();
const activeSockets = new Set();

async function waitForDb() {
  while (!db.db) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  dbReady = true;
  logger.info('Database ready');
}

const rpcServer = net.createServer((socket) => {
  const clientAddr = `${socket.remoteAddress}:${socket.remotePort}`;
  logger.info('New RPC connection', { client: clientAddr });

  let buffer = Buffer.alloc(0);
  activeSockets.add(socket);

  socket.on('data', (data) => {
    if (requestQueue.isPaused) {
      socket.pause();
      const checkResume = setInterval(() => {
        if (!requestQueue.isPaused) {
          socket.resume();
          clearInterval(checkResume);
        }
      }, 10);
    }

    buffer = Buffer.concat([buffer, data]);
    
    while (buffer.length >= 6) {
      const payloadLength = buffer.readUInt32LE(0);
      const totalPacketLength = 6 + payloadLength;
      
      if (payloadLength > 1048576) {
        logger.warn('Absurd payload length, resetting buffer', { payloadLength, client: clientAddr });
        buffer = Buffer.alloc(0);
        break;
      }
      
      if (buffer.length < totalPacketLength) {
        break;
      }
      
      const packetCopy = Buffer.from(buffer.slice(0, totalPacketLength));
      buffer = buffer.slice(totalPacketLength);
      
      requestQueue.enqueue({
        handler: () => handlePacket(packetCopy, socket, clientAddr)
      });
    }
  });

  socket.on('end', () => {
    logger.info('RPC connection closed', { client: clientAddr });
    activeSockets.delete(socket);
  });

  socket.on('error', (err) => {
    logger.error('RPC socket error', { client: clientAddr, error: err.message });
    activeSockets.delete(socket);
  });
});

async function handlePacket(packet, socket, clientAddr, sessionId = null) {
  try {
    const hexData = packet.toString('hex');
    const payloadLength = packet.readUInt32LE(0);
    const commandId = packet.length >= 6 ? packet.readUInt16LE(4) : 0;
    
    const parsed = await workerPool.execute('parse', {
      data: Array.from(packet)
    });

    let responseSuccess = true;
    let response;

    if (!parsed.isValid) {
      response = buildResponse(parsed.commandId || 0, false);
      responseSuccess = false;
    } else {
      switch (parsed.commandId) {
        case COMMANDS.QUERY_TEMP:
          response = buildResponse(COMMANDS.QUERY_TEMP, true, currentTemperature);
          responseSuccess = true;
          break;
          
        case COMMANDS.SET_TEMP:
          if (parsed.parsedPayload && typeof parsed.parsedPayload.temperature === 'number') {
            currentTemperature = parsed.parsedPayload.temperature;
            response = buildResponse(COMMANDS.SET_TEMP, true);
            responseSuccess = true;
          } else {
            response = buildResponse(COMMANDS.SET_TEMP, false);
            responseSuccess = false;
          }
          break;
          
        default:
          response = buildResponse(parsed.commandId, false);
          responseSuccess = false;
      }
    }

    const anomalyType = db.classifyAnomaly(parsed, responseSuccess);

    const broadcastData = {
      id: null,
      timestamp: new Date().toISOString(),
      hex: hexData,
      payloadLength: parsed.payloadLength,
      commandId: parsed.commandId,
      commandName: parsed.commandName,
      payload: parsed.payload,
      parsedPayload: parsed.parsedPayload,
      isValid: parsed.isValid,
      errors: parsed.errors,
      sourceIp: clientAddr,
      anomalyType,
      fuzzSessionId: sessionId
    };

    broadcastToClients({
      type: 'new_request',
      data: broadcastData
    });

    db.insertRequest(parsed, clientAddr, responseSuccess, sessionId);

    if (response && !socket.destroyed) {
      try {
        socket.write(response);
      } catch (e) {}
    }

    return { parsed, response, responseSuccess };
  } catch (error) {
    logger.error('Packet handling failed', { error: error.message });
    
    if (!socket.destroyed) {
      try {
        const errResponse = buildResponse(0, false);
        socket.write(errResponse);
      } catch (e) {}
    }
    return null;
  }
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

app.get('/api/requests', (req, res) => {
  const limit = parseInt(req.query.limit) || 100;
  const requests = db.getAllRequests(limit);
  res.json(requests);
});

app.get('/api/requests/:id', (req, res) => {
  const request = db.getRequestById(req.params.id);
  if (!request) {
    return res.status(404).json({ error: 'Request not found' });
  }
  res.json(request);
});

app.post('/api/replay/hex', async (req, res) => {
  const { hex } = req.body;
  
  if (!hex || hex.length < 12 || hex.length % 2 !== 0) {
    return res.status(400).json({ success: false, error: 'Invalid hex data' });
  }

  try {
    const packet = Buffer.from(hex, 'hex');
    const commandId = packet.length >= 6 ? packet.readUInt16LE(4) : 0;
    
    const request = { hex, commandId, id: null };
    const result = await sendRequestForReplay(request);
    res.json(result);
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post('/api/replay/batch', async (req, res) => {
  const { ids, hexes, interval = 100 } = req.body;
  
  const replayItems = [];
  
  if (Array.isArray(ids)) {
    for (const id of ids) {
      const request = db.getRequestById(id);
      if (request && request.hex && request.hex.length >= 12) {
        replayItems.push({ id, hex: request.hex, commandId: request.commandId });
      } else {
        replayItems.push({ id, hex: null, error: 'Request not found or invalid hex' });
      }
    }
  }
  
  if (Array.isArray(hexes)) {
    for (let i = 0; i < hexes.length; i++) {
      const hex = hexes[i];
      if (hex && hex.length >= 12 && hex.length % 2 === 0) {
        try {
          const packet = Buffer.from(hex, 'hex');
          const commandId = packet.length >= 6 ? packet.readUInt16LE(4) : 0;
          replayItems.push({ id: null, hex, commandId });
        } catch (e) {
          replayItems.push({ id: null, hex, error: 'Invalid hex data' });
        }
      } else {
        replayItems.push({ id: null, hex, error: 'Invalid hex data' });
      }
    }
  }

  if (replayItems.length === 0) {
    return res.status(400).json({ error: 'ids or hexes array is required' });
  }

  if (replayItems.length > 1000) {
    return res.status(400).json({ error: 'Maximum 1000 requests per batch' });
  }

  const results = [];
  let successCount = 0;
  let failedCount = 0;

  for (let i = 0; i < replayItems.length; i++) {
    const item = replayItems[i];
    
    if (!item.hex) {
      results.push({ id: item.id, success: false, error: item.error, index: i });
      failedCount++;
      continue;
    }

    try {
      const result = await sendRequestForReplay(item);
      results.push({ id: item.id, ...result, index: i });
      if (result.success) successCount++;
      else failedCount++;
    } catch (error) {
      results.push({ id: item.id, success: false, error: error.message, index: i });
      failedCount++;
    }

    if (i < replayItems.length - 1 && interval > 0) {
      await new Promise(resolve => setTimeout(resolve, interval));
    }
  }

  res.json({
    success: true,
    total: replayItems.length,
    successCount,
    failedCount,
    results
  });
});

app.post('/api/replay/:id', async (req, res) => {
  const request = db.getRequestById(req.params.id);
  if (!request) {
    return res.status(404).json({ error: 'Request not found' });
  }

  if (!request.hex || request.hex.length < 12) {
    return res.status(400).json({ success: false, error: 'Invalid hex data for replay' });
  }

  try {
    const result = await sendRequestForReplay(request);
    res.json(result);
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

async function sendRequestForReplay(request) {
  return new Promise((resolve, reject) => {
    const hexData = request.hex;
    const packet = Buffer.from(hexData, 'hex');
    
    const client = new net.Socket();
    let hasResponded = false;
    let timeout = null;

    const cleanup = () => {
      if (timeout) {
        clearTimeout(timeout);
        timeout = null;
      }
      try { client.destroy(); } catch (e) {}
    };

    timeout = setTimeout(() => {
      if (!hasResponded) {
        hasResponded = true;
        cleanup();
        resolve({
          success: false,
          requestId: request.id,
          error: 'Connection timeout'
        });
      }
    }, 3000);

    client.connect(RPC_PORT, '127.0.0.1', () => {
      if (!hasResponded) {
        client.write(packet);
      }
    });

    client.on('data', (data) => {
      if (!hasResponded) {
        hasResponded = true;
        cleanup();
        resolve({
          success: true,
          requestId: request.id,
          responseHex: data.toString('hex'),
          response: parseReplayResponse(request.commandId, data)
        });
      }
    });

    client.on('error', (err) => {
      if (!hasResponded) {
        hasResponded = true;
        cleanup();
        resolve({
          success: false,
          requestId: request.id,
          error: err.message
        });
      }
    });

    client.on('close', () => {
      if (!hasResponded) {
        hasResponded = true;
        cleanup();
        resolve({
          success: false,
          requestId: request.id,
          error: 'Connection closed'
        });
      }
    });
  });
}

app.delete('/api/requests', (req, res) => {
  const count = db.clearAll();
  broadcastToClients({ type: 'clear' });
  res.json({ success: true, cleared: count });
});

app.get('/api/stats/overall', (req, res) => {
  const stats = db.getOverallStats();
  res.json(stats);
});

app.get('/api/stats/anomaly', (req, res) => {
  const sessionId = req.query.session_id || null;
  const timeRange = parseInt(req.query.hours) || 24;
  const stats = db.getAnomalyStats(sessionId, timeRange);
  res.json(stats);
});

app.get('/api/stats/timeseries', (req, res) => {
  const timeRange = parseInt(req.query.hours) || 24;
  const stats = db.getTimeSeriesStats(timeRange);
  res.json(stats);
});

app.get('/api/stats/performance', (req, res) => {
  const dbStats = db.getQueueStats();
  const queueStats = requestQueue.getStats();
  const workerStats = workerPool.getStats();
  
  res.json({
    timestamp: Date.now(),
    database: dbStats,
    requestQueue: queueStats,
    workerPool: workerStats,
    activeConnections: activeSockets.size,
    currentTemperature
  });
});

app.get('/api/fuzz/sessions', (req, res) => {
  const limit = parseInt(req.query.limit) || 50;
  const sessions = db.getFuzzSessions(limit);
  res.json(sessions);
});

app.post('/api/fuzz/session', (req, res) => {
  const { sessionId, config } = req.body;
  if (!sessionId) {
    return res.status(400).json({ error: 'sessionId is required' });
  }
  const id = db.createFuzzSession(sessionId, config || {});
  if (id) {
    res.json({ success: true, sessionId: id });
  } else {
    res.status(500).json({ success: false, error: 'Failed to create session' });
  }
});

app.put('/api/fuzz/session/:id', (req, res) => {
  const { id } = req.params;
  const stats = req.body;
  db.updateFuzzSession(id, stats);
  res.json({ success: true });
});

app.get('/api/fuzz/config', (req, res) => {
  res.json({
    defaultConfig: {
      bit_flip: true,
      byte_flip: true,
      boundary_insert: true,
      dict_replace: true,
      length_mutation: true,
      command_mutation: true,
      bit_flip_prob: 0.1,
      byte_flip_prob: 0.1,
      boundary_prob: 0.15,
      dict_prob: 0.2
    },
    strategies: [
      { id: 'bit_flip', name: 'Bit翻转', description: '随机翻转数据包中的bit位' },
      { id: 'byte_flip', name: 'Byte替换', description: '随机替换字节为随机值' },
      { id: 'boundary_insert', name: '边界插入', description: '插入0x00, 0xFF等边界值' },
      { id: 'dict_replace', name: '字典替换', description: '替换payload中数字为负数/极大值等' },
      { id: 'length_mutation', name: '长度变异', description: '使payload长度声明与实际不匹配' },
      { id: 'command_mutation', name: '命令ID变异', description: '使用非法的命令ID' }
    ]
  });
});

app.post('/api/fuzz/start', (req, res) => {
  const { count, delay, config, sessionId } = req.body;
  const actualSessionId = sessionId || `fuzz_${Date.now()}`;
  
  db.createFuzzSession(actualSessionId, config || {});
  
  const { spawn } = require('child_process');
  const args = [
    'cli/fuzzer.py',
    '--count', count || 100,
    '--delay', delay || 0.1,
    '--mode', 'intelligent',
    '--session-id', actualSessionId
  ];
  
  if (config) {
    if (!config.bit_flip) args.push('--no-bit-flip');
    if (!config.byte_flip) args.push('--no-byte-flip');
    if (!config.boundary_insert) args.push('--no-boundary');
    if (!config.dict_replace) args.push('--no-dict');
    if (!config.length_mutation) args.push('--no-length');
    if (!config.command_mutation) args.push('--no-command');
    if (config.bit_flip_prob) args.push('--bit-flip-prob', config.bit_flip_prob);
    if (config.byte_flip_prob) args.push('--byte-flip-prob', config.byte_flip_prob);
    if (config.boundary_prob) args.push('--boundary-prob', config.boundary_prob);
    if (config.dict_prob) args.push('--dict-prob', config.dict_prob);
  }
  
  logger.info('Starting fuzzer process', { args });
  
  const fuzzer = spawn('python', args, {
    cwd: __dirname + '/..'
  });
  
  let output = '';
  fuzzer.stdout.on('data', (data) => {
    output += data.toString();
    broadcastToClients({
      type: 'fuzz_output',
      data: data.toString()
    });
  });
  
  fuzzer.stderr.on('data', (data) => {
    logger.error('Fuzzer stderr', { data: data.toString() });
  });
  
  fuzzer.on('close', (code) => {
    logger.info('Fuzzer process finished', { code });
    
    const statsMatch = output.match(/Sent: (\d+)[\s\S]*?Success: (\d+)[\s\S]*?Crash: (\d+)[\s\S]*?Protocol Violation: (\d+)[\s\S]*?Timeout: (\d+)/);
    if (statsMatch) {
      db.updateFuzzSession(actualSessionId, {
        sent: parseInt(statsMatch[1]),
        success: parseInt(statsMatch[2]),
        crash: parseInt(statsMatch[3]),
        protocol_violation: parseInt(statsMatch[4]),
        timeout: parseInt(statsMatch[5])
      });
    }
    
    broadcastToClients({
      type: 'fuzz_complete',
      data: { sessionId: actualSessionId, code }
    });
  });
  
  res.json({
    success: true,
    sessionId: actualSessionId,
    message: 'Fuzzing started'
  });
});

function parseReplayResponse(commandId, data) {
  if (data.length < 1) return null;
  
  const code = data.readUInt8(0);
  const success = code === 0;
  
  if (commandId === COMMANDS.QUERY_TEMP && data.length >= 5) {
    const temp = data.readFloatLE(1);
    return { success, code, temperature: temp };
  }
  
  return { success, code };
}

const httpServer = http.createServer(app);
const wss = new WebSocket.Server({ port: WS_PORT });

const clients = new Set();

wss.on('connection', (ws) => {
  logger.info('WebSocket client connected');
  clients.add(ws);

  ws.on('close', () => {
    logger.info('WebSocket client disconnected');
    clients.delete(ws);
  });

  ws.on('error', (err) => {
    logger.error('WebSocket error', { error: err.message });
    clients.delete(ws);
  });
});

let broadcastCount = 0;
const BROADCAST_THROTTLE_INTERVAL = 50;
let lastBroadcastTime = 0;
let broadcastBuffer = [];
let broadcastTimer = null;

function broadcastToClients(message) {
  if (message.type === 'new_request') {
    broadcastBuffer.push(message.data);
    
    if (!broadcastTimer) {
      broadcastTimer = setTimeout(() => {
        const batch = broadcastBuffer.splice(0);
        broadcastTimer = null;
        if (batch.length === 0) return;
        
        const msg = JSON.stringify({
          type: 'new_requests_batch',
          data: batch
        });
        for (const client of clients) {
          if (client.readyState === WebSocket.OPEN) {
            try {
              client.send(msg);
            } catch (e) {
              clients.delete(client);
            }
          }
        }
      }, BROADCAST_THROTTLE_INTERVAL);
    }
    return;
  }
  
  const data = JSON.stringify(message);
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(data);
      } catch (e) {
        clients.delete(client);
      }
    }
  }
}

async function startServers() {
  await waitForDb();
  await workerPool.init();
  
  rpcServer.listen(RPC_PORT, () => {
    logger.info(`RPC server listening on port ${RPC_PORT}`);
  });

  httpServer.listen(HTTP_PORT, () => {
    logger.info(`HTTP API server listening on port ${HTTP_PORT}`);
  });

  logger.info(`WebSocket server listening on port ${WS_PORT}`);
  logger.info(`Worker pool initialized with ${NUM_WORKERS} workers`);
  logger.info('System ready');
}

process.on('SIGINT', async () => {
  logger.info('Shutting down...');
  await workerPool.terminate();
  db.stopBatchFlush();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  logger.info('Shutting down...');
  await workerPool.terminate();
  db.stopBatchFlush();
  process.exit(0);
});

startServers().catch(err => {
  logger.error('Failed to start servers', { error: err.message });
  process.exit(1);
});
