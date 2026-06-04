import { CONFIG, MESSAGE_TYPES } from '../config.js';
import { signalingClient } from './SignalingClient.js';
import { RelayConnection } from './RelayConnection.js';
import { reputationManager } from './ReputationManager.js';

export class PeerConnection {
  constructor(remotePeerId, isInitiator, localPeerId) {
    this.remotePeerId = remotePeerId;
    this.isInitiator = isInitiator;
    this.localPeerId = localPeerId;
    this.pc = null;
    this.dataChannel = null;
    this.relayConnection = null;
    this.connectionState = CONFIG.CONNECTION_STATE.DISCONNECTED;
    this.connectionMode = null;
    this.listeners = new Map();
    this.iceGatheringComplete = false;
    this.iceCandidates = [];
    this.messageQueue = [];
    this.connectionTimeout = null;
    this._createPeerConnection();
  }

  _createPeerConnection() {
    this.pc = new RTCPeerConnection({
      iceServers: CONFIG.ICE_SERVERS
    });

    this.pc.onicecandidate = (event) => {
      if (event.candidate) {
        console.log(`ICE candidate for ${this.remotePeerId}:`, event.candidate);
        this._sendSignal({ type: 'ice-candidate', candidate: event.candidate });
      } else {
        this.iceGatheringComplete = true;
        console.log(`ICE gathering complete for ${this.remotePeerId}`);
      }
    };

    this.pc.oniceconnectionstatechange = () => {
      console.log(`ICE connection state for ${this.remotePeerId}:`, this.pc.iceConnectionState);
      
      if (this.pc.iceConnectionState === 'connected' || this.pc.iceConnectionState === 'completed') {
        this._onDirectConnectionSuccess();
      } else if (this.pc.iceConnectionState === 'disconnected' || 
                 this.pc.iceConnectionState === 'failed' ||
                 this.pc.iceConnectionState === 'closed') {
        this._onDirectConnectionFailed();
      }
    };

    this.pc.ondatachannel = (event) => {
      if (!this.isInitiator) {
        this._setupDataChannel(event.channel);
      }
    };

    if (this.isInitiator) {
      this.dataChannel = this.pc.createDataChannel('data-channel');
      this._setupDataChannel(this.dataChannel);
    }

    this.connectionState = CONFIG.CONNECTION_STATE.CONNECTING;
    this.emit('connection-state-change', { 
      state: this.connectionState,
      mode: null
    });

    this.connectionTimeout = setTimeout(() => {
      if (this.connectionState !== CONFIG.CONNECTION_STATE.DIRECT) {
        console.log(`WebRTC connection timeout for ${this.remotePeerId}, switching to relay...`);
        this._switchToRelay();
      }
    }, CONFIG.WEBRTC_CONNECTION_TIMEOUT);
  }

  _onDirectConnectionSuccess() {
    if (this.connectionTimeout) {
      clearTimeout(this.connectionTimeout);
      this.connectionTimeout = null;
    }
    
    if (this.relayConnection) {
      this.relayConnection.disconnect();
      this.relayConnection = null;
    }

    this.connectionState = CONFIG.CONNECTION_STATE.DIRECT;
    this.connectionMode = 'direct';
    this.emit('connection-state-change', { 
      state: this.connectionState,
      mode: this.connectionMode
    });
    this.emit('connected', { mode: 'direct' });
    this._flushMessageQueue();
  }

  _onDirectConnectionFailed() {
    if (this.connectionState === CONFIG.CONNECTION_STATE.DIRECT) {
      this.emit('disconnected');
    }
    this.connectionState = CONFIG.CONNECTION_STATE.DISCONNECTED;
    
    if (this.connectionTimeout) {
      clearTimeout(this.connectionTimeout);
      this.connectionTimeout = null;
    }

    if (!this.relayConnection && this.connectionMode !== 'relay') {
      console.log(`Direct connection failed for ${this.remotePeerId}, attempting relay...`);
      this._switchToRelay();
    }
  }

  async _switchToRelay() {
    if (this.relayConnection) return;

    console.log(`Switching to relay mode for ${this.remotePeerId}`);
    this.connectionState = CONFIG.CONNECTION_STATE.CONNECTING;
    this.emit('connection-state-change', { 
      state: this.connectionState,
      mode: 'relay'
    });

    this.relayConnection = new RelayConnection(this.remotePeerId, this.localPeerId);
    
    this.relayConnection.on('connected', () => {
      console.log(`Relay connection established with ${this.remotePeerId}`);
      this.connectionState = CONFIG.CONNECTION_STATE.RELAY;
      this.connectionMode = 'relay';
      this.emit('connection-state-change', { 
        state: this.connectionState,
        mode: this.connectionMode
      });
      this.emit('connected', { mode: 'relay' });
      this._flushMessageQueue();
    });

    this.relayConnection.on('disconnected', () => {
      console.log(`Relay connection closed with ${this.remotePeerId}`);
      this.emit('disconnected');
      this.connectionState = CONFIG.CONNECTION_STATE.DISCONNECTED;
    });

    this.relayConnection.on('relay-failed', (data) => {
      console.warn(`Relay failed for ${this.remotePeerId}:`, data.reason);
      if (data.reason === 'peer-not-found') {
        this.connectionState = CONFIG.CONNECTION_STATE.DISCONNECTED;
        this.emit('connection-failed', { reason: 'peer-not-found' });
      }
    });

    this._setupRelayMessageHandlers();

    try {
      await this.relayConnection.connect();
    } catch (error) {
      console.error('Failed to establish relay connection:', error);
      this.connectionState = CONFIG.CONNECTION_STATE.DISCONNECTED;
      this.emit('connection-failed', { reason: 'relay-failed', error });
    }
  }

