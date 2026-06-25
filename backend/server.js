import express from 'express';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import cors from 'cors';
import dotenv from 'dotenv';
import apiRouter from './routes.js';
import { initQueue, onQueueProgress } from './queue.js';
import { SystemLog } from './db.js';

dotenv.config();

const app = express();
const port = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// Routes
app.use('/api', apiRouter);

// Health check
app.get('/', (req, res) => {
  res.json({ name: 'MailCraft Engine API', status: 'Running' });
});

const server = createServer(app);

// Initialize WebSockets
const wss = new WebSocketServer({ server });

const clients = new Set();

wss.on('connection', async (ws) => {
  clients.add(ws);
  console.log(`[WebSocket] Client connected. Total clients: ${clients.size}`);
  
  // Send connection ack with queue stats
  ws.send(JSON.stringify({ 
    type: 'sys_ack', 
    message: 'MailCraft WebSocket Core Hooked'
  }));

  // Send last 20 logs to client on connect so they have initial feed
  try {
    const logs = await SystemLog.find().sort({ timestamp: -1 }).limit(20);
    ws.send(JSON.stringify({
      type: 'init_logs',
      logs: logs.reverse()
    }));
  } catch (err) {
    console.error('Error sending initial logs via socket:', err);
  }

  ws.on('close', () => {
    clients.delete(ws);
    console.log(`[WebSocket] Client disconnected. Total clients: ${clients.size}`);
  });

  ws.on('error', (err) => {
    console.error('[WebSocket] Error:', err);
    clients.delete(ws);
  });
});

// Broadcast helper function
function broadcast(data) {
  const payload = JSON.stringify(data);
  clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  });
}

// Hook into Queue events to stream data live to clients
onQueueProgress((campaignId, data) => {
  if (data.type === 'log') {
    broadcast({
      type: 'log',
      campaignId,
      log: data.log || {
        message: data.message,
        level: 'info',
        timestamp: new Date()
      }
    });
  } else if (data.type === 'progress') {
    broadcast({
      type: 'progress',
      campaignId,
      metrics: data.metrics
    });
  } else if (data.type === 'complete') {
    broadcast({
      type: 'complete',
      campaignId,
      metrics: data.metrics
    });
  }
});

// Initialize queue manager then start server
initQueue().then(() => {
  server.listen(port, () => {
    console.log(`MailCraft core server active at http://localhost:${port}`);
  });
}).catch(err => {
  console.error('Failed to initialize Queue. Core server startup failed.', err);
  process.exit(1);
});
