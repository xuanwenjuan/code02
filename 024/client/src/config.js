export const CONFIG = {
  SIGNALING_SERVER_URL: 'http://localhost:3001',
  RELAY_SERVER_URL: 'ws://localhost:3001/relay',
  CHUNK_SIZE: 16 * 1024,
  MAX_RETRIES: 3,
  REQUEST_TIMEOUT: 5000,
  WEBRTC_CONNECTION_TIMEOUT: 8000,
  ICE_SERVERS: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' }
  ],
  REPUTATION: {
    MIN_REPUTATION_TO_SERVE: 0.3,
    DEFAULT_REPUTATION: 0.5,
    UPLOAD_BONUS: 0.001,
    DISCONNECT_PENALTY: 0.1,
    INVALID_BLOCK_PENALTY: 0.15,
    MAX_REPUTATION: 1.0,
    MIN_REPUTATION: 0.0
  },
  CONNECTION_STATE: {
    DISCONNECTED: 'disconnected',
    CONNECTING: 'connecting',
    DIRECT: 'direct',
    RELAY: 'relay'
  }
};

export const MESSAGE_TYPES = {
  BLOCK_REQUEST: 'block_request',
  BLOCK_RESPONSE: 'block_response',
  HAVE_BLOCK: 'have_block',
  RESOURCE_INFO: 'resource_info',
  RESOURCE_INFO_REQUEST: 'resource_info_request',
  BITFIELD: 'bitfield',
  BITFIELD_REQUEST: 'bitfield_request',
  PING: 'ping',
  PONG: 'pong',
  REPUTATION_REQUEST: 'reputation_request',
  REPUTATION_RESPONSE: 'reputation_response',
  CONNECTION_STATE: 'connection_state'
};
