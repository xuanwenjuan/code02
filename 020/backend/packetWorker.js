const { parentPort, workerData } = require('worker_threads');

const HEADER_LENGTH = 4;
const COMMAND_ID_LENGTH = 2;

const COMMANDS = {
  QUERY_TEMP: 0x01,
  SET_TEMP: 0x02
};

function parsePacket(buffer) {
  const result = {
    raw: buffer,
    hex: buffer.toString('hex'),
    isValid: true,
    errors: [],
    payloadLength: 0,
    commandId: null,
    commandName: null,
    payload: null,
    parsedPayload: null
  };

  if (buffer.length < HEADER_LENGTH + COMMAND_ID_LENGTH) {
    result.isValid = false;
    result.errors.push('Packet too short: missing header or command ID');
    return result;
  }

  result.payloadLength = buffer.readUInt32LE(0);

  const totalExpected = HEADER_LENGTH + COMMAND_ID_LENGTH + result.payloadLength;
  if (buffer.length !== totalExpected) {
    result.isValid = false;
    result.errors.push(`Length mismatch: expected ${totalExpected} bytes, got ${buffer.length} bytes (header says payload length = ${result.payloadLength})`);
  }

  result.commandId = buffer.readUInt16LE(HEADER_LENGTH);

  if (result.commandId === COMMANDS.QUERY_TEMP) {
    result.commandName = 'QUERY_TEMP';
  } else if (result.commandId === COMMANDS.SET_TEMP) {
    result.commandName = 'SET_TEMP';
  } else {
    result.isValid = false;
    result.errors.push(`Invalid command ID: 0x${result.commandId.toString(16).padStart(4, '0')}`);
  }

  if (buffer.length > HEADER_LENGTH + COMMAND_ID_LENGTH) {
    result.payload = buffer.slice(HEADER_LENGTH + COMMAND_ID_LENGTH);
    try {
      result.parsedPayload = JSON.parse(result.payload.toString('utf8'));
    } catch (e) {
      result.isValid = false;
      result.errors.push(`JSON parse failed: ${e.message}`);
      result.parsedPayload = result.payload.toString('utf8');
    }
  }

  result.raw = undefined;
  result.payload = result.payload ? result.payload.toString('hex') : null;

  return result;
}

function buildResponse(commandId, success, data = null) {
  const RESPONSE_CODES = {
    SUCCESS: 0x00,
    ERROR: 0x01
  };

  const code = success ? RESPONSE_CODES.SUCCESS : RESPONSE_CODES.ERROR;

  if (commandId === COMMANDS.QUERY_TEMP && success && data !== null) {
    const payload = Buffer.alloc(5);
    payload.writeUInt8(code, 0);
    payload.writeFloatLE(data, 1);
    return payload;
  } else {
    const payload = Buffer.alloc(1);
    payload.writeUInt8(code, 0);
    return payload;
  }
}

parentPort.on('message', (task) => {
  try {
    if (task.type === 'parse') {
      const buffer = Buffer.from(task.data);
      const parsed = parsePacket(buffer);
      parentPort.postMessage({
        id: task.id,
        type: 'parse_result',
        data: parsed
      });
    } else if (task.type === 'build_response') {
      const response = buildResponse(task.commandId, task.success, task.data);
      parentPort.postMessage({
        id: task.id,
        type: 'response_result',
        data: response.toString('hex')
      });
    }
  } catch (error) {
    parentPort.postMessage({
      id: task.id,
      type: 'error',
      error: error.message
    });
  }
});

if (workerData && workerData.ping) {
  parentPort.postMessage({ type: 'ready' });
}
