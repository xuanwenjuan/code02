import { io } from 'socket.io-client';
import { CONFIG } from '../config.js';

export class SignalingClient {
  constructor() {
    this.socket = null;
    this.peerId = null;
    this.currentRoomId = null;
    this.listeners = new Map();
  }

  connect() {
    return new Promise((resolve, reject) => {
      try {
        this.socket = io(CONFIG.SIGNALING_SERVER_URL, {
          transports: ['websocket', 'polling']
        });

        this.socket.on('connect', () => {
          this.peerId = this.socket.id;
          console.log('Connected to signaling server, peerId:', this.peerId);
          this.emit('connected', { peerId: this.peerId });
          resolve();
        });

        this.socket.on('connect_error', (error) => {
          console.error('Failed to connect to signaling server:', error);
          reject(error);
        });

        this.socket.on('disconnect', () => {
          console.log('Disconnected from signaling server');
          this.emit('disconnected');
        });

        this.socket.on('peer-joined', (data) => {
          console.log('Peer joined:', data.peerId);
          this.emit('peer-joined', data);
        });

        this.socket.on('peer-left', (data) => {
          console.log('Peer left:', data.peerId);
          this.emit('peer-left', data);
        });

        this.socket.on('peer-status-updated', (data) => {
          console.log('Peer status updated:', data.peerId, data.hasResource);
          this.emit('peer-status-updated', data);
        });

        this.socket.on('signal', (data) => {
          this.emit('signal', data);
        });

        this.socket.on('bitfield-updated', (data) => {
          console.log('Bitfield updated in room');
          this.emit('bitfield-updated', data);
        });

      } catch (error) {
        reject(error);
      }
    });
  }

  joinRoom(resourceUrl, hasResource = false, bitfield = null, blockCount = null) {
    return new Promise((resolve, reject) => {
      if (!this.socket || !this.socket.connected) {
        reject(new Error('Not connected to signaling server'));
        return;
      }

      this.socket.emit('join-room', { resourceUrl, hasResource, bitfield, blockCount }, (response) => {
        if (response.success) {
          this.currentRoomId = response.roomId;
          resolve(response);
        } else {
          reject(new Error('Failed to join room'));
        }
      });
    });
  }

  updateResourceStatus(hasResource) {
    if (this.socket && this.socket.connected && this.currentRoomId) {
      this.socket.emit('update-resource-status', { hasResource });
    }
  }

  sendHaveBlock(blockIndex) {
    if (this.socket && this.socket.connected && this.currentRoomId) {
      this.socket.emit('have-block', { blockIndex });
    }
  }

  sendUpdateBitfield(bitfield, blockCount) {
    if (this.socket && this.socket.connected && this.currentRoomId) {
      this.socket.emit('update-bitfield', { bitfield, blockCount });
    }
  }

  sendSignal(toPeerId, signalData) {
    if (this.socket && this.socket.connected) {
      this.socket.emit('signal', { toPeerId, signalData });
    }
  }

  disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
      this.peerId = null;
      this.currentRoomId = null;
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
          console.error(`Error in listener for event ${event}:`, error);
        }
      });
    }
  }
}

export const signalingClient = new SignalingClient();
