import { PeerConnection } from './PeerConnection.js';
import { signalingClient } from './SignalingClient.js';
import { CONFIG } from '../config.js';

export class PeerManager {
  constructor() {
    this.connections = new Map();
    this.listeners = new Map();
    this._setupSignalingListeners();
  }

  _setupSignalingListeners() {
    signalingClient.on('signal', async (data) => {
      const { fromPeerId, signalData } = data;
      
      let connection = this.connections.get(fromPeerId);
      
      if (signalData.type === 'offer') {
        if (connection && connection.pc && 
            connection.pc.signalingState !== 'stable') {
          console.log(`Connection for ${fromPeerId} in wrong state, recreating...`);
          this._removeConnection(fromPeerId);
          connection = null;
        }
        
        if (!connection) {
          connection = this._createConnection(fromPeerId, false);
        }
      }
      
      if (!connection) {
        console.warn(`No connection for peer ${fromPeerId}, ignoring signal`);
        return;
      }

      try {
        if (signalData.type === 'offer') {
          await connection.handleOffer(signalData.sdp);
        } else if (signalData.type === 'answer') {
          await connection.handleAnswer(signalData.sdp);
        } else if (signalData.type === 'ice-candidate') {
          if (connection.pc && connection.pc.remoteDescription) {
            await connection.handleIceCandidate(signalData.candidate);
          } else {
            console.log(`Buffering ICE candidate for ${fromPeerId} (no remote description yet)`);
            if (!connection.bufferedIceCandidates) {
              connection.bufferedIceCandidates = [];
            }
            connection.bufferedIceCandidates.push(signalData.candidate);
          }
        }
      } catch (error) {
        console.error(`Error handling signal from ${fromPeerId}:`, error);
        if (signalData.type === 'offer') {
          this._removeConnection(fromPeerId);
        }
      }
    });

    signalingClient.on('peer-joined', async (data) => {
      console.log('Peer joined room:', data.peerId);
      this.emit('peer-joined', data);
      await this.connectToPeer(data.peerId, signalingClient.peerId);
    });

    signalingClient.on('peer-left', (data) => {
      console.log('Peer left room:', data.peerId);
      this._removeConnection(data.peerId);
      this.emit('peer-left', data);
    });

    signalingClient.on('peer-status-updated', (data) => {
      this.emit('peer-status-updated', data);
    });
  }

  _createConnection(peerId, isInitiator) {
    const connection = new PeerConnection(peerId, isInitiator, signalingClient.peerId);
    
    connection.on('connected', (data) => {
      console.log(`Connected to peer ${peerId}, mode: ${data?.mode || 'unknown'}`);
      this.emit('peer-connected', { peerId, connection, mode: data?.mode });
    });

    connection.on('disconnected', () => {
      console.log(`Disconnected from peer ${peerId}`);
      this.emit('peer-disconnected', { peerId });
    });

    connection.on('connection-state-change', (data) => {
      console.log(`Connection state change for ${peerId}:`, data);
      this.emit('peer-connection-state-change', { peerId, ...data });
    });

    connection.on('connection-failed', (data) => {
      console.log(`Connection failed for ${peerId}:`, data?.reason);
      this.emit('peer-connection-failed', { peerId, ...data });
    });

    connection.on('block-request', (message) => {
      this.emit('block-request', { peerId, ...message });
    });

    connection.on('block-response', (message) => {
      this.emit('block-response', { peerId, ...message });
    });

    connection.on('have-block', (message) => {
      this.emit('have-block', { peerId, ...message });
    });

    connection.on('resource-info', (message) => {
      this.emit('resource-info', { peerId, ...message });
    });

    connection.on('resource-info-request', (message) => {
      this.emit('resource-info-request', { peerId, ...message });
    });

    connection.on('bitfield', (message) => {
      this.emit('bitfield', { peerId, ...message });
    });

    connection.on('bitfield-request', (message) => {
      this.emit('bitfield-request', { peerId, ...message });
    });

    connection.on('reputation-request', (message) => {
      this.emit('reputation-request', { peerId, ...message });
    });

    connection.on('reputation-response', (message) => {
      this.emit('reputation-response', { peerId, ...message });
    });

    this.connections.set(peerId, connection);
    return connection;
  }

  async connectToPeer(peerId, myPeerId = null) {
    if (this.connections.has(peerId)) {
      const existing = this.connections.get(peerId);
      if (existing.isConnected) {
        return existing;
      }
    }

    if (myPeerId && peerId > myPeerId) {
      console.log(`Waiting for peer ${peerId} to initiate connection (our ID is smaller)`);
      return null;
    }

    console.log(`Initiating connection to peer ${peerId}`);
    const connection = this._createConnection(peerId, true);
    
    try {
      await connection.createOffer();
      return connection;
    } catch (error) {
      console.error(`Error connecting to peer ${peerId}:`, error);
      this._removeConnection(peerId);
      throw error;
    }
  }

