import { useState, useEffect, useCallback, useRef } from 'react';
import { CursorPosition, ConnectedUser, WebSocketMessage, UserRole } from '../types';

export const useWebSocket = () => {
  const [isConnected, setIsConnected] = useState(false);
  const [userId, setUserId] = useState<string>('');
  const [userName, setUserName] = useState<string>('');
  const [currentBranch, setCurrentBranch] = useState<string>('main');
  const [role, setRole] = useState<UserRole>('user');
  const [users, setUsers] = useState<ConnectedUser[]>([]);
  const [remoteCursors, setRemoteCursors] = useState<Map<string, CursorPosition>>(new Map());
  const wsRef = useRef<WebSocket | null>(null);

  const connect = useCallback(() => {
    const ws = new WebSocket('ws://localhost:3001/ws');
    wsRef.current = ws;

    ws.onopen = () => {
      setIsConnected(true);
    };

    ws.onmessage = (event) => {
      try {
        const message: WebSocketMessage = JSON.parse(event.data);

        switch (message.type) {
          case 'join':
            setUserId(message.payload.userId);
            setUserName(message.payload.userName);
            if (message.payload.currentBranch) {
              setCurrentBranch(message.payload.currentBranch);
            }
            if (message.payload.role) {
              setRole(message.payload.role);
            }
            break;
          case 'cursor':
            setRemoteCursors(prev => {
              const next = new Map(prev);
              next.set(message.payload.userId, message.payload);
              return next;
            });
            break;
          case 'users':
            setUsers(message.payload);
            break;
          default:
            break;
        }
      } catch (error) {
        console.error('WebSocket message error:', error);
      }
    };

    ws.onclose = () => {
      setIsConnected(false);
      setTimeout(connect, 3000);
    };

    ws.onerror = () => {
      setIsConnected(false);
    };
  }, []);

  useEffect(() => {
    connect();
    return () => {
      wsRef.current?.close();
    };
  }, [connect]);

  const sendCursorPosition = useCallback((cursor: Omit<CursorPosition, 'userId' | 'userName' | 'timestamp'>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: 'cursor',
        payload: {
          ...cursor,
          userId,
          userName,
          timestamp: Date.now()
        }
      } as WebSocketMessage));
    }
  }, [userId, userName]);

  const renameUser = useCallback((newName: string) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: 'rename',
        payload: { userName: newName }
      } as WebSocketMessage));
      setUserName(newName);
    }
  }, []);

  const switchBranch = useCallback((branchName: string) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: 'branch',
        payload: { branchName }
      } as WebSocketMessage));
      setCurrentBranch(branchName);
    }
  }, []);

  const changeRole = useCallback((newRole: UserRole) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: 'role',
        payload: { role: newRole }
      } as WebSocketMessage));
      setRole(newRole);
    }
  }, []);

  return {
    isConnected,
    userId,
    userName,
    currentBranch,
    role,
    users,
    remoteCursors,
    sendCursorPosition,
    renameUser,
    switchBranch,
    changeRole
  };
};