  _setupRelayMessageHandlers() {
    const messageTypes = [
      MESSAGE_TYPES.BLOCK_REQUEST,
      MESSAGE_TYPES.BLOCK_RESPONSE,
      MESSAGE_TYPES.HAVE_BLOCK,
      MESSAGE_TYPES.RESOURCE_INFO,
      MESSAGE_TYPES.RESOURCE_INFO_REQUEST,
      MESSAGE_TYPES.BITFIELD,
      MESSAGE_TYPES.BITFIELD_REQUEST,
      MESSAGE_TYPES.REPUTATION_REQUEST,
      MESSAGE_TYPES.REPUTATION_RESPONSE
    ];

    for (const type of messageTypes) {
      this.relayConnection.on(type, (message) => {
        this._handleMessage(message);
      });
    }
  }

  _setupDataChannel(channel) {
    this.dataChannel = channel;

    this.dataChannel.onopen = () => {
      console.log(`Data channel open with ${this.remotePeerId}`);
      this._onDirectConnectionSuccess();
    };

    this.dataChannel.onmessage = (event) => {
      try {
        const message = typeof event.data === 'string' 
          ? JSON.parse(event.data) 
          : event.data;
        this._handleMessage(message);
      } catch (error) {
        console.error('Failed to parse message:', error);
      }
    };

    this.dataChannel.onclose = () => {
      console.log(`Data channel closed with ${this.remotePeerId}`);
      if (this.connectionMode === 'direct') {
        this._onDirectConnectionFailed();
      }
    };

    this.dataChannel.onerror = (error) => {
      console.error(`Data channel error with ${this.remotePeerId}:`, error);
    };
  }

  async createOffer() {
    try {
      const offer = await this.pc.createOffer();
      await this.pc.setLocalDescription(offer);
      this._sendSignal({ type: 'offer', sdp: offer });
      return offer;
    } catch (error) {
      console.error('Error creating offer:', error);
      throw error;
    }
  }

  async handleOffer(offer) {
    try {
      await this.pc.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      this._sendSignal({ type: 'answer', sdp: answer });
      await this._processBufferedIceCandidates();
      return answer;
    } catch (error) {
      console.error('Error handling offer:', error);
      throw error;
    }
  }

  async handleAnswer(answer) {
    try {
      await this.pc.setRemoteDescription(new RTCSessionDescription(answer));
      await this._processBufferedIceCandidates();
    } catch (error) {
      console.error('Error handling answer:', error);
      throw error;
    }
  }

