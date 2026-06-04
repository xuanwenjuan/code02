import { CONFIG, MESSAGE_TYPES } from '../config.js';

export class RelayConnection {
  constructor(remotePeerId, localPeerId) {
    this.remotePeerId = remotePeerId;
    this.localPeerId = localPeerId;
    this.ws = null;
    this.isConnected = false;
    this.isRegistered = false;
    this.listeners = new Map();
    this.messageQueue = [];
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 3;
  }

  async connect() {
    return new Promise((resolve, reject) => {
      try {
        const wsUrl = CONFIG.RELAY_SERVER_URL;
        console.log(`[Relay] Connecting to relay server: ${wsUrl}`);
        
        this.ws = new WebSocket(wsUrl);

        this.ws.onopen = () => {
          console.log(`[Relay] Connected to relay server`);
          this._send({
            type: 'register',
            peerId: this.localPeerId
          });
        };

        this.ws.onmessage = (event) => {
          try {
            const message = JSON.parse(event.data);
            this._handleMessage(message, resolve, reject);
          } catch (error) {
            console.error('[Relay] Failed to parse message:', error);
          }
        };

        this.ws.onclose = () => {
          console.log(`[Relay] Connection closed`);
          this.isConnected = false;
          this.isRegistered = false;
          this.emit('disconnected');
          
          if (this.reconnectAttempts < this.maxReconnectAttempts) {
            this.reconnectAttempts++;
            console.log(`[Relay] Reconnecting... attempt ${this.reconnectAttempts}`);
            setTimeout(() => this.connect(), 1000 * this.reconnectAttempts);
          }
        };

        this.ws.onerror = (error) => {
          console.error('[Relay] WebSocket error:', error);
          reject(error);
        };

        setTimeout(() => {
          if (!this.isConnected) {
            reject(new Error('Relay connection timeout'));
          }
        }, CONFIG.REQUEST_TIMEOUT);

      } catch (error) {
        reject(error);
      }
    });
  }

  _handleMessage(message, resolve, reject) {
    const { type, peerId, fromPeerId, payload, reason } = message;

    switch (type) {
      case 'registered':
        console.log(`[Relay] Registered as peer: ${peerId}`);
        this.isRegistered = true;
        this.isConnected = true;
        this.reconnectAttempts = 0;
        this.emit('connected');
        this._flushMessageQueue();
        resolve(true);
        break;

      case 'relay-message':
        if (fromPeerId === this.remotePeerId && payload) {
          this._handleRelayPayload(payload);
        }
        break;

      case 'relay-sent':
        break;

      case 'relay-failed':
        console.warn(`[Relay] Relay failed to ${message.targetPeerId}: ${reason}`);
        if (reason === 'peer-not-found') {
          this.emit('relay-failed', { reason });
        }
        break;

      case 'pong':
        break;

      case 'error':
        console.error('[Relay] Error:', message.message);
        reject(new Error(message.message));
        break;
    }
  }

  _handleRelayPayload(payload) {
    if (payload.type) {
      this.emit(payload.type, payload);
    }
  }

  send(message) {
    if (!this.isConnected || !this.ws || this.ws.readyState !== 1) {
      this.messageQueue.push(message);
      return false;
    }

    this._send({
      type: 'relay',
      peerId: this.localPeerId,
      targetPeerId: this.remotePeerId,
      payload: message
    });

    return true;
  }

  _send(message) {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(message));
    }
  }

  _flushMessageQueue() {
    while (this.messageQueue.length > 0 && this.isConnected) {
      const message = this.messageQueue.shift();
      this.send(message);
    }
  }

  disconnect() {
    this.isConnected = false;
    this.isRegistered = false;
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  on(event, callback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }
    this.listeners.get(event).push(callback);
  }

  off(event, callback) {
    if (this.listeners.has(event)) {
      const callbacks = this.listeners.get(event);
      const index = callbacks.indexOf(callback);
      if (index !== -1) {
        callbacks.splice(index, 1);
      }
    }
  }

  emit(event, data) {
    if (this.listeners.has(event)) {
      this.listeners.get(event).forEach(callback => {
        try {
          callback(data);
        } catch (error) {
          console.error(`[Relay] Error in listener for event ${event}:`, error);
        }
      });
    }
  }
}