  _removeConnection(peerId) {
    const connection = this.connections.get(peerId);
    if (connection) {
      connection.close();
      this.connections.delete(peerId);
    }
  }

  getConnection(peerId) {
    return this.connections.get(peerId);
  }

  getConnectedPeers() {
    const peers = [];
    for (const [peerId, connection] of this.connections.entries()) {
      if (connection.isConnected) {
        peers.push(peerId);
      }
    }
    return peers;
  }

  getAllConnections() {
    return Array.from(this.connections.entries()).map(([peerId, connection]) => ({
      peerId,
      isConnected: connection.isConnected,
      ...connection.getConnectionState()
    }));
  }

  getPeerConnectionState(peerId) {
    const connection = this.connections.get(peerId);
    if (connection) {
      return connection.getConnectionState();
    }
    return {
      state: CONFIG.CONNECTION_STATE.DISCONNECTED,
      mode: null,
      isConnected: false
    };
  }

  getConnectedPeersWithState() {
    const peers = [];
    for (const [peerId, connection] of this.connections.entries()) {
      if (connection.isConnected) {
        peers.push({
          peerId,
          ...connection.getConnectionState()
        });
      }
    }
    return peers;
  }

  sendBlockRequest(peerId, resourceUrl, blockIndex, offset, length) {
    const connection = this.connections.get(peerId);
    if (connection && connection.isConnected) {
      return connection.sendBlockRequest(resourceUrl, blockIndex, offset, length);
    }
    return false;
  }

  sendBlockResponse(peerId, requestId, resourceUrl, blockIndex, data) {
    const connection = this.connections.get(peerId);
    if (connection && connection.isConnected) {
      return connection.sendBlockResponse(requestId, resourceUrl, blockIndex, data);
    }
    return false;
  }

  sendHaveBlock(peerId, resourceUrl, blockIndex) {
    const connection = this.connections.get(peerId);
    if (connection && connection.isConnected) {
      return connection.sendHaveBlock(resourceUrl, blockIndex);
    }
    return false;
  }

  broadcastHaveBlock(resourceUrl, blockIndex) {
    for (const [peerId, connection] of this.connections.entries()) {
      if (connection.isConnected) {
        connection.sendHaveBlock(resourceUrl, blockIndex);
      }
    }
  }

  sendResourceInfo(peerId, resourceUrl, totalSize, blockCount, hash, mimeType) {
    const connection = this.connections.get(peerId);
    if (connection && connection.isConnected) {
      return connection.sendResourceInfo(resourceUrl, totalSize, blockCount, hash, mimeType);
    }
    return false;
  }

  broadcastResourceInfo(resourceUrl, totalSize, blockCount, hash, mimeType) {
    for (const [peerId, connection] of this.connections.entries()) {
      if (connection.isConnected) {
        connection.sendResourceInfo(resourceUrl, totalSize, blockCount, hash, mimeType);
      }
    }
  }

  sendResourceInfoRequest(peerId, resourceUrl) {
    const connection = this.connections.get(peerId);
    if (connection && connection.isConnected) {
      return connection.sendResourceInfoRequest(resourceUrl);
    }
    return false;
  }

  sendBitfield(peerId, resourceUrl, bitfield, blockCount) {
    const connection = this.connections.get(peerId);
    if (connection && connection.isConnected) {
      return connection.sendBitfield(resourceUrl, bitfield, blockCount);
    }
    return false;
  }

  sendBitfieldRequest(peerId, resourceUrl) {
    const connection = this.connections.get(peerId);
    if (connection && connection.isConnected) {
      return connection.sendBitfieldRequest(resourceUrl);
    }
    return false;
  }

  sendReputationRequest(peerId) {
    const connection = this.connections.get(peerId);
    if (connection && connection.isConnected) {
      return connection.sendReputationRequest();
    }
    return false;
  }

  sendReputationResponse(peerId, reputationStats) {
    const connection = this.connections.get(peerId);
    if (connection && connection.isConnected) {
      return connection.sendReputationResponse(reputationStats);
    }
    return false;
  }

  broadcastBitfield(resourceUrl, bitfield, blockCount) {
    for (const [peerId, connection] of this.connections.entries()) {
      if (connection.isConnected) {
        connection.sendBitfield(resourceUrl, bitfield, blockCount);
      }
    }
  }

  closeAll() {
    for (const [peerId] of this.connections.entries()) {
      this._removeConnection(peerId);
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

export const peerManager = new PeerManager();
