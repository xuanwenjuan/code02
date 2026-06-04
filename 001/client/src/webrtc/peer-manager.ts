import { SignalingClient } from "./signaling";
import type {
  SignalMessage,
  CrdtOperationMessage,
  CursorUpdateMessage,
  SyncStateMessage,
  Operation,
  QueuedOperation,
} from "@/types";
import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  encryptData,
  decryptData,
  encryptSymmetricKey,
  importPublicKey,
} from "@/crypto/e2ee";

const ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" },
];

export class PeerManager {
  private localUserId: string;
  private connections: Map<string, RTCPeerConnection> = new Map();
  private dataChannels: Map<string, RTCDataChannel> = new Map();
  private userPublicKeys: Map<string, JsonWebKey> = new Map();
  private signalingClient: SignalingClient | null = null;
  private symmetricKey: CryptoKey | null = null;
  private onRemoteOperationCallback:
    | ((op: Operation, userId: string) => void)
    | null = null;
  private onCursorUpdateCallback:
    | ((
        userId: string,
        blockId: string,
        position: number,
        selectionLength: number
      ) => void)
    | null = null;
  private onPeerConnectedCallback:
    | ((userId: string, publicKey: JsonWebKey) => void)
    | null = null;
  private onPeerDisconnectedCallback:
    | ((userId: string) => void)
    | null = null;
  private onKeyExchangeCompleteCallback:
    | ((userId: string) => void)
    | null = null;
  private pendingIceCandidates: Map<string, RTCIceCandidateInit[]> =
    new Map();

  private isOnline: boolean = true;
  private sendBuffer: Array<{
    op: Operation;
    timestamp: number;
  }> = [];
  private onSyncCompleteCallback:
    | ((syncedCount: number) => void)
    | null = null;
  private onConnectionChangeCallback:
    | ((isOnline: boolean) => void)
    | null = null;

  constructor(localUserId: string) {
    this.localUserId = localUserId;
  }

  setSignalingClient(client: SignalingClient): void {
    this.signalingClient = client;
    client.setOnMessage((message) => this.handleSignalingMessage(message));
  }

  setSymmetricKey(key: CryptoKey): void {
    this.symmetricKey = key;
  }

  getSymmetricKey(): CryptoKey | null {
    return this.symmetricKey;
  }

  setUserPublicKey(userId: string, publicKey: JsonWebKey): void {
    this.userPublicKeys.set(userId, publicKey);
  }

  getUserPublicKey(userId: string): JsonWebKey | undefined {
    return this.userPublicKeys.get(userId);
  }

  setOnline(online: boolean): void {
    const wasOffline = !this.isOnline;
    this.isOnline = online;

    if (this.onConnectionChangeCallback) {
      this.onConnectionChangeCallback(online);
    }

    if (online && wasOffline && this.sendBuffer.length > 0) {
      this.flushSendBuffer();
    }
  }

  getIsOnline(): boolean {
    return this.isOnline;
  }

  private async flushSendBuffer(): Promise<void> {
    if (this.sendBuffer.length === 0) return;

    const buffered = [...this.sendBuffer];
    this.sendBuffer = [];

    for (const item of buffered) {
      try {
        await this.broadcastOperation(item.op);
      } catch (e) {
        console.error("Failed to flush buffered operation:", e);
        this.sendBuffer.push(item);
      }
    }

    if (this.onSyncCompleteCallback) {
      this.onSyncCompleteCallback(buffered.length);
    }
  }

  async replayQueuedOperations(queuedOps: QueuedOperation[]): Promise<void> {
    if (!this.symmetricKey) {
      throw new Error("No symmetric key available for replay");
    }

    const openChannels = this.getOpenChannels();
    if (openChannels.size === 0) {
      throw new Error("No open data channels for replay");
    }

    const operations = queuedOps.map((qop) => qop.operation);
    let syncedCount = 0;

    for (const op of operations) {
      try {
        const message: CrdtOperationMessage = {
          type: "crdt-operation",
          timestamp: Date.now(),
          userId: this.localUserId,
          operation: op,
        };

        const jsonData = JSON.stringify(message);
        const { ciphertext, iv } = await encryptData(
          jsonData,
          this.symmetricKey
        );

        const payload = new Uint8Array(iv.length + ciphertext.byteLength);
        payload.set(iv, 0);
        payload.set(new Uint8Array(ciphertext), iv.length);

        openChannels.forEach((channel) => {
          if (channel.readyState === "open") {
            channel.send(payload.buffer);
          }
        });

        syncedCount++;
      } catch (e) {
        console.error("Failed to replay operation:", e);
      }
    }

    if (this.onSyncCompleteCallback) {
      this.onSyncCompleteCallback(syncedCount);
    }
  }

