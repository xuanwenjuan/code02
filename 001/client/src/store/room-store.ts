import { create } from "zustand";
import { SignalingClient } from "@/webrtc/signaling";
import { PeerManager } from "@/webrtc/peer-manager";
import {
  generateKeyPair,
  generateSymmetricKey,
  exportPublicKey,
  importPublicKey,
  exportPrivateKey,
  importPrivateKey,
  decryptSymmetricKey,
  base64ToArrayBuffer,
} from "@/crypto/e2ee";
import type { User } from "@/types";

const USER_STORAGE_KEY = "e2ee-collab-user";
const RECENT_ROOMS_KEY = "e2ee-collab-recent-rooms";
const SIGNALING_SERVER_URL = "ws://localhost:3000/ws";
const RECONNECT_BASE_DELAY = 1000;
const MAX_RECONNECT_DELAY = 30000;
const MAX_RECONNECT_ATTEMPTS = 10;

interface RoomState {
  userId: string;
  roomId: string | null;
  publicKey: CryptoKey | null;
  privateKey: CryptoKey | null;
  symmetricKey: CryptoKey | null;
  onlineUsers: User[];
  signalingClient: SignalingClient | null;
  peerManager: PeerManager | null;
  recentRooms: string[];
  isConnected: boolean;
  isJoining: boolean;
  connectionError: string | null;
  isReconnecting: boolean;
  reconnectAttempts: number;

  initUser: () => Promise<void>;
  createRoom: () => Promise<string>;
  joinRoom: (roomId: string) => Promise<void>;
  leaveRoom: () => void;
  setOnlineUsers: (users: User[]) => void;
  addOnlineUser: (user: User) => void;
  removeOnlineUser: (userId: string) => void;
  connectPeers: (userIds: string[]) => Promise<void>;
  handleKeyExchange: (
    fromUserId: string,
    encryptedKey: string
  ) => Promise<void>;
  setSymmetricKey: (key: CryptoKey) => void;
  attemptReconnect: () => Promise<void>;
  cancelReconnect: () => void;
}

const generateUserId = (): string => {
  return `user-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
};

const generateRoomId = (): string => {
  return `room-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
};

const USER_NAMES = [
  "Alice",
  "Bob",
  "Charlie",
  "Diana",
  "Eve",
  "Frank",
  "Grace",
  "Henry",
];
let nameIndex = 0;

const getNextUserName = (): string => {
  const name = USER_NAMES[nameIndex % USER_NAMES.length];
  nameIndex++;
  return name;
};

const USER_COLORS = [
  "#0D9488",
  "#7C3AED",
  "#DB2777",
  "#DC2626",
  "#F97316",
  "#65A30D",
  "#0891B2",
  "#4F46E5",
];

let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

