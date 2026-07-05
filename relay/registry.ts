import { WebSocket } from 'ws';

export interface Client {
  ws: WebSocket;
  role: 'user' | 'rov';
  /** API token shared by the paired user and ROV hardware. */
  token: string;
  lastHeartbeat: number;
}

export class ROVRegistry {
  private clients: Set<Client> = new Set();

  addClient(ws: WebSocket, role: 'user' | 'rov', token: string) {
    const client: Client = { ws, role, token, lastHeartbeat: Date.now() };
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

  forwardToROV(token: string, message: any) {
    const targetROV = Array.from(this.clients).find(c => c.role === 'rov' && c.token === token);
    if (targetROV && targetROV.ws.readyState === WebSocket.OPEN) {
      targetROV.ws.send(JSON.stringify(message));
    }
  }

  getClientByWs(ws: WebSocket) {
    return Array.from(this.clients).find(c => c.ws === ws);
  }

  private handleDisconnect(client: Client) {
    const tokenLabel = `${client.token.slice(0, 4)}…`;

    if (client.role === 'user') {
      // User disconnected, stop ROV immediately
      this.forwardToROV(client.token, { type: 'command', instruction: 'stop' });
      console.log(`User for token ${tokenLabel} disconnected. Sending stop command.`);
      // TODO: Update Supabase to release lock
    } else if (client.role === 'rov') {
      console.log(`ROV for token ${tokenLabel} disconnected.`);
      // TODO: Update Supabase to set online: false
    }
  }
}
