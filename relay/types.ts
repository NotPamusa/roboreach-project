export type Role = 'user' | 'rov';

export interface RegisterMessage {
  type: 'register';
  role: Role;
  rovId: string;
}

export interface HeartbeatMessage {
  type: 'heartbeat';
}

export type Instruction =
  | 'forward'
  | 'backward'
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'stop';

export interface CommandMessage {
  type: 'command';
  instruction: Instruction;
}

export type WSMessage = RegisterMessage | HeartbeatMessage | CommandMessage;

