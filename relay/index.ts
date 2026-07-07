/**
 * relay/index.ts
 *
 * The RoboReach WebSocket relay. Pairs each pilot browser ("user") with its
 * ESP32 ("rov") by a shared token and forwards messages between them.
 *
 * Responsibilities:
 *   - Validate registrations against Supabase and answer registered / error
 *   - Route control messages (command, axes, motor_limit) pilot to ROV,
 *     dropping them from spectators
 *   - Forward ping user to ROV and pong / telemetry / log ROV to users
 *     (the relay never answers pings itself: latency is end to end)
 *   - Fan out video: each binary message from an ESP32-CAM ("rovCam") is one
 *     JPEG frame, relayed as-is to the room's users (with per-viewer
 *     backpressure, see registry.broadcastBinaryToUsers)
 *   - Keep rooms, pilot arbitration and ROV liveness in ROVRegistry
 *
 * Protocol spec: documentation/ws-communication/protocol.md
 * Run with: npx ts-node relay/index.ts (PM2 does this via ecosystem.config.js)
 */

import * as dotenv from 'dotenv';
dotenv.config();

import { WebSocketServer, WebSocket } from 'ws';
import { IncomingMessage } from 'http';
import { ROVRegistry } from './registry';
import { PROTOCOL_VERSION, RegisterMessage, WSMessage } from './types';
import { findRovByToken, resetPresenceFlags } from './supabase';

const port = process.env.WS_RELAY_PORT ? parseInt(process.env.WS_RELAY_PORT) : 3001;
const wss = new WebSocketServer({ port });
const registry = new ROVRegistry();

// A previous relay crash can leave online/locked flags stranded in Supabase.
// Nothing can genuinely be connected the moment this process starts.
resetPresenceFlags();

/** Send an error reply and close the socket (fatal for this connection). */
function rejectSocket(ws: WebSocket, code: string, message: string): void {
  ws.send(JSON.stringify({ type: 'error', code, message }));
  ws.close();
}

/**
 * Validate a register message and attach the socket to its room.
 * Any failure answers with a machine readable error code so the browser can
 * tell fatal problems (invalid_token: stop retrying) from transient ones.
 */
async function handleRegister(ws: WebSocket, msg: RegisterMessage): Promise<void> {
  if (msg.role !== 'user' && msg.role !== 'rov' && msg.role !== 'rovCam') {
    rejectSocket(ws, 'invalid_role', 'Role must be "user", "rov" or "rovCam".');
    return;
  }

  // v is optional; only reject clients that speak a NEWER protocol than us.
  if (typeof msg.v === 'number' && msg.v > PROTOCOL_VERSION) {
    rejectSocket(ws, 'bad_version', `This relay speaks protocol v${PROTOCOL_VERSION}.`);
    return;
  }

  let rov: { id: string } | null;
  try {
    rov = await findRovByToken(msg.token);
  } catch (e) {
    console.error('[relay] Token lookup failed:', e);
    rejectSocket(ws, 'server_error', 'Could not verify the token. Try again later.');
    return;
  }

  if (!rov) {
    rejectSocket(ws, 'invalid_token', 'No ROV found for that token.');
    return;
  }

  // The socket may have dropped while we were waiting on the database.
  if (ws.readyState !== WebSocket.OPEN) return;

  // Confirm first, then register: the registry sends rov_status (and control
  // for users) right after, matching the spec's lifecycle ordering.
  ws.send(JSON.stringify({ type: 'registered' }));
  if (msg.role === 'rov') {
    registry.registerRov(ws, msg.token, rov.id);
  } else if (msg.role === 'rovCam') {
    registry.registerRovCam(ws, msg.token, rov.id);
  } else {
    registry.registerUser(ws, msg.token, rov.id);
  }
}

/** Route one message from an already registered socket. */
function routeMessage(ws: WebSocket, msg: WSMessage): void {
  const info = registry.getInfo(ws);
  if (!info) return;

  if (info.role === 'user') {
    switch (msg.type) {
      // Control messages only flow from the active pilot. A spectator's are
      // silently dropped (spec section 4.5).
      case 'command':
      case 'axes':
      case 'motor_limit':
        if (registry.isPilot(ws)) {
          registry.sendToRov(info.token, msg);
        }
        break;
      // Ping is keepalive plus latency, not control, so spectators may ping
      // too. The relay forwards it; only the firmware answers with pong.
      case 'ping':
        registry.sendToRov(info.token, msg);
        break;
      // Unknown or out of place types are ignored, never an error (spec 1).
    }
    return;
  }

  // JSON messages from the camera board. Its video frames are binary and
  // never reach this function (see the message handler below); here it only
  // sends cam_info once after registering, plus quiet heartbeats.
  if (info.role === 'rovCam') {
    registry.touchRovCam(info.token);
    if (msg.type === 'cam_info') {
      // Stored and forwarded: current users get it now, later ones on join.
      registry.setCamInfo(info.token, msg);
    }
    // heartbeat is consumed here: its only job was the touchRovCam above.
    return;
  }

  // Messages from the ROV. Anything it sends counts as liveness.
  registry.touchRov(info.token);

  switch (msg.type) {
    case 'telemetry':
    case 'log':
    case 'pong':
      registry.broadcastToUsers(info.token, msg);
      break;
    case 'heartbeat':
      // Consumed here: its only job was the touchRov above.
      break;
    // Unknown types ignored (spec section 1).
  }
}

wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
  // Disable Nagle's algorithm on the underlying TCP socket. The relay
  // forwards many tiny frames (ping, pong, command) where Nagle plus
  // delayed ACKs can add 40 to 200 ms of buffering latency per hop.
  req.socket.setNoDelay(true);

  // Tracks the handshake so messages arriving before registration completes
  // (including during the async token lookup) are ignored, per the spec.
  let registering = false;

  // A socket level error (network reset etc.) must never crash the relay.
  // 'close' fires right after, and the registry handles the cleanup there.
  ws.on('error', (e) => console.error('[relay] Socket error:', e.message));

  ws.on('message', (data, isBinary) => {
    // Binary messages are video: one complete JPEG frame per message, sent
    // only by registered rovCam sockets. Relayed as-is to the room's users,
    // never parsed. Binary from anyone else is dropped.
    if (isBinary) {
      const info = registry.getInfo(ws);
      if (info?.role === 'rovCam') {
        registry.touchRovCam(info.token);
        registry.broadcastBinaryToUsers(info.token, data as Buffer);
      }
      return;
    }

    let msg: WSMessage;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      // Malformed JSON is dropped silently, matching the tolerant spec.
      return;
    }

    if (registry.getInfo(ws)) {
      routeMessage(ws, msg);
      return;
    }

    // Unregistered socket: the only acceptable message is register.
    if (msg.type === 'register' && !registering) {
      registering = true;
      handleRegister(ws, msg).catch((e) => {
        console.error('[relay] Registration failed unexpectedly:', e);
        rejectSocket(ws, 'server_error', 'Registration failed. Try again later.');
      });
    }
  });
});

console.log(`WebSocket relay server running on port ${port} (protocol v${PROTOCOL_VERSION})`);
