const logger = require('./logger');

const HEADER_LENGTH = 4;
const COMMAND_ID_LENGTH = 2;

const COMMANDS = {
  QUERY_TEMP: 0x01,
  SET_TEMP: 0x02
};

const RESPONSE_CODES = {
  SUCCESS: 0x00,
  ERROR: 0x01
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

  return result;
}

function buildResponse(commandId, success, data = null) {
  const responseCode = success ? RESPONSE_CODES.SUCCESS : RESPONSE_CODES.ERROR;
  
  if (commandId === COMMANDS.QUERY_TEMP && success && data !== null) {
    const payload = Buffer.alloc(5);
    payload.writeUInt8(responseCode, 0);
    payload.writeFloatLE(data, 1);
    return payload;
  } else {
    const payload = Buffer.alloc(1);
    payload.writeUInt8(responseCode, 0);
    return payload;
  }
}

function buildPacket(commandId, payloadObj) {
  const payloadStr = JSON.stringify(payloadObj);
  const payloadBuf = Buffer.from(payloadStr, 'utf8');
  
  const packet = Buffer.alloc(HEADER_LENGTH + COMMAND_ID_LENGTH + payloadBuf.length);
  packet.writeUInt32LE(payloadBuf.length, 0);
  packet.writeUInt16LE(commandId, HEADER_LENGTH);
  payloadBuf.copy(packet, HEADER_LENGTH + COMMAND_ID_LENGTH);
  
  return packet;
}

module.exports = {
  parsePacket,
  buildResponse,
  buildPacket,
  COMMANDS,
  RESPONSE_CODES,
  HEADER_LENGTH,
  COMMAND_ID_LENGTH
};
