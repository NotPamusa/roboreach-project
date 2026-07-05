/**
 * hooks/use-rov-connection.ts
 *
 * React hook for managing the browser ↔ relay WebSocket connection.
 *
 * Responsibilities:
 *   - Opens a WebSocket to the relay server on mount
 *   - Sends a registration message as a 'user' with the ROV's API token
 *   - Maintains reactive connection state (connecting / connected / disconnected / error)
 *   - Periodically pings the relay to measure round-trip latency
 *   - Auto-reconnects with exponential backoff after unexpected drops
 *   - Exposes sendInstruction() for the controls to call
 *   - Exposes disconnect() which sends a 'stop' command first (safety), then closes
 *
 * Protocol note:
 *   The relay expects: { type: "register", role: "user", token }
 *   (see documentation/websockets/communication_protocol.md)
 *
 * Usage:
 *   const { status, latencyMs, sendInstruction, disconnect } = useROVConnection(token);
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Instruction } from "@/relay/types";

// ─── Types ────────────────────────────────────────────────────────────────────

/** The four observable states the connection can be in. */
export type ConnectionStatus =
  | "connecting"  // WebSocket opened, waiting for relay to accept
  | "connected"   // Registered and ready to send commands
  | "disconnected" // Cleanly closed (user-initiated)
  | "error";       // Unexpected drop or relay rejection

export interface ROVConnectionHandle {
  /** Current connection status — drives the status dot and UI feedback. */
  status: ConnectionStatus;
  /** Last measured round-trip ping in milliseconds, or null if not yet measured. */
  latencyMs: number | null;
  /**
   * Send a movement instruction to the ROV via the relay.
   * Silently drops the message if the socket is not in OPEN state.
   */
  sendInstruction: (instruction: Instruction) => void;
  /**
   * Gracefully close the connection:
   *   1. Sends a 'stop' command (safety — halts the ROV before closing)
   *   2. Cancels the reconnect loop
   *   3. Closes the WebSocket
   */
  disconnect: () => void;
}

// ─── Constants ────────────────────────────────────────────────────────────────

/** How often to send a ping to measure latency (ms). */
const PING_INTERVAL_MS = 5_000;

/** Minimum delay before first reconnect attempt (ms). */
const RECONNECT_BASE_MS = 1_000;

/** Maximum delay between reconnect attempts — caps the backoff (ms). */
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
  const [latencyMs, setLatencyMs] = useState<number | null>(null);

  // Refs so that callbacks can always access the latest WS handle
  // without needing to be re-created on every render.
  const wsRef = useRef<WebSocket | null>(null);
  const pingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pingTimestampRef = useRef<number | null>(null);

  // Track reconnect attempts to implement exponential backoff.
  const reconnectAttemptsRef = useRef(0);

  // Flag set to true when the user calls disconnect() so the reconnect
  // loop knows not to try again after the socket closes.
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
   * Start the periodic latency ping.
   * We send a custom 'ping' message and record the timestamp;
   * on receipt of a 'pong' we compute the round-trip.
   *
   * Note: the native WS ping/pong frames are not accessible from the browser
   * API, so we use application-level ping/pong messages instead.
   * The relay must echo back { type: "pong" } for this to work.
   * If the relay doesn't support pong yet, latency will simply remain null.
   */
  const startPingTimer = useCallback(() => {
    stopPingTimer();
    pingTimerRef.current = setInterval(() => {
      pingTimestampRef.current = performance.now();
      sendRaw({ type: "ping" });
    }, PING_INTERVAL_MS);
  }, [stopPingTimer, sendRaw]);

  // ── Connection factory ─────────────────────────────────────────────────────

  /**
   * Create and wire a new WebSocket. Called on mount and after each reconnect.
   * Returns a cleanup function that tears down the socket without triggering
   * another reconnect.
   */
  const createConnection = useCallback(() => {
    // Read the relay URL from the Next.js public env variable.
    // Falls back to localhost for local development.
    const relayUrl =
      process.env.NEXT_PUBLIC_WS_RELAY_URL ?? "ws://localhost:3001";

    const ws = new WebSocket(relayUrl);
    wsRef.current = ws;
    setStatus("connecting");

    // ── onopen ──────────────────────────────────────────────────────────────
    ws.onopen = () => {
      // Reset backoff counter on successful connect
      reconnectAttemptsRef.current = 0;

      // Register as a 'user' for the target ROV via its API token.
      sendRaw({ type: "register", role: "user", token });

      setStatus("connected");
      startPingTimer();
    };

    // ── onmessage ───────────────────────────────────────────────────────────
    ws.onmessage = (event: MessageEvent) => {
      let msg: any;
      try {
        msg = JSON.parse(event.data as string);
      } catch {
        // Ignore malformed messages
        return;
      }

      if (msg.type === "pong" && pingTimestampRef.current !== null) {
        // Compute round-trip latency from our last ping timestamp
        const rtt = Math.round(performance.now() - pingTimestampRef.current);
        setLatencyMs(rtt);
        pingTimestampRef.current = null;
      }

      // Future: handle telemetry messages here (e.g. motor thrust feedback)
      // if (msg.type === "telemetry") { ... }
    };

    // ── onerror ─────────────────────────────────────────────────────────────
    ws.onerror = () => {
      // onclose will fire after onerror — actual reconnect logic lives there.
      // We don't need to set status here; onclose handles it.
    };

    // ── onclose ─────────────────────────────────────────────────────────────
    ws.onclose = () => {
      stopPingTimer();
      setLatencyMs(null);

      // If the user explicitly requested a disconnect, don't reconnect.
      if (intentionalCloseRef.current) {
        setStatus("disconnected");
        return;
      }

      // Unexpected drop — attempt exponential backoff reconnect.
      const attempt = reconnectAttemptsRef.current;

      if (attempt >= MAX_RECONNECT_ATTEMPTS) {
        // Giving up — show error state so the user knows to act.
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
        createConnection();
      }, delay);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, sendRaw, startPingTimer, stopPingTimer]);
  // Note: createConnection is intentionally excluded from its own deps
  // to avoid an infinite loop — the recursive call is always the latest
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
      wsRef.current?.close();
      wsRef.current = null;
    };
  // Only re-run if token changes (e.g. user navigates between ROVs)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // ── Public API ─────────────────────────────────────────────────────────────

  const sendInstruction = useCallback(
    (instruction: Instruction) => {
      sendRaw({ type: "command", instruction });
    },
    [sendRaw]
  );

  const disconnect = useCallback(() => {
    // 1. Safety: send a stop command before closing
    sendRaw({ type: "command", instruction: "stop" });

    // 2. Mark as intentional so onclose won't try to reconnect
    intentionalCloseRef.current = true;

    // 3. Cancel any pending reconnect
    stopReconnectTimer();

    // 4. Stop ping timer
    stopPingTimer();

    // 5. Close the socket
    wsRef.current?.close();
    wsRef.current = null;

    setStatus("disconnected");
    setLatencyMs(null);
  }, [sendRaw, stopPingTimer, stopReconnectTimer]);

  return { status, latencyMs, sendInstruction, disconnect };
}
