import { WebSocket } from 'ws';

export interface Client {
  ws: WebSocket;
  role: 'user' | 'rov';
  rovId: string;
  lastHeartbeat: number;
}

export class ROVRegistry {
  private clients: Set<Client> = new Set();

  addClient(ws: WebSocket, role: 'user' | 'rov', rovId: string) {
    const client: Client = { ws, role, rovId, lastHeartbeat: Date.now() };
    this.clients.add(client);
    
    ws.on('close', () => {
      this.clients.delete(client);
      this.handleDisconnect(client);
    });
  }

  updateHeartbeat(ws: WebSocket) {
    const client = Array.from(this.clients).find(c => c.ws === ws);
    if (client) {
      client.lastHeartbeat = Date.now();
    }
  }

  forwardToROV(rovId: string, message: any) {
    const targetROV = Array.from(this.clients).find(c => c.role === 'rov' && c.rovId === rovId);
    if (targetROV && targetROV.ws.readyState === WebSocket.OPEN) {
      targetROV.ws.send(JSON.stringify(message));
    }
  }

  getClientByWs(ws: WebSocket) {
    return Array.from(this.clients).find(c => c.ws === ws);
  }

  private handleDisconnect(client: Client) {
    if (client.role === 'user') {
      // User disconnected, stop ROV immediately
      this.forwardToROV(client.rovId, { type: 'command', instruction: 'stop' });
      console.log(`User for ${client.rovId} disconnected. Sending stop command.`);
      // TODO: Update Supabase to release lock
    } else if (client.role === 'rov') {
      console.log(`ROV ${client.rovId} disconnected.`);
      // TODO: Update Supabase to set online: false
    }
  }
}