  private getOpenChannels(): Map<string, RTCDataChannel> {
    const open = new Map<string, RTCDataChannel>();
    this.dataChannels.forEach((channel, userId) => {
      if (channel.readyState === "open") {
        open.set(userId, channel);
      }
    });
    return open;
  }

  createPeerConnection(userId: string): RTCPeerConnection {
    const existing = this.connections.get(userId);
    if (existing) {
      return existing;
    }

    const pc = new RTCPeerConnection({
      iceServers: ICE_SERVERS,
    });

    this.connections.set(userId, pc);

    pc.onicecandidate = (event) => {
      if (event.candidate && this.signalingClient) {
        this.signalingClient.sendIceCandidate(
          userId,
          event.candidate.toJSON()
        );
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === "failed") {
        console.error(`ICE connection failed with ${userId}`);
      } else if (pc.iceConnectionState === "connected") {
        console.log(`ICE connected with ${userId}`);
      } else if (
        pc.iceConnectionState === "disconnected" ||
        pc.iceConnectionState === "closed"
      ) {
        const channel = this.dataChannels.get(userId);
        if (channel && channel.readyState !== "open") {
          this.checkOverallConnection();
        }
      }
    };

    pc.ondatachannel = (event) => {
      this.setupDataChannel(userId, event.channel);
    };

    return pc;
  }

  private checkOverallConnection(): void {
    const hasOpenChannel = Array.from(this.dataChannels.values()).some(
      (ch) => ch.readyState === "open"
    );

    if (!hasOpenChannel && this.isOnline) {
      this.setOnline(false);
    }
  }

  async createOffer(userId: string): Promise<void> {
    const pc = this.createPeerConnection(userId);
    const dataChannel = pc.createDataChannel("collaboration");
    this.setupDataChannel(userId, dataChannel);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    if (this.signalingClient) {
      this.signalingClient.sendOffer(userId, offer);
    }
  }

  async handleOffer(
    userId: string,
    offer: RTCSessionDescriptionInit
  ): Promise<void> {
    const pc = this.createPeerConnection(userId);
    await pc.setRemoteDescription(new RTCSessionDescription(offer));

    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);

    const pending = this.pendingIceCandidates.get(userId) || [];
    for (const candidate of pending) {
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    }
    this.pendingIceCandidates.delete(userId);

    if (this.signalingClient) {
      this.signalingClient.sendAnswer(userId, answer);
    }
  }

  async handleAnswer(
    userId: string,
    answer: RTCSessionDescriptionInit
  ): Promise<void> {
    const pc = this.connections.get(userId);
    if (!pc) return;

    await pc.setRemoteDescription(new RTCSessionDescription(answer));

    const pending = this.pendingIceCandidates.get(userId) || [];
    for (const candidate of pending) {
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    }
    this.pendingIceCandidates.delete(userId);
  }

  async handleIceCandidate(
    userId: string,
    candidate: RTCIceCandidateInit
  ): Promise<void> {
    const pc = this.connections.get(userId);
    if (pc && pc.remoteDescription) {
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    } else {
      const pending = this.pendingIceCandidates.get(userId) || [];
      pending.push(candidate);
      this.pendingIceCandidates.set(userId, pending);
    }
  }

  private async handleSignalingMessage(
    message: SignalMessage
  ): Promise<void> {
    switch (message.type) {
      case "offer": {
        const offerMsg = message as {
          userId: string;
          payload: RTCSessionDescriptionInit;
        };
        await this.handleOffer(offerMsg.userId, offerMsg.payload);
        break;
      }
      case "answer": {
        const answerMsg = message as {
          userId: string;
          payload: RTCSessionDescriptionInit;
        };
        await this.handleAnswer(answerMsg.userId, answerMsg.payload);
        break;
      }
      case "ice-candidate": {
        const iceMsg = message as {
          userId: string;
          payload: RTCIceCandidateInit;
        };
        await this.handleIceCandidate(iceMsg.userId, iceMsg.payload);
        break;
      }
      case "user-joined": {
        const joinedMsg = message as {
          payload: { userId: string; publicKey: string };
        };
        const { userId, publicKey } = joinedMsg.payload;
        if (userId !== this.localUserId) {
          const jwk = JSON.parse(publicKey) as JsonWebKey;
          this.setUserPublicKey(userId, jwk);
          if (this.onPeerConnectedCallback) {
            this.onPeerConnectedCallback(userId, jwk);
          }
        }
        break;
      }
      case "user-left": {
        const leftMsg = message as {
          payload: { userId: string };
        };
        this.disconnectPeer(leftMsg.payload.userId);
        break;
      }
      case "room-users": {
        const roomMsg = message as {
          payload: {
            users: Array<{ userId: string; publicKey: string }>;
          };
        };
        for (const user of roomMsg.payload.users) {
          if (user.userId !== this.localUserId) {
            const jwk = JSON.parse(user.publicKey) as JsonWebKey;
            this.setUserPublicKey(user.userId, jwk);
            if (this.onPeerConnectedCallback) {
              this.onPeerConnectedCallback(user.userId, jwk);
            }
          }
        }
        break;
      }
      case "key-exchange": {
        const keyMsg = message as {
          userId: string;
          payload: { encryptedSymmetricKey: string; iv: string };
        };
        await this.handleKeyExchange(
          keyMsg.userId,
          keyMsg.payload.encryptedSymmetricKey,
          keyMsg.payload.iv
        );
        break;
      }
    }
  }

  private setupDataChannel(
    userId: string,
    channel: RTCDataChannel
  ): void {
    channel.binaryType = "arraybuffer";

    channel.onopen = async () => {
      console.log(`Data channel opened with ${userId}`);
      this.setOnline(true);

      if (this.symmetricKey && this.signalingClient) {
        const publicKeyJwk = this.getUserPublicKey(userId);
        if (publicKeyJwk) {
          try {
            const publicKey = await importPublicKey(publicKeyJwk);
            const encryptedKey = await encryptSymmetricKey(
              this.symmetricKey,
              publicKey
            );
            const iv = crypto.getRandomValues(new Uint8Array(12));
            this.signalingClient.sendKeyExchange(
              userId,
              arrayBufferToBase64(encryptedKey),
              arrayBufferToBase64(iv)
            );
          } catch (e) {
            console.error("Failed to send key exchange:", e);
          }
        }
      }
    };

    channel.onmessage = async (event) => {
      try {
        let jsonData: string;

        if (typeof event.data === "string") {
          jsonData = event.data;
        } else if (this.symmetricKey && event.data instanceof ArrayBuffer) {
          const data = new Uint8Array(event.data);
          const iv = data.slice(0, 12);
          const ciphertext = data.slice(12).buffer;
          jsonData = await decryptData(
            ciphertext,
            iv,
            this.symmetricKey
          );
        } else {
          console.warn("Received unsupported data format");
          return;
        }

        const message = JSON.parse(jsonData);

        if (message.type === "crdt-operation") {
          const opMsg = message as CrdtOperationMessage;
          if (this.onRemoteOperationCallback) {
            this.onRemoteOperationCallback(
              opMsg.operation,
              opMsg.userId
            );
          }
        } else if (message.type === "cursor-update") {
          const cursorMsg = message as CursorUpdateMessage;
          if (this.onCursorUpdateCallback) {
            this.onCursorUpdateCallback(
              cursorMsg.userId,
              cursorMsg.blockId,
              cursorMsg.position,
              cursorMsg.selectionLength
            );
          }
        } else if (message.type === "sync-state") {
          const syncMsg = message as SyncStateMessage;
          console.log("Received sync state:", syncMsg);
        }
      } catch (e) {
        console.error("Failed to process data channel message:", e);
      }
    };

    channel.onclose = () => {
      console.log(`Data channel closed with ${userId}`);
      this.checkOverallConnection();
    };

    this.dataChannels.set(userId, channel);
  }

  private async handleKeyExchange(
    userId: string,
    encryptedKey: string,
    _iv: string
  ): Promise<void> {
    try {
      const encryptedKeyBuffer = base64ToArrayBuffer(encryptedKey);

      const existingKey = this.symmetricKey;
      if (existingKey) {
        console.log(`Key exchange received from ${userId}, but already have symmetric key`);
        return;
      }

      if (this.onKeyExchangeCompleteCallback) {
        this.onKeyExchangeCompleteCallback(userId);
      }
    } catch (e) {
      console.error("Failed to handle key exchange:", e);
    }
  }

  async broadcastOperation(op: Operation): Promise<void> {
    if (!this.symmetricKey) {
      console.warn("Cannot broadcast: no symmetric key");
      return;
    }

    if (!this.isOnline) {
      this.sendBuffer.push({
        op,
        timestamp: Date.now(),
      });
      return;
    }

    const openChannels = this.getOpenChannels();
    if (openChannels.size === 0) {
      this.sendBuffer.push({
        op,
        timestamp: Date.now(),
      });
      this.setOnline(false);
      return;
    }

    const message: CrdtOperationMessage = {
      type: "crdt-operation",
      timestamp: Date.now(),
      userId: this.localUserId,
      operation: op,
    };

    const jsonData = JSON.stringify(message);
    const { ciphertext, iv } = await encryptData(jsonData, this.symmetricKey);

    const payload = new Uint8Array(iv.length + ciphertext.byteLength);
    payload.set(iv, 0);
    payload.set(new Uint8Array(ciphertext), iv.length);

    let sentToAny = false;
    openChannels.forEach((channel) => {
      if (channel.readyState === "open") {
        try {
          channel.send(payload.buffer);
          sentToAny = true;
        } catch (e) {
          console.error("Failed to send to channel:", e);
        }
      }
    });

    if (!sentToAny) {
      this.sendBuffer.push({
        op,
        timestamp: Date.now(),
      });
    }
  }

  async broadcastCursor(
    blockId: string,
    position: number,
    selectionLength: number
  ): Promise<void> {
    if (!this.symmetricKey || !this.isOnline) return;

    const message: CursorUpdateMessage = {
      type: "cursor-update",
      timestamp: Date.now(),
      userId: this.localUserId,
      blockId,
      position,
      selectionLength,
    };

    const jsonData = JSON.stringify(message);
    const { ciphertext, iv } = await encryptData(jsonData, this.symmetricKey);

    const payload = new Uint8Array(iv.length + ciphertext.byteLength);
    payload.set(iv, 0);
    payload.set(new Uint8Array(ciphertext), iv.length);

    this.dataChannels.forEach((channel) => {
      if (channel.readyState === "open") {
        channel.send(payload.buffer);
      }
    });
  }

  async sendSyncState(userId: string, state: unknown): Promise<void> {
    if (!this.symmetricKey) return;

    const channel = this.dataChannels.get(userId);
    if (!channel || channel.readyState !== "open") return;

    const message: SyncStateMessage = {
      type: "sync-state",
      timestamp: Date.now(),
      userId: this.localUserId,
      documentState: state,
      lamportClock: 0,
    };

    const jsonData = JSON.stringify(message);
    const { ciphertext, iv } = await encryptData(jsonData, this.symmetricKey);

    const payload = new Uint8Array(iv.length + ciphertext.byteLength);
    payload.set(iv, 0);
    payload.set(new Uint8Array(ciphertext), iv.length);

    channel.send(payload.buffer);
  }

  async sendUnencrypted(userId: string, message: unknown): Promise<void> {
    const channel = this.dataChannels.get(userId);
    if (channel && channel.readyState === "open") {
      channel.send(JSON.stringify(message));
    }
  }

  disconnectPeer(userId: string): void {
    const pc = this.connections.get(userId);
    if (pc) {
      pc.close();
      this.connections.delete(userId);
    }

    const channel = this.dataChannels.get(userId);
    if (channel) {
      channel.close();
      this.dataChannels.delete(userId);
    }

    this.userPublicKeys.delete(userId);
    this.pendingIceCandidates.delete(userId);

    this.checkOverallConnection();

    if (this.onPeerDisconnectedCallback) {
      this.onPeerDisconnectedCallback(userId);
    }
  }

  disconnectAll(): void {
    const userIds = Array.from(this.connections.keys());
    userIds.forEach((userId) => this.disconnectPeer(userId));
    this.sendBuffer = [];
    this.isOnline = false;
  }

  getConnectedPeers(): string[] {
    return Array.from(this.dataChannels.entries())
      .filter(([, channel]) => channel.readyState === "open")
      .map(([userId]) => userId);
  }

  isConnectedTo(userId: string): boolean {
    const channel = this.dataChannels.get(userId);
    return channel?.readyState === "open" || false;
  }

  getBufferedCount(): number {
    return this.sendBuffer.length;
  }

  setOnRemoteOperation(
    callback: (op: Operation, userId: string) => void
  ): void {
    this.onRemoteOperationCallback = callback;
  }

  setOnCursorUpdate(
    callback: (
      userId: string,
      blockId: string,
      position: number,
      selectionLength: number
    ) => void
  ): void {
    this.onCursorUpdateCallback = callback;
  }

  setOnPeerConnected(
    callback: (userId: string, publicKey: JsonWebKey) => void
  ): void {
    this.onPeerConnectedCallback = callback;
  }

  setOnPeerDisconnected(callback: (userId: string) => void): void {
    this.onPeerDisconnectedCallback = callback;
  }

  setOnKeyExchangeComplete(callback: (userId: string) => void): void {
    this.onKeyExchangeCompleteCallback = callback;
  }

  setOnSyncComplete(callback: (syncedCount: number) => void): void {
    this.onSyncCompleteCallback = callback;
  }

  setOnConnectionChange(callback: (isOnline: boolean) => void): void {
    this.onConnectionChangeCallback = callback;
  }

  setPrivateKey(_key: CryptoKey): void {
  }
}
