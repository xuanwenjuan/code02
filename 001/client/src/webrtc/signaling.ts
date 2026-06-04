import type {
  SignalMessage,
  JoinMessage,
  OfferMessage,
  AnswerMessage,
  IceCandidateMessage,
  KeyExchangeMessage,
} from "@/types";

export class SignalingClient {
  private ws: WebSocket | null = null;
  private userId: string;
  private roomId: string = "";
  private onMessageCallback:
    | ((message: SignalMessage) => void)
    | null = null;
  private onOpenCallback: (() => void) | null = null;
  private onCloseCallback: (() => void) | null = null;
  private onErrorCallback: ((error: Event) => void) | null = null;

  constructor(userId: string) {
    this.userId = userId;
  }

  async connect(serverUrl: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(serverUrl);

      this.ws.onopen = () => {
        if (this.onOpenCallback) {
          this.onOpenCallback();
        }
        resolve();
      };

      this.ws.onclose = () => {
        if (this.onCloseCallback) {
          this.onCloseCallback();
        }
      };

      this.ws.onerror = (error) => {
        if (this.onErrorCallback) {
          this.onErrorCallback(error);
        }
        reject(error);
      };

      this.ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data) as SignalMessage;
          if (this.onMessageCallback) {
            this.onMessageCallback(message);
          }
        } catch (e) {
          console.error("Failed to parse signaling message:", e);
        }
      };
    });
  }

  send(message: SignalMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    }
  }

  join(roomId: string, publicKeyString: string): void {
    this.roomId = roomId;
    const message: JoinMessage = {
      type: "join",
      roomId,
      userId: this.userId,
      payload: {
        publicKey: publicKeyString,
      },
    };
    this.send(message);
  }

  sendOffer(
    targetUserId: string,
    offer: RTCSessionDescriptionInit
  ): void {
    const message: OfferMessage = {
      type: "offer",
      roomId: this.roomId,
      userId: this.userId,
      targetUserId,
      payload: offer,
    };
    this.send(message);
  }

  sendAnswer(
    targetUserId: string,
    answer: RTCSessionDescriptionInit
  ): void {
    const message: AnswerMessage = {
      type: "answer",
      roomId: this.roomId,
      userId: this.userId,
      targetUserId,
      payload: answer,
    };
    this.send(message);
  }

  sendIceCandidate(
    targetUserId: string,
    candidate: RTCIceCandidateInit
  ): void {
    const message: IceCandidateMessage = {
      type: "ice-candidate",
      roomId: this.roomId,
      userId: this.userId,
      targetUserId,
      payload: candidate,
    };
    this.send(message);
  }

  sendKeyExchange(
    targetUserId: string,
    encryptedKey: string,
    iv: string
  ): void {
    const message: KeyExchangeMessage = {
      type: "key-exchange",
      roomId: this.roomId,
      userId: this.userId,
      targetUserId,
      payload: {
        encryptedSymmetricKey: encryptedKey,
        iv,
      },
    };
    this.send(message);
  }

  leave(): void {
    this.send({
      type: "leave",
      roomId: this.roomId,
      userId: this.userId,
    });
  }

  disconnect(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  setOnMessage(callback: (message: SignalMessage) => void): void {
    this.onMessageCallback = callback;
  }

  setOnOpen(callback: () => void): void {
    this.onOpenCallback = callback;
  }

  setOnClose(callback: () => void): void {
    this.onCloseCallback = callback;
  }

  setOnError(callback: (error: Event) => void): void {
    this.onErrorCallback = callback;
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  getRoomId(): string {
    return this.roomId;
  }
}
