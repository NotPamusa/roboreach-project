/**
 * relay/registry.ts
 *
 * Room bookkeeping and pilot arbitration for the relay.
 *
 * One Room per token, holding at most one ROV socket, at most one ESP32-CAM
 * socket (the onboard camera, role rovCam), at most one pilot
 * (the active user) and any number of spectators. The first user to register
 * on a token becomes the pilot; later users become spectators who still
 * receive feedback (telemetry, log, rov_status, pong) but whose control
 * messages are dropped by the router. When the pilot disconnects, the oldest
 * spectator is promoted.
 *
 * This in-memory state is the source of truth for arbitration. The Supabase
 * columns (online, locked) just mirror it so the web UI can display presence.
 *
 * Protocol spec: documentation/ws-communication/protocol.md
 */

import { WebSocket } from 'ws';
import { CamInfoMessage, Role, WSMessage } from './types';
import { setRovOnline, setRovLock } from './supabase';

/** Everything the relay tracks for one token. */
interface Room {
  token: string;
  /** The ROV's row id in Supabase, resolved during registration. */
  rovId: string;
  /** The ESP32's socket, or null while the sub is offline. */
  rov: WebSocket | null;
  /** Timestamp of the last message of any kind received from the ROV. */
  rovLastSeen: number;
  /** The onboard ESP32-CAM's socket, or null while the camera is offline. */
  rovCam: WebSocket | null;
  /** Timestamp of the last message (frame or JSON) received from the camera. */
  rovCamLastSeen: number;
  /**
   * Latest cam_info from the camera, replayed to users who register after
   * it was sent. Cleared when the camera disconnects so a stale size is
   * never handed to a new viewer.
   */
  camInfo: CamInfoMessage | null;
  /** The active pilot's socket, or null when no user is connected. */
  pilot: WebSocket | null;
  /** Extra users in arrival order. First in line is promoted when the pilot leaves. */
  spectators: WebSocket[];
}

/** What the registry remembers about an individual socket. */
interface SocketInfo {
  token: string;
  role: Role;
}

/** How often the liveness sweep runs. */
const SWEEP_INTERVAL_MS = 5_000;

/**
 * How long a ROV may stay silent before the relay considers it dead.
 * Three missed 5-second heartbeats. The sweep terminates the socket, and the
 * normal close handling then marks the ROV offline everywhere.
 */
const ROV_TIMEOUT_MS = 15_000;

/**
 * Backpressure limit for the video fan-out. If a user's socket already has
 * more than this queued (a few VGA JPEG frames), it is skipped for the
 * current frame: a slow viewer gets a lower frame rate instead of an
 * ever-growing queue that turns into seconds of video lag.
 */
const MAX_BUFFERED_BYTES = 256 * 1024;

export class ROVRegistry {
  private rooms: Map<string, Room> = new Map();
  private sockets: Map<WebSocket, SocketInfo> = new Map();

  constructor() {
    // Periodically terminate ROV sockets that have gone silent. TCP alone
    // can leave a dead connection half-open for minutes; the heartbeat plus
    // this sweep is what actually flips rov_status to offline.
    setInterval(() => this.sweepSilentRovs(), SWEEP_INTERVAL_MS).unref();
  }

  // ── Registration ────────────────────────────────────────────────────────────

  /**
   * Attach a ROV socket to its room. If a previous ROV socket exists for the
   * same token (a ghost left behind by a firmware reconnect), the old one is
   * terminated and superseded, so a rebooting ESP32 can always get back in.
   */
  registerRov(ws: WebSocket, token: string, rovId: string): void {
    const room = this.getOrCreateRoom(token, rovId);

    if (room.rov && room.rov !== ws) {
      console.log(`[relay] Superseding stale ROV socket for token ${label(token)}`);
      this.sockets.delete(room.rov);
      room.rov.terminate();
    }

    room.rov = ws;
    room.rovLastSeen = Date.now();
    this.sockets.set(ws, { token, role: 'rov' });
    ws.on('close', () => this.onRovClose(ws, room));

    setRovOnline(rovId, true);
    this.broadcastToUsers(token, { type: 'rov_status', online: true });
    console.log(`[relay] ROV online for token ${label(token)}`);
  }

