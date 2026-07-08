/**
 * hooks/use-rov-connection.ts
 *
 * React hook for managing the browser ↔ relay WebSocket connection,
 * speaking the protocol defined in documentation/ws-communication/protocol.md.
 *
 * Responsibilities:
 *   - Opens a WebSocket to the relay server on mount and registers as 'user'
 *   - Treats the connection as live only once the relay answers 'registered'
 *   - Distinguishes fatal registration errors (invalid token: do not retry)
 *     from plain drops (retry with exponential backoff)
 *   - Pings every 250 ms. The relay forwards pings to the ROV and the
 *     firmware echoes pongs, so the measured latency is the full
 *     browser ↔ ROV round trip. The same steady ping is what feeds the
 *     firmware failsafe, so it must keep running even when no key is held.
 *   - Receives telemetry, log, rov_status and control and exposes them
 *   - Receives the ROV camera's video: each binary message on this same
 *     socket is one JPEG frame from the onboard ESP32-CAM, handed to
 *     subscribers via subscribeVideoFrame (a ref based path, not React
 *     state, so 10 to 15 frames per second never cause re-renders). The
 *     camera's cam_info metadata is exposed as camInfo.
 *   - Exposes sendCommand / sendAxes / sendMotorLimit for the controls
 *   - Exposes disconnect() which sends a 'stop' command first (safety)
 *
 * Usage:
 *   const conn = useROVConnection(token);
 *   conn.sendCommand("forward");
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ErrorCode, RovAction, WSMessage } from "@/relay/types";
import { PROTOCOL_VERSION } from "@/relay/types";

// ─── Types ────────────────────────────────────────────────────────────────────

/** The four observable states the connection can be in. */
export type ConnectionStatus =
  | "connecting"  // Socket opening, or open but not yet accepted by the relay
  | "connected"   // Registered and ready to send commands
  | "disconnected" // Cleanly closed (user-initiated)
  | "error";       // Fatal relay rejection, or reconnect attempts exhausted

/** Analog axes payload for sendAxes. Missing axes mean 0 (neutral). */
export interface AxesInput {
  x?: number;
  y?: number;
  z?: number;
  yaw?: number;
}

/** One received telemetry reading, kept with its arrival time. */
export interface TelemetryReading {
  value: number;
  /** performance.now() timestamp of arrival, to let the UI fade stale data. */
  at: number;
}

/** One received log line from the firmware. */
export interface LogLine {
  text: string;
  at: number;
}

/** Stream dimensions announced by the ROV camera (cam_info message). */
export interface CamInfo {
  width: number;
  height: number;
}

/** Callback receiving one complete JPEG frame from the ROV camera. */
export type VideoFrameListener = (frame: ArrayBuffer) => void;

export interface ROVConnectionHandle {
  /** Current relay connection status. Drives the RELAY indicator. */
  status: ConnectionStatus;
  /** Machine-readable code when the relay rejected us (e.g. invalid_token). */
  errorCode: ErrorCode | null;
  /**
   * Latest browser ↔ ROV round trip in milliseconds. Null when no fresh
   * pong has arrived (ROV off, unreachable, or not yet measured), which is
   * the fast "sub unreachable" signal.
   */
  latencyMs: number | null;
  /** Relay's word on whether the ROV is connected. Null until first report. */
  rovOnline: boolean | null;
  /** True when we are the active pilot, false when spectating. Null until told. */
  hasControl: boolean | null;
  /** Most recent telemetry reading per name (e.g. rssi, uptime). */
  telemetry: Record<string, TelemetryReading>;
  /** Recent firmware log lines, oldest first, capped. */
  logs: LogLine[];
  /** ROV camera stream dimensions, or null while no camera has announced. */
  camInfo: CamInfo | null;
  /**
   * Subscribe to the ROV camera's JPEG frames (one ArrayBuffer per frame).
   * Returns the unsubscribe function. Frames bypass React state on purpose:
   * at stream rate, setState would re-render the whole HUD 12+ times a
   * second. The identity is stable across renders, so effects can depend
   * on it safely.
   */
  subscribeVideoFrame: (listener: VideoFrameListener) => () => void;
  /** Send a named action, e.g. "forward". Edge-triggered, sent once. */
  sendCommand: (action: RovAction) => void;
  /** Send analog axes. Throttled internally; the final value always flushes. */
  sendAxes: (axes: AxesInput) => void;
  /** Send a per-motor power cap (calibration), e.g. ("A", 0.8). */
  sendMotorLimit: (motor: string, limit: number) => void;
  /**
   * Gracefully close the connection:
   *   1. Sends a 'stop' command (safety: halts the ROV before closing)
   *   2. Cancels the reconnect loop and all timers
   *   3. Closes the WebSocket
   */
  disconnect: () => void;
}

// ─── Constants ────────────────────────────────────────────────────────────────

/**
 * Ping cadence (ms). Four per second, per the protocol: this is both the
 * latency sampler and the keepalive that feeds the firmware failsafe
 * (FAILSAFE_MS 1000 ms sits comfortably above it).
 */
const PING_INTERVAL_MS = 250;

/** A pong older than this means the ROV is not answering: latency reads null. */
const PONG_STALE_MS = 2_000;

/** Forget pings that never got a pong after this long (keeps the map small). */
const PING_PRUNE_MS = 2_000;

/** Minimum gap between axes messages (ms). Spec allows up to ~10 Hz. */
const AXES_THROTTLE_MS = 100;

/** How many firmware log lines to keep for the console area. */
const MAX_LOG_LINES = 50;

/** Minimum delay before first reconnect attempt (ms). */
const RECONNECT_BASE_MS = 1_000;

/** Maximum delay between reconnect attempts, caps the backoff (ms). */
const RECONNECT_MAX_MS = 30_000;

/** Number of reconnect attempts before giving up and setting status to 'error'. */
const MAX_RECONNECT_ATTEMPTS = 8;

// ─── Hook ─────────────────────────────────────────────────────────────────────

/**
 * @param token  The ROV's 16-character API token.
 *               Passed straight to the relay's register message.
 */
export function useROVConnection(token: string): ROVConnectionHandle {
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [errorCode, setErrorCode] = useState<ErrorCode | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [rovOnline, setRovOnline] = useState<boolean | null>(null);
  const [hasControl, setHasControl] = useState<boolean | null>(null);
  const [telemetry, setTelemetry] = useState<Record<string, TelemetryReading>>({});
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [camInfo, setCamInfo] = useState<CamInfo | null>(null);

  // Current video frame listeners. A Set in a ref, not state: subscribing
  // must not re-render, and frame delivery must not depend on render timing.
  const frameListenersRef = useRef<Set<VideoFrameListener>>(new Set());

  // Refs so that callbacks can always access the latest WS handle
  // without needing to be re-created on every render.
  const wsRef = useRef<WebSocket | null>(null);
  const pingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Outstanding pings by id, mapped to their send time, so pongs can be
  // matched even if replies arrive out of order or some go missing.
  const pendingPingsRef = useRef<Map<number, number>>(new Map());
  const lastPongAtRef = useRef<number | null>(null);
  const pingIdRef = useRef(0);

  // Recent round-trip samples. The badge shows the median of the last few
  // so one delayed pong doesn't flick the number around; a sustained change
  // still shows up within about a second (4 pings per second).
  const rttSamplesRef = useRef<number[]>([]);

  // Axes throttle state: time of last send plus the trailing timer and the
  // latest unsent value, so the final position (e.g. all-zero on release)
  // is always flushed even inside the throttle window.
  const axesTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const axesLastSentRef = useRef(0);
  const axesPendingRef = useRef<AxesInput | null>(null);

  // Track reconnect attempts to implement exponential backoff.
  const reconnectAttemptsRef = useRef(0);

  // Flag set to true when the user calls disconnect(), or when the relay
  // rejects us fatally, so the reconnect loop knows not to try again.
  const intentionalCloseRef = useRef(false);

  // ── Helpers ────────────────────────────────────────────────────────────────

  /** Clear the ping interval timer. */
  const stopPingTimer = useCallback(() => {
    if (pingTimerRef.current !== null) {
      clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
  }, []);

  /** Clear any pending reconnect timer. */
  const stopReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  /** Clear the axes trailing-send timer. */
  const stopAxesTimer = useCallback(() => {
    if (axesTimerRef.current !== null) {
      clearTimeout(axesTimerRef.current);
      axesTimerRef.current = null;
    }
    axesPendingRef.current = null;
  }, []);

  /**
   * Send a raw JSON payload if the socket is OPEN.
   * Returns true if the message was sent, false otherwise.
   */
  const sendRaw = useCallback((payload: object): boolean => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  /**
   * Start the steady ping tick. Runs from 'registered' until the socket
   * closes, even when the pilot is idle: beyond measuring latency, this is
   * the keepalive that stops the firmware failsafe from zeroing the motors.
   *
   * The ping id counter is seeded randomly per connection. Pongs are
   * broadcast to every user in the room (pilot and spectators), so distinct
   * id ranges keep one browser from matching another browser's pongs.
   */
  const startPingTimer = useCallback(() => {
    stopPingTimer();
    pingIdRef.current = Math.floor(Math.random() * 1_000_000) * 1_000;
    pendingPingsRef.current.clear();
    lastPongAtRef.current = null;
    rttSamplesRef.current = [];

    pingTimerRef.current = setInterval(() => {
      const now = performance.now();

      // Forget pings that never came back, so the map cannot grow unbounded
      // while the ROV is off.
      for (const [id, sentAt] of pendingPingsRef.current) {
        if (now - sentAt > PING_PRUNE_MS) pendingPingsRef.current.delete(id);
      }

      // No fresh pong for a while means the sub is not answering: report
      // latency as unknown so the HUD can react within a couple of seconds.
      if (
        lastPongAtRef.current !== null &&
        now - lastPongAtRef.current > PONG_STALE_MS
      ) {
        lastPongAtRef.current = null;
        rttSamplesRef.current = [];
        setLatencyMs(null);
      }

      const id = ++pingIdRef.current;
      pendingPingsRef.current.set(id, now);
      sendRaw({ type: "ping", id });
    }, PING_INTERVAL_MS);
  }, [stopPingTimer, sendRaw]);

  /** Handle one parsed message from the relay. */
  const handleMessage = useCallback(
    (msg: WSMessage) => {
      switch (msg.type) {
        case "registered":
          // Only now is the connection real: the relay has validated the
          // token. rov_status and control arrive right after.
          reconnectAttemptsRef.current = 0;
          setStatus("connected");
          setErrorCode(null);
          startPingTimer();
          break;

        case "error":
          // The relay rejects and closes. All current codes are fatal for
          // this page (bad token, bad version), so stop the reconnect loop
          // and surface the code to the UI.
          console.error(`[ROVConnection] relay error: ${msg.code} (${msg.message})`);
          intentionalCloseRef.current = true;
          setErrorCode(msg.code);
          setStatus("error");
          break;

        case "pong": {
          const sentAt = pendingPingsRef.current.get(msg.id);
          if (sentAt !== undefined) {
            pendingPingsRef.current.delete(msg.id);
            const now = performance.now();
            lastPongAtRef.current = now;

            // Median of the last 5 samples: robust to a single slow pong,
            // honest about sustained latency changes.
            const samples = rttSamplesRef.current;
            samples.push(now - sentAt);
            if (samples.length > 5) samples.shift();
            const sorted = [...samples].sort((a, b) => a - b);
            setLatencyMs(Math.round(sorted[Math.floor(sorted.length / 2)]));
          }
          break;
        }

        case "telemetry":
          setTelemetry((prev) => ({
            ...prev,
            [msg.name]: { value: msg.value, at: performance.now() },
          }));
          break;

        case "log":
          setLogs((prev) =>
            [...prev, { text: msg.text, at: performance.now() }].slice(-MAX_LOG_LINES)
          );
          break;

        case "rov_status":
          setRovOnline(msg.online);
          break;

        case "control":
          setHasControl(msg.granted);
          break;

        case "cam_info":
          // The ROV camera announced its stream dimensions. Sent once after
          // it registers; the relay replays it to users who join later.
          setCamInfo({ width: msg.width, height: msg.height });
          break;

        // Unknown types are ignored, never an error (protocol section 1).
      }
    },
    [startPingTimer]
  );

  // ── Connection factory ─────────────────────────────────────────────────────

  /**
   * Create and wire a new WebSocket. Called on mount and after each reconnect.
   */
  const createConnection = useCallback(() => {
    // Read the relay URL from the Next.js public env variable.
    // Falls back to localhost for local development.
    const relayUrl =
      process.env.NEXT_PUBLIC_WS_RELAY_URL ?? "ws://localhost:3001";

    const ws = new WebSocket(relayUrl);
    // Video frames from the ROV camera arrive as binary messages on this
    // same socket. ArrayBuffer (not the default Blob) so each frame can be
    // handed to createImageBitmap without an extra async read.
    ws.binaryType = "arraybuffer";
    wsRef.current = ws;
    setStatus("connecting");

    // A socket is stale once wsRef points to a newer one (or to null after
    // an intentional close). Stale sockets must not register, drive state,
    // or schedule reconnects. Without this guard, React StrictMode's double
    // mount in dev leaves a ghost socket whose delayed onclose spawns a
    // SECOND live connection: the ghost's replacement takes the pilot seat
    // and the visible one gets stuck as a spectator.
    const isStale = () => wsRef.current !== ws;

    // ── onopen ──────────────────────────────────────────────────────────────
    ws.onopen = () => {
      // Superseded while the TCP handshake was in flight: bow out before
      // registering, so the relay never sees this socket as a user.
      if (isStale()) {
        ws.close();
        return;
      }
      // Register as a 'user' for the target ROV via its API token. The
      // status stays 'connecting' until the relay answers 'registered'.
      sendRaw({ type: "register", role: "user", token, v: PROTOCOL_VERSION });
    };

    // ── onmessage ───────────────────────────────────────────────────────────
    ws.onmessage = (event: MessageEvent) => {
      if (isStale()) return;

      // Binary means video: one complete JPEG frame from the ROV camera.
      // Delivered straight to subscribers (the canvas player), no parsing.
      if (event.data instanceof ArrayBuffer) {
        for (const listener of frameListenersRef.current) listener(event.data);
        return;
      }

      let msg: WSMessage;
      try {
        msg = JSON.parse(event.data as string);
      } catch {
        // Ignore malformed messages
        return;
      }
      handleMessage(msg);
    };

    // ── onerror ─────────────────────────────────────────────────────────────
    ws.onerror = () => {
      // onclose will fire after onerror. Actual reconnect logic lives there.
    };

    // ── onclose ─────────────────────────────────────────────────────────────
    ws.onclose = () => {
      // A stale socket closing is old news: the live connection (if any)
      // owns the timers and the UI state, and disconnect()/unmount already
      // set their own status before nulling wsRef.
      if (isStale()) return;

      stopPingTimer();
      stopAxesTimer();
      setLatencyMs(null);
      // Without a relay link we know nothing about the sub, the camera,
      // or our role.
      setRovOnline(null);
      setHasControl(null);
      setCamInfo(null);

      // If the close was intentional (user disconnect or fatal relay
      // rejection), don't reconnect. A fatal rejection already set status
      // to 'error'; a user disconnect shows 'disconnected'.
      if (intentionalCloseRef.current) {
        setStatus((s) => (s === "error" ? s : "disconnected"));
        return;
      }

      // Unexpected drop: attempt exponential backoff reconnect.
      const attempt = reconnectAttemptsRef.current;

      if (attempt >= MAX_RECONNECT_ATTEMPTS) {
        // Giving up. Show error state so the user knows to act.
        setStatus("error");
        return;
      }

      setStatus("connecting");
      const delay = Math.min(
        RECONNECT_BASE_MS * 2 ** attempt,
        RECONNECT_MAX_MS
      );

      console.warn(
        `[ROVConnection] lost connection. Reconnecting in ${delay}ms ` +
          `(attempt ${attempt + 1}/${MAX_RECONNECT_ATTEMPTS})`
      );

      reconnectAttemptsRef.current += 1;
      reconnectTimerRef.current = setTimeout(() => {
        // TODO: react-hooks/immutability flags this self-reference because
        // createConnection is read inside its own useCallback initializer.
        // It is safe here: the setTimeout fires long after declaration, so
        // the binding is defined, and this recursive reconnect is the whole
        // point of the factory. A proper fix would route the call through a
        // ref that holds the latest createConnection. Left as a deliberate
        // disable for now to avoid restructuring this StrictMode-tuned path.
        // eslint-disable-next-line react-hooks/immutability
        createConnection();
      }, delay);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, sendRaw, handleMessage, startPingTimer, stopPingTimer, stopAxesTimer]);
  // Note: createConnection is intentionally excluded from its own deps
  // to avoid an infinite loop. The recursive call is always the latest
  // version because closures capture the ref.

  // ── Lifecycle ──────────────────────────────────────────────────────────────

  useEffect(() => {
    intentionalCloseRef.current = false;
    createConnection();

    // Cleanup: tear down on unmount without triggering reconnect
    return () => {
      intentionalCloseRef.current = true;
      stopPingTimer();
      stopReconnectTimer();
      stopAxesTimer();
      wsRef.current?.close();
      wsRef.current = null;
    };
  // Only re-run if token changes (e.g. user navigates between ROVs)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // ── Public API ─────────────────────────────────────────────────────────────

  const sendCommand = useCallback(
    (action: RovAction) => {
      sendRaw({ type: "command", action });
    },
    [sendRaw]
  );

  /**
   * Throttled axes send (leading + trailing). The first call in a quiet
   * window goes out immediately; calls inside the window are coalesced and
   * the newest value is flushed when the window ends, so the final position
   * (like the all-zero on stick release) is never swallowed.
   */
  const sendAxes = useCallback(
    (axes: AxesInput) => {
      const now = performance.now();
      const elapsed = now - axesLastSentRef.current;

      if (elapsed >= AXES_THROTTLE_MS) {
        axesLastSentRef.current = now;
        sendRaw({ type: "axes", ...axes });
        return;
      }

      axesPendingRef.current = axes;
      if (axesTimerRef.current === null) {
        axesTimerRef.current = setTimeout(() => {
          axesTimerRef.current = null;
          if (axesPendingRef.current !== null) {
            axesLastSentRef.current = performance.now();
            sendRaw({ type: "axes", ...axesPendingRef.current });
            axesPendingRef.current = null;
          }
        }, AXES_THROTTLE_MS - elapsed);
      }
    },
    [sendRaw]
  );

  const sendMotorLimit = useCallback(
    (motor: string, limit: number) => {
      // Sent when a calibration slider changes, so no throttle is needed.
      sendRaw({ type: "motor_limit", motor, limit });
    },
    [sendRaw]
  );

  /**
   * Register a video frame listener. Stable identity (no deps), so the
   * canvas player's effect can list it as a dependency without churn.
   */
  const subscribeVideoFrame = useCallback((listener: VideoFrameListener) => {
    frameListenersRef.current.add(listener);
    return () => {
      frameListenersRef.current.delete(listener);
    };
  }, []);

  const disconnect = useCallback(() => {
    // 1. Safety: send a stop command before closing
    sendRaw({ type: "command", action: "stop" });

    // 2. Mark as intentional so onclose won't try to reconnect
    intentionalCloseRef.current = true;

    // 3. Cancel all timers
    stopReconnectTimer();
    stopPingTimer();
    stopAxesTimer();

    // 4. Close the socket
    wsRef.current?.close();
    wsRef.current = null;

    setStatus("disconnected");
    setLatencyMs(null);
  }, [sendRaw, stopPingTimer, stopReconnectTimer, stopAxesTimer]);

  return {
    status,
    errorCode,
    latencyMs,
    rovOnline,
    hasControl,
    telemetry,
    logs,
    camInfo,
    subscribeVideoFrame,
    sendCommand,
    sendAxes,
    sendMotorLimit,
    disconnect,
  };
}
