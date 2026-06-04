/**
 * local server entry file, for local development
 * Video clip server with WebSocket support
 */
import app from './app.js';
import { setupWebSocketServer } from './server/websocket.js';
import https from 'https';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * start server with port
 */
const PORT = process.env.PORT || 3001;

let server;

try {
  const keyPath = path.join(__dirname, '../certs/key.pem');
  const certPath = path.join(__dirname, '../certs/cert.pem');
  
  if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    const options = {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath),
    };
    server = https.createServer(options, app);
    console.log('HTTPS server initialized with SSL certificates');
  } else {
    server = app.listen(PORT, () => {
      console.log(`HTTP server ready on port ${PORT}`);
    });
  }
} catch (e) {
  console.log('Falling back to HTTP server:', (e as Error).message);
  server = app.listen(PORT, () => {
    console.log(`HTTP server ready on port ${PORT}`);
  });
}

setupWebSocketServer(server);

server.on('listening', () => {
  console.log(`Server ready on port ${PORT}`);
});

/**
 * close server
 */
process.on('SIGTERM', () => {
  console.log('SIGTERM signal received');
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('SIGINT signal received');
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});

export default app;