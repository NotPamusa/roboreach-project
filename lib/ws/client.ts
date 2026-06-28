import { Instruction } from '@/relay/types';

export class ROVClient {
  private ws: WebSocket | null = null;
  private url: string;

  constructor(url: string) {
    this.url = url;
  }

  connect(rovId: string) {
    this.ws = new WebSocket(this.url);
    
    this.ws.onopen = () => {
      this.ws?.send(JSON.stringify({ type: 'register', role: 'user', rovId }));
    };

    this.ws.onmessage = (event) => {
      // Handle incoming messages if any
    };

    this.ws.onclose = () => {
      console.log('Disconnected from relay');
    };
  }

  sendInstruction(instruction: Instruction) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'command', instruction }));
    }
  }

  disconnect() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