export const useRoomStore = create<RoomState>((set, get) => ({
  userId: "",
  roomId: null,
  publicKey: null,
  privateKey: null,
  symmetricKey: null,
  onlineUsers: [],
  signalingClient: null,
  peerManager: null,
  recentRooms: [],
  isConnected: false,
  isJoining: false,
  connectionError: null,
  isReconnecting: false,
  reconnectAttempts: 0,

  initUser: async () => {
    try {
      let savedUserId = localStorage.getItem(`${USER_STORAGE_KEY}-id`);
      let savedPublicKeyJwk = localStorage.getItem(
        `${USER_STORAGE_KEY}-publicKey`
      );
      let savedPrivateKeyJwk = localStorage.getItem(
        `${USER_STORAGE_KEY}-privateKey`
      );

      let userId = savedUserId;
      let publicKey: CryptoKey | null = null;
      let privateKey: CryptoKey | null = null;

      if (savedPublicKeyJwk && savedPrivateKeyJwk) {
        try {
          publicKey = await importPublicKey(
            JSON.parse(savedPublicKeyJwk) as JsonWebKey
          );
          privateKey = await importPrivateKey(
            JSON.parse(savedPrivateKeyJwk) as JsonWebKey
          );
        } catch {
          publicKey = null;
          privateKey = null;
        }
      }

      if (!userId || !publicKey || !privateKey) {
        userId = generateUserId();
        const keyPair = await generateKeyPair();
        publicKey = keyPair.publicKey;
        privateKey = keyPair.privateKey;

        localStorage.setItem(`${USER_STORAGE_KEY}-id`, userId);
        localStorage.setItem(
          `${USER_STORAGE_KEY}-publicKey`,
          JSON.stringify(await exportPublicKey(publicKey))
        );
        localStorage.setItem(
          `${USER_STORAGE_KEY}-privateKey`,
          JSON.stringify(await exportPrivateKey(privateKey))
        );
      }

      const savedRecentRooms = localStorage.getItem(RECENT_ROOMS_KEY);
      const recentRooms = savedRecentRooms
        ? JSON.parse(savedRecentRooms)
        : [];

      set({ userId, publicKey, privateKey, recentRooms });
    } catch (error) {
      console.error("Failed to init user:", error);
      const userId = generateUserId();
      set({ userId });
    }
  },

  createRoom: async (): Promise<string> => {
    const { userId, publicKey, privateKey } = get();
    if (!publicKey || !privateKey) {
      throw new Error("User not initialized");
    }

    const roomId = generateRoomId();
    const symmetricKey = await generateSymmetricKey();

    const signalingClient = new SignalingClient(userId);
    const peerManager = new PeerManager(userId);
    peerManager.setSignalingClient(signalingClient);
    peerManager.setSymmetricKey(symmetricKey);
    peerManager.setPrivateKey(privateKey);

    signalingClient.setOnClose(() => {
      const state = get();
      if (state.roomId && !state.isReconnecting) {
        set({ isConnected: false });
        get().attemptReconnect();
      }
    });

    signalingClient.setOnError(() => {
      const state = get();
      if (state.roomId && !state.isReconnecting) {
        set({ isConnected: false });
        get().attemptReconnect();
      }
    });

    peerManager.setOnPeerConnected(async (peerUserId, peerPublicKey) => {
      get().addOnlineUser({
        userId: peerUserId,
        displayName: getNextUserName(),
        color: USER_COLORS[Math.floor(Math.random() * USER_COLORS.length)],
        publicKey: peerPublicKey,
      });

      try {
        await peerManager.createOffer(peerUserId);
      } catch (e) {
        console.error("Failed to create offer:", e);
      }
    });

    peerManager.setOnPeerDisconnected((peerUserId) => {
      get().removeOnlineUser(peerUserId);
    });

    peerManager.setOnKeyExchangeComplete((peerUserId) => {
      console.log("Key exchange complete with:", peerUserId);
    });

    await signalingClient.connect(SIGNALING_SERVER_URL);

    const publicKeyJwk = await exportPublicKey(publicKey);
    signalingClient.join(roomId, JSON.stringify(publicKeyJwk));

    const recentRooms = [roomId, ...get().recentRooms].slice(0, 10);
    localStorage.setItem(RECENT_ROOMS_KEY, JSON.stringify(recentRooms));

    set({
      roomId,
      symmetricKey,
      signalingClient,
      peerManager,
      isConnected: true,
      recentRooms,
      isReconnecting: false,
      reconnectAttempts: 0,
    });

    return roomId;
  },

  joinRoom: async (roomId: string): Promise<void> => {
    const { userId, publicKey, privateKey } = get();
    if (!publicKey || !privateKey) {
      throw new Error("User not initialized");
    }

    set({ isJoining: true, connectionError: null });

    try {
      const signalingClient = new SignalingClient(userId);
      const peerManager = new PeerManager(userId);
      peerManager.setSignalingClient(signalingClient);
      peerManager.setPrivateKey(privateKey);

      signalingClient.setOnClose(() => {
        const state = get();
        if (state.roomId && !state.isReconnecting) {
          set({ isConnected: false });
          get().attemptReconnect();
        }
      });

      signalingClient.setOnError(() => {
        const state = get();
        if (state.roomId && !state.isReconnecting) {
          set({ isConnected: false });
          get().attemptReconnect();
        }
      });

      peerManager.setOnPeerConnected(async (peerUserId, peerPublicKey) => {
        get().addOnlineUser({
          userId: peerUserId,
          displayName: getNextUserName(),
          color: USER_COLORS[Math.floor(Math.random() * USER_COLORS.length)],
          publicKey: peerPublicKey,
        });
      });

      peerManager.setOnPeerDisconnected((peerUserId) => {
        get().removeOnlineUser(peerUserId);
      });

      peerManager.setOnKeyExchangeComplete((peerUserId) => {
        console.log("Key exchange complete with:", peerUserId);
      });

      await signalingClient.connect(SIGNALING_SERVER_URL);

      const publicKeyJwk = await exportPublicKey(publicKey);
      signalingClient.join(roomId, JSON.stringify(publicKeyJwk));

      const recentRooms = [
        roomId,
        ...get().recentRooms.filter((r) => r !== roomId),
      ].slice(0, 10);
      localStorage.setItem(RECENT_ROOMS_KEY, JSON.stringify(recentRooms));

      set({
        roomId,
        signalingClient,
        peerManager,
        isConnected: true,
        isJoining: false,
        recentRooms,
        isReconnecting: false,
        reconnectAttempts: 0,
      });
    } catch (error) {
      set({
        isJoining: false,
        connectionError:
          error instanceof Error ? error.message : "Failed to join room",
      });
      throw error;
    }
  },

  leaveRoom: () => {
    get().cancelReconnect();

    const { signalingClient, peerManager, roomId } = get();

    if (signalingClient) {
      signalingClient.leave();
      signalingClient.disconnect();
    }

    if (peerManager) {
      peerManager.disconnectAll();
    }

    set({
      roomId: null,
      symmetricKey: null,
      signalingClient: null,
      peerManager: null,
      onlineUsers: [],
      isConnected: false,
      connectionError: null,
      isReconnecting: false,
      reconnectAttempts: 0,
    });

    if (roomId) {
      const recentRooms = [
        roomId,
        ...get().recentRooms.filter((r) => r !== roomId),
      ].slice(0, 10);
      localStorage.setItem(RECENT_ROOMS_KEY, JSON.stringify(recentRooms));
      set({ recentRooms });
    }
  },

  attemptReconnect: async (): Promise<void> => {
    const { roomId, userId, publicKey, privateKey, isReconnecting, reconnectAttempts } = get();

    if (!roomId || isReconnecting || reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
        set({
          connectionError: "重连失败，请手动重新加入房间",
          isReconnecting: false,
        });
      }
      return;
    }

    const delay = Math.min(
      RECONNECT_BASE_DELAY * Math.pow(2, reconnectAttempts),
      MAX_RECONNECT_DELAY
    );

    set({ isReconnecting: true, reconnectAttempts: reconnectAttempts + 1 });

    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
    }

    await new Promise<void>((resolve) => {
      reconnectTimer = setTimeout(resolve, delay);
    });

    try {
      const newSignalingClient = new SignalingClient(userId);
      await newSignalingClient.connect(SIGNALING_SERVER_URL);

      const { peerManager } = get();

      newSignalingClient.setOnClose(() => {
        const state = get();
        if (state.roomId) {
          set({ isConnected: false });
          get().attemptReconnect();
        }
      });

      newSignalingClient.setOnError(() => {
        const state = get();
        if (state.roomId) {
          set({ isConnected: false });
          get().attemptReconnect();
        }
      });

      if (publicKey) {
        const publicKeyJwk = await exportPublicKey(publicKey);
        newSignalingClient.join(roomId, JSON.stringify(publicKeyJwk));
      }

      if (peerManager) {
        peerManager.setSignalingClient(newSignalingClient);
      }

      set({
        signalingClient: newSignalingClient,
        isConnected: true,
        isReconnecting: false,
        reconnectAttempts: 0,
        connectionError: null,
      });
    } catch (error) {
      console.error("Reconnect attempt failed:", error);
      set({ isReconnecting: false });
      get().attemptReconnect();
    }
  },

  cancelReconnect: () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    set({ isReconnecting: false, reconnectAttempts: 0 });
  },

  setOnlineUsers: (users: User[]) => {
    set({ onlineUsers: users });
  },

  addOnlineUser: (user: User) => {
    const existing = get().onlineUsers.find((u) => u.userId === user.userId);
    if (!existing) {
      set({ onlineUsers: [...get().onlineUsers, user] });
    }
  },

  removeOnlineUser: (userId: string) => {
    set({
      onlineUsers: get().onlineUsers.filter((u) => u.userId !== userId),
    });
  },

  connectPeers: async (userIds: string[]): Promise<void> => {
    const { peerManager } = get();
    if (!peerManager) return;

    for (const userId of userIds) {
      try {
        await peerManager.createOffer(userId);
      } catch (e) {
        console.error("Failed to connect to peer:", userId, e);
      }
    }
  },

  handleKeyExchange: async (
    fromUserId: string,
    encryptedKey: string
  ): Promise<void> => {
    const { privateKey, peerManager, symmetricKey } = get();
    if (!privateKey || !peerManager) return;

    if (symmetricKey) {
      return;
    }

    try {
      const encryptedKeyBuffer = base64ToArrayBuffer(encryptedKey);
      const key = await decryptSymmetricKey(encryptedKeyBuffer, privateKey);
      peerManager.setSymmetricKey(key);
      set({ symmetricKey: key });
    } catch (e) {
      console.error("Failed to handle key exchange:", e);
    }
  },

  setSymmetricKey: (key: CryptoKey) => {
    const { peerManager } = get();
    if (peerManager) {
      peerManager.setSymmetricKey(key);
    }
    set({ symmetricKey: key });
  },
}));