  /**
   * Attach an ESP32-CAM socket to its room, with the same supersede-a-ghost
   * logic as registerRov so a rebooting camera can always get back in.
   * The camera does not touch rov_status or the Supabase online flag: those
   * describe the motor board. Viewers notice a dead camera because its
   * frames stop arriving.
   */
  registerRovCam(ws: WebSocket, token: string, rovId: string): void {
    const room = this.getOrCreateRoom(token, rovId);

    if (room.rovCam && room.rovCam !== ws) {
      console.log(`[relay] Superseding stale ROV camera socket for token ${label(token)}`);
      this.sockets.delete(room.rovCam);
      room.rovCam.terminate();
    }

    room.rovCam = ws;
    room.rovCamLastSeen = Date.now();
    this.sockets.set(ws, { token, role: 'rovCam' });
    ws.on('close', () => this.onRovCamClose(ws, room));

    console.log(`[relay] ROV camera online for token ${label(token)}`);
  }

  /**
   * Attach a user socket to its room. The first user becomes the pilot and
   * gets control granted; anyone after that is a spectator. Every user is
   * immediately told whether the sub is online (spec section 8, step 3).
   */
  registerUser(ws: WebSocket, token: string, rovId: string): void {
    const room = this.getOrCreateRoom(token, rovId);
    this.sockets.set(ws, { token, role: 'user' });

    if (room.pilot === null) {
      room.pilot = ws;
      setRovLock(rovId, true);
      send(ws, { type: 'control', granted: true });
      console.log(`[relay] Pilot connected for token ${label(token)}`);
    } else {
      room.spectators.push(ws);
      send(ws, { type: 'control', granted: false });
      console.log(`[relay] Spectator connected for token ${label(token)}`);
    }

    send(ws, { type: 'rov_status', online: room.rov !== null });

    // A camera may have announced its dimensions before this user arrived.
    // Replay the stored cam_info so late joiners still learn the frame size.
    if (room.camInfo) send(ws, room.camInfo);

    ws.on('close', () => this.onUserClose(ws, room));
  }

  // ── Routing helpers used by index.ts ────────────────────────────────────────

  /** Look up what the registry knows about a socket (undefined if unregistered). */
  getInfo(ws: WebSocket): SocketInfo | undefined {
    return this.sockets.get(ws);
  }

  /** True when this socket is the active pilot of its room. */
  isPilot(ws: WebSocket): boolean {
    const info = this.sockets.get(ws);
    if (!info) return false;
    return this.rooms.get(info.token)?.pilot === ws;
  }

  /** Forward a message to the room's ROV, if it is connected. */
  sendToRov(token: string, message: WSMessage): void {
    const rov = this.rooms.get(token)?.rov;
    if (rov && rov.readyState === WebSocket.OPEN) {
      rov.send(JSON.stringify(message));
    }
  }

  /** Send a message to the pilot and every spectator in the room. */
  broadcastToUsers(token: string, message: WSMessage): void {
    const room = this.rooms.get(token);
    if (!room) return;
    const payload = JSON.stringify(message);
    if (room.pilot && room.pilot.readyState === WebSocket.OPEN) {
      room.pilot.send(payload);
    }
    for (const spectator of room.spectators) {
      if (spectator.readyState === WebSocket.OPEN) {
        spectator.send(payload);
      }
    }
  }

  /**
   * Fan one video frame (a complete JPEG, as received from the camera) out
   * to the pilot and every spectator in the room, as binary. Users whose
   * socket already has too much queued are skipped for this frame, so a
   * slow viewer degrades to a lower frame rate instead of building lag.
   */
  broadcastBinaryToUsers(token: string, frame: Buffer): void {
    const room = this.rooms.get(token);
    if (!room) return;
    const viewers = room.pilot ? [room.pilot, ...room.spectators] : room.spectators;
    for (const viewer of viewers) {
      if (viewer.readyState !== WebSocket.OPEN) continue;
      if (viewer.bufferedAmount > MAX_BUFFERED_BYTES) continue;
      viewer.send(frame, { binary: true });
    }
  }

  /**
   * Store the camera's latest cam_info and forward it to the room's users.
   * Also replayed to users who register later (see registerUser).
   */
  setCamInfo(token: string, info: CamInfoMessage): void {
    const room = this.rooms.get(token);
    if (!room) return;
    room.camInfo = info;
    this.broadcastToUsers(token, info);
  }

