import { WebSocketServer, WebSocket } from 'ws';
import http from 'http';
import { v4 as uuidv4 } from 'uuid';
import { CursorPosition, WebSocketMessage, UserRole } from '../types';

interface ConnectedUser {
  ws: WebSocket;
  userId: string;
  userName: string;
  currentBranch: string;
  role: UserRole;
  cursor?: CursorPosition;
}

const users = new Map<string, ConnectedUser>();

export const setupWebSocket = (server: http.Server) => {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws: WebSocket) => {
    const userId = uuidv4();
    const userName = `User${Math.floor(Math.random() * 1000)}`;

    users.set(userId, { ws, userId, userName, currentBranch: 'main', role: 'user' });

    ws.send(JSON.stringify({
      type: 'join',
      payload: { userId, userName, currentBranch: 'main', role: 'user' }
    } as WebSocketMessage));

    broadcastUsersList();

    ws.on('message', (data: string) => {
      try {
        const message: WebSocketMessage = JSON.parse(data.toString());

        switch (message.type) {
          case 'cursor':
            handleCursorUpdate(userId, message.payload);
            break;
          case 'rename':
            handleRename(userId, message.payload.userName);
            break;
          case 'branch':
            handleBranchSwitch(userId, message.payload.branchName);
            break;
          case 'role':
            handleRoleChange(userId, message.payload.role);
            break;
          default:
            break;
        }
      } catch (error) {
        console.error('WebSocket message error:', error);
      }
    });

    ws.on('close', () => {
      users.delete(userId);
      broadcastUsersList();
    });

    ws.on('error', (error) => {
      console.error('WebSocket error:', error);
      users.delete(userId);
      broadcastUsersList();
    });
  });

  console.log('WebSocket server started on /ws');
};

const handleCursorUpdate = (userId: string, cursor: CursorPosition) => {
  const user = users.get(userId);
  if (user) {
    user.cursor = { ...cursor, userId: user.userId, userName: user.userName, timestamp: Date.now() };
    broadcastCursor(user.cursor);
  }
};

const handleRename = (userId: string, newName: string) => {
  const user = users.get(userId);
  if (user && newName && newName.trim()) {
    user.userName = newName.trim();
    broadcastUsersList();
  }
};

const handleBranchSwitch = (userId: string, branchName: string) => {
  const user = users.get(userId);
  if (user && branchName) {
    user.currentBranch = branchName;
    broadcastUsersList();
  }
};

const handleRoleChange = (userId: string, role: UserRole) => {
  const user = users.get(userId);
  if (user && (role === 'admin' || role === 'user')) {
    user.role = role;
    broadcastUsersList();
  }
};

const broadcastCursor = (cursor: CursorPosition) => {
  const message: WebSocketMessage = {
    type: 'cursor',
    payload: cursor
  };

  users.forEach((user) => {
    if (user.userId !== cursor.userId && user.ws.readyState === WebSocket.OPEN) {
      user.ws.send(JSON.stringify(message));
    }
  });
};

const broadcastUsersList = () => {
  const usersList = Array.from(users.values()).map(u => ({
    userId: u.userId,
    userName: u.userName,
    currentBranch: u.currentBranch,
    role: u.role,
    cursor: u.cursor
  }));

  const message: WebSocketMessage = {
    type: 'users',
    payload: usersList
  };

  users.forEach((user) => {
    if (user.ws.readyState === WebSocket.OPEN) {
      user.ws.send(JSON.stringify(message));
    }
  });
};
