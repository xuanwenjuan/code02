import { useEffect, useRef, useCallback } from "react";
import { useRoomStore } from "@/store/room-store";
import { useEditorStore } from "@/store/editor-store";
import type { Operation, QueuedOperation } from "@/types";
import { ConnectionState } from "@/types";

export function useCollaboration() {
  const {
    userId,
    peerManager,
    symmetricKey,
    roomId,
    isConnected,
    isReconnecting,
    handleKeyExchange,
    setSymmetricKey,
    attemptReconnect,
  } = useRoomStore();

  const {
    applyRemoteOperation,
    updateCollaboratorCursor,
    removeCollaborator,
    setConnectionState,
    setE2EE,
    setOfflineMode,
    setSyncState,
    offlineQueue,
    initOfflineQueue,
  } = useEditorStore();

  const peerManagerRef = useRef(peerManager);
  const symmetricKeyRef = useRef(symmetricKey);
  const roomIdRef = useRef(roomId);

  useEffect(() => {
    peerManagerRef.current = peerManager;
  }, [peerManager]);

  useEffect(() => {
    symmetricKeyRef.current = symmetricKey;
    if (symmetricKey) {
      setE2EE(true);
    }
  }, [symmetricKey, setE2EE]);

  useEffect(() => {
    roomIdRef.current = roomId;
  }, [roomId]);

  useEffect(() => {
    if (roomId && !offlineQueue) {
      initOfflineQueue(roomId);
    }
  }, [roomId, offlineQueue, initOfflineQueue]);

  const syncOfflineOperations = useCallback(async () => {
    const pm = peerManagerRef.current;
    const queue = useEditorStore.getState().offlineQueue;
    if (!pm || !queue) return;

    const pendingOps = queue.getPendingOperations();
    if (pendingOps.length === 0) return;

    setConnectionState(ConnectionState.SYNCING);
    setSyncState({
      isOnline: true,
      syncedCount: 0,
    });

    try {
      await pm.replayQueuedOperations(pendingOps);

      const succeededIds = pendingOps.map((op) => op.id);
      queue.dequeueMany(succeededIds);

      setConnectionState(ConnectionState.CONNECTED);
      setSyncState({
        isOnline: true,
        syncedCount: pendingOps.length,
        lastSyncTimestamp: Date.now(),
      });

      useEditorStore.getState().addOperationToHistory({
        type: "sync",
        userId: "system",
        timestamp: Date.now(),
        detail: `已同步 ${pendingOps.length} 个离线操作`,
      });
    } catch (e) {
      console.error("Failed to sync offline operations:", e);

      for (const op of pendingOps) {
        queue.markRetried(op.id);
      }

      setConnectionState(ConnectionState.CONNECTED);
      setSyncState({
        isOnline: true,
        syncedCount: 0,
      });
    }
  }, [setConnectionState, setSyncState]);

  const sendOperation = useCallback(
    async (op: Operation) => {
      const pm = peerManagerRef.current;
      if (!pm) {
        console.warn("Cannot send operation: no peer manager");
        return;
      }

      if (!symmetricKeyRef.current) {
        console.warn("Cannot send operation: no symmetric key");
        return;
      }

      const isOnline = pm.getIsOnline();
      if (!isOnline) {
        setConnectionState(ConnectionState.OFFLINE);
        setOfflineMode(true);
      } else {
        setConnectionState(ConnectionState.CONNECTED);
        setOfflineMode(false);
      }

      await pm.broadcastOperation(op);
    },
    [setConnectionState, setOfflineMode]
  );

  const sendCursor = useCallback(
    async (
      blockId: string,
      position: number,
      selectionLength: number
    ) => {
      const pm = peerManagerRef.current;
      if (!pm || !symmetricKeyRef.current) return;
      if (!pm.getIsOnline()) return;
      await pm.broadcastCursor(blockId, position, selectionLength);
    },
    []
  );

  useEffect(() => {
    const handleOnline = () => {
      console.log("Browser online event");
      if (roomIdRef.current && !isConnected) {
        attemptReconnect();
      }
    };

    const handleOffline = () => {
      console.log("Browser offline event");
      setOfflineMode(true);
      setConnectionState(ConnectionState.OFFLINE);
      if (peerManagerRef.current) {
        peerManagerRef.current.setOnline(false);
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [isConnected, attemptReconnect, setOfflineMode, setConnectionState]);

  useEffect(() => {
    if (!peerManager || !userId) return;

    peerManager.setOnRemoteOperation((op, remoteUserId) => {
      applyRemoteOperation(op);
    });

    peerManager.setOnCursorUpdate(
      (remoteUserId, blockId, position, selectionLength) => {
        updateCollaboratorCursor(
          remoteUserId,
          blockId,
          position,
          selectionLength
        );
      }
    );

    peerManager.setOnPeerDisconnected((remoteUserId) => {
      removeCollaborator(remoteUserId);
    });

    peerManager.setOnKeyExchangeComplete(async (remoteUserId) => {
      console.log("Key exchange complete with:", remoteUserId);
    });

    peerManager.setOnConnectionChange((online) => {
      if (online) {
        setOfflineMode(false);
        setConnectionState(ConnectionState.CONNECTED);

        syncOfflineOperations();
      } else {
        setOfflineMode(true);
        setConnectionState(ConnectionState.OFFLINE);
      }
    });

    peerManager.setOnSyncComplete((syncedCount) => {
      setSyncState({
        syncedCount,
        lastSyncTimestamp: Date.now(),
      });

      useEditorStore.getState().addOperationToHistory({
        type: "sync",
        userId: "system",
        timestamp: Date.now(),
        detail: `已完成 ${syncedCount} 个操作同步`,
      });
    });

    setConnectionState(
      peerManager.getIsOnline()
        ? ConnectionState.CONNECTING
        : ConnectionState.OFFLINE
    );

    if (offlineQueue) {
      offlineQueue.setOnReplay(async (ops: QueuedOperation[]) => {
        await peerManager.replayQueuedOperations(ops);
      });
    }

    return () => {
    };
  }, [
    peerManager,
    userId,
    applyRemoteOperation,
    updateCollaboratorCursor,
    removeCollaborator,
    setConnectionState,
    setOfflineMode,
    setSyncState,
    syncOfflineOperations,
    offlineQueue,
  ]);

  useEffect(() => {
    if (isConnected && peerManager?.getIsOnline()) {
      setOfflineMode(false);
      setConnectionState(ConnectionState.CONNECTED);
    }
  }, [isConnected, peerManager, setOfflineMode, setConnectionState]);

  return {
    sendOperation,
    sendCursor,
    syncOfflineOperations,
  };
}