  /**
   * Refresh the ROV's last-seen timestamp. Called by the router for every
   * message the ROV sends, not just heartbeats (spec section 4.6: any
   * message counts as liveness).
   */
  touchRov(token: string): void {
    const room = this.rooms.get(token);
    if (room) room.rovLastSeen = Date.now();
  }

  /** Same as touchRov, for the camera socket. Every frame counts as liveness. */
  touchRovCam(token: string): void {
    const room = this.rooms.get(token);
    if (room) room.rovCamLastSeen = Date.now();
  }

  // ── Disconnect handling ─────────────────────────────────────────────────────

  private onUserClose(ws: WebSocket, room: Room): void {
    this.sockets.delete(ws);

    if (room.pilot === ws) {
      // Safety first: the pilot is gone, so stop the ROV immediately.
      // The firmware failsafe would also catch this, but belt and braces.
      this.sendToRov(room.token, { type: 'command', action: 'stop' });
      console.log(`[relay] Pilot left token ${label(room.token)}. Stop sent to ROV.`);

      // Promote the longest-waiting spectator, if any.
      const next = room.spectators.shift() ?? null;
      room.pilot = next;
      if (next) {
        send(next, { type: 'control', granted: true });
        console.log(`[relay] Spectator promoted to pilot for token ${label(room.token)}`);
      } else {
        setRovLock(room.rovId, false);
      }
    } else {
      room.spectators = room.spectators.filter((s) => s !== ws);
    }

    this.cleanupRoomIfEmpty(room);
  }

  private onRovClose(ws: WebSocket, room: Room): void {
    this.sockets.delete(ws);

    // A superseded ghost socket also fires 'close'; only react if this
    // socket is still the room's current ROV.
    if (room.rov !== ws) return;

    room.rov = null;
    setRovOnline(room.rovId, false);
    this.broadcastToUsers(room.token, { type: 'rov_status', online: false });
    console.log(`[relay] ROV offline for token ${label(room.token)}`);

    this.cleanupRoomIfEmpty(room);
  }

  private onRovCamClose(ws: WebSocket, room: Room): void {
    this.sockets.delete(ws);

    // Same ghost guard as onRovClose: a superseded camera socket also fires
    // 'close', but only the current one owns the room state.
    if (room.rovCam !== ws) return;

    room.rovCam = null;
    room.camInfo = null;
    console.log(`[relay] ROV camera offline for token ${label(room.token)}`);

    this.cleanupRoomIfEmpty(room);
  }

  // ── Internals ───────────────────────────────────────────────────────────────

  private getOrCreateRoom(token: string, rovId: string): Room {
    let room = this.rooms.get(token);
    if (!room) {
      room = {
        token,
        rovId,
        rov: null,
        rovLastSeen: 0,
        rovCam: null,
        rovCamLastSeen: 0,
        camInfo: null,
        pilot: null,
        spectators: [],
      };
      this.rooms.set(token, room);
    }
    return room;
  }

  /** Drop the room once nobody (ROV, camera or users) is left in it. */
  private cleanupRoomIfEmpty(room: Room): void {
    if (
      room.rov === null &&
      room.rovCam === null &&
      room.pilot === null &&
      room.spectators.length === 0
    ) {
      this.rooms.delete(room.token);
    }
  }

  /** Terminate ROV and camera sockets that have been silent past the timeout. */
  private sweepSilentRovs(): void {
    const now = Date.now();
    for (const room of this.rooms.values()) {
      if (room.rov && now - room.rovLastSeen > ROV_TIMEOUT_MS) {
        console.log(`[relay] ROV silent for token ${label(room.token)}. Terminating socket.`);
        // terminate() fires the 'close' handler, which runs the offline flow.
        room.rov.terminate();
      }
      if (room.rovCam && now - room.rovCamLastSeen > ROV_TIMEOUT_MS) {
        console.log(`[relay] ROV camera silent for token ${label(room.token)}. Terminating socket.`);
        room.rovCam.terminate();
      }
    }
  }
}

/** Shorten a token for logs so the full secret never lands in log files. */
function label(token: string): string {
  return `${token.slice(0, 4)}…`;
}

/** Send a message on a socket if it is still open. */
function send(ws: WebSocket, message: WSMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(message));
  }
}
