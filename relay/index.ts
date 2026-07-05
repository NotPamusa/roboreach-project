import { WebSocketServer, WebSocket } from 'ws';
import { ROVRegistry } from './registry';
import { WSMessage } from './types';
import * as dotenv from 'dotenv';

dotenv.config();

const port = process.env.WS_RELAY_PORT ? parseInt(process.env.WS_RELAY_PORT) : 3001;
const wss = new WebSocketServer({ port });
const registry = new ROVRegistry();

wss.on('connection', (ws: WebSocket) => {
  ws.on('message', (data: string) => {
    try {
      const msg = JSON.parse(data.toString()) as WSMessage;

      switch (msg.type) {
        case 'register':
          registry.addClient(ws, msg.role, msg.token);
          console.log(`Registered ${msg.role} for token ${msg.token.slice(0, 4)}…`);
          break;
        case 'heartbeat':
          registry.updateHeartbeat(ws);
          break;
        case 'command':
          const clientInfo = registry.getClientByWs(ws);
          if (clientInfo && clientInfo.role === 'user') {
            registry.forwardToROV(clientInfo.token, msg);
          }
          break;
      }
    } catch (e) {
      console.error('Failed to parse message', e);
    }
  });
});

console.log(`WebSocket relay server running on port ${port}`);
