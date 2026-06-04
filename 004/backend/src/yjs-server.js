const http = require('http');
const WebSocket = require('ws');
const Y = require('yjs');
const { setupWSConnection, docs } = require('y-websocket/bin/utils');

class YjsServer {
  constructor(server) {
    this.wss = new WebSocket.Server({ server, path: '/yjs' });
    this.setup();
  }

  setup() {
    this.wss.on('connection', (conn, req) => {
      const docName = req.url.slice(5) || 'default';
      setupWSConnection(conn, req, { docName });
      
      console.log(`Client connected to document: ${docName}`);
      
      conn.on('close', () => {
        console.log(`Client disconnected from document: ${docName}`);
      });
    });

    console.log('Yjs WebSocket server running on /yjs');
  }

  getDoc(docName) {
    return docs.get(docName);
  }

  getAnnotations(docName) {
    const ydoc = docs.get(docName);
    if (!ydoc) return [];
    
    const yarray = ydoc.getArray('annotations');
    return yarray.toArray();
  }
}

module.exports = YjsServer;