  async handleIceCandidate(candidate) {
    try {
      await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch (error) {
      console.error('Error handling ICE candidate:', error);
    }
  }

  async _processBufferedIceCandidates() {
    if (!this.bufferedIceCandidates || this.bufferedIceCandidates.length === 0) {
      return;
    }
    
    console.log(`Processing ${this.bufferedIceCandidates.length} buffered ICE candidates for ${this.remotePeerId}`);
    for (const candidate of this.bufferedIceCandidates) {
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (error) {
        console.error('Error adding buffered ICE candidate:', error);
      }
    }
    this.bufferedIceCandidates = [];
  }

  _sendSignal(signalData) {
    signalingClient.sendSignal(this.remotePeerId, signalData);
  }

  send(message) {
    if (this.connectionState === CONFIG.CONNECTION_STATE.DIRECT) {
      if (this.dataChannel && this.dataChannel.readyState === 'open') {
        const data = typeof message === 'string' ? message : JSON.stringify(message);
        try {
          this.dataChannel.send(data);
          return true;
        } catch (error) {
          console.error('Error sending via WebRTC:', error);
          this.messageQueue.push(message);
          return false;
        }
      }
    } else if (this.connectionState === CONFIG.CONNECTION_STATE.RELAY) {
      if (this.relayConnection && this.relayConnection.isConnected) {
        return this.relayConnection.send(message);
      }
    }
    
    this.messageQueue.push(message);
    return false;
  }

  _flushMessageQueue() {
    while (this.messageQueue.length > 0 && 
           (this.connectionState === CONFIG.CONNECTION_STATE.DIRECT || 
            this.connectionState === CONFIG.CONNECTION_STATE.RELAY)) {
      const message = this.messageQueue.shift();
      this.send(message);
    }
  }

  _handleMessage(message) {
    if (message.type === MESSAGE_TYPES.BLOCK_REQUEST) {
      if (!reputationManager.shouldServePeer(this.remotePeerId)) {
        console.log(`Rejecting block request from ${this.remotePeerId} (low reputation)`);
        return;
      }
      this.emit('block-request', message);
    } else if (message.type === MESSAGE_TYPES.BLOCK_RESPONSE) {
      this.emit('block-response', message);
    } else if (message.type === MESSAGE_TYPES.HAVE_BLOCK) {
      this.emit('have-block', message);
    } else if (message.type === MESSAGE_TYPES.RESOURCE_INFO) {
      this.emit('resource-info', message);
    } else if (message.type === MESSAGE_TYPES.RESOURCE_INFO_REQUEST) {
      this.emit('resource-info-request', message);
    } else if (message.type === MESSAGE_TYPES.BITFIELD) {
      this.emit('bitfield', message);
    } else if (message.type === MESSAGE_TYPES.BITFIELD_REQUEST) {
      this.emit('bitfield-request', message);
    } else if (message.type === MESSAGE_TYPES.REPUTATION_REQUEST) {
      this.emit('reputation-request', message);
    } else if (message.type === MESSAGE_TYPES.REPUTATION_RESPONSE) {
      this.emit('reputation-response', message);
    } else if (message.type === MESSAGE_TYPES.PING) {
      this.send({ type: MESSAGE_TYPES.PONG, timestamp: message.timestamp });
    }
  }

  getConnectionState() {
    return {
      state: this.connectionState,
      mode: this.connectionMode,
      isConnected: this.connectionState === CONFIG.CONNECTION_STATE.DIRECT || 
                   this.connectionState === CONFIG.CONNECTION_STATE.RELAY
    };
  }

  sendBlockRequest(resourceUrl, blockIndex, offset, length) {
    return this.send({
      type: MESSAGE_TYPES.BLOCK_REQUEST,
      resourceUrl,
      blockIndex,
      offset,
      length,
      requestId: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
    });
  }

  sendBlockResponse(requestId, resourceUrl, blockIndex, data) {
    const dataArray = Array.from(new Uint8Array(data));
    reputationManager.recordUpload(dataArray.length);
    reputationManager.updatePeerReputation(this.remotePeerId, 'successful_upload');
    
    return this.send({
      type: MESSAGE_TYPES.BLOCK_RESPONSE,
      requestId,
      resourceUrl,
      blockIndex,
      data: dataArray,
      blockHash: this._hashBlock(dataArray)
    });
  }

  _hashBlock(data) {
    let hash = 0;
    for (let i = 0; i < data.length; i++) {
      hash = ((hash << 5) - hash) + data[i];
      hash = hash & hash;
    }
    return hash.toString(16);
  }

  sendHaveBlock(resourceUrl, blockIndex) {
    return this.send({
      type: MESSAGE_TYPES.HAVE_BLOCK,
      resourceUrl,
      blockIndex
    });
  }

  sendResourceInfo(resourceUrl, totalSize, blockCount, hash, mimeType) {
    return this.send({
      type: MESSAGE_TYPES.RESOURCE_INFO,
      resourceUrl,
      totalSize,
      blockCount,
      hash,
      mimeType
    });
  }

  sendResourceInfoRequest(resourceUrl) {
    return this.send({
      type: MESSAGE_TYPES.RESOURCE_INFO_REQUEST,
      resourceUrl
    });
  }

  sendBitfield(resourceUrl, bitfield, blockCount) {
    return this.send({
      type: MESSAGE_TYPES.BITFIELD,
      resourceUrl,
      bitfield,
      blockCount
    });
  }

  sendBitfieldRequest(resourceUrl) {
    return this.send({
      type: MESSAGE_TYPES.BITFIELD_REQUEST,
      resourceUrl
    });
  }

  sendReputationRequest() {
    return this.send({
      type: MESSAGE_TYPES.REPUTATION_REQUEST,
      timestamp: Date.now()
    });
  }

  sendReputationResponse(requestTimestamp, stats) {
    return this.send({
      type: MESSAGE_TYPES.REPUTATION_RESPONSE,
      requestTimestamp,
      stats
    });
  }

  close() {
    if (this.connectionTimeout) {
      clearTimeout(this.connectionTimeout);
      this.connectionTimeout = null;
    }

    if (this.relayConnection) {
      this.relayConnection.disconnect();
      this.relayConnection = null;
    }

    if (this.dataChannel) {
      try {
        this.dataChannel.close();
      } catch (e) {}
      this.dataChannel = null;
    }
    if (this.pc) {
      try {
        this.pc.close();
      } catch (e) {}
      this.pc = null;
    }
    this.connectionState = CONFIG.CONNECTION_STATE.DISCONNECTED;
    this.emit('closed');
  }

  get isConnected() {
    return this.connectionState === CONFIG.CONNECTION_STATE.DIRECT || 
           this.connectionState === CONFIG.CONNECTION_STATE.RELAY;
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
