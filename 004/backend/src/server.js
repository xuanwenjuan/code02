require('dotenv').config();
const express = require('express');
const http = require('http');
const cors = require('cors');
const { initDatabase } = require('./config/database');
const YjsServer = require('./yjs-server');
const pdfRoutes = require('./routes/pdf');
const exportRoutes = require('./routes/export');

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

app.use('/api/pdf', pdfRoutes);
app.use('/api/export', exportRoutes);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

new YjsServer(server);

const startServer = async () => {
  try {
    await initDatabase();
    
    server.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
      console.log(`Health check: http://localhost:${PORT}/api/health`);
      console.log(`Yjs WebSocket: ws://localhost:${PORT}/yjs`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
};

startServer();
