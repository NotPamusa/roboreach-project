"use client";

/**
 * components/video/whep-player.tsx
 *
 * The WebRTC player for the pilot page. Renders a single <video> element
 * filled by a WHEP session (lib/video/whep-client.ts) and keeps it alive:
 * connects on mount, retries forever with capped exponential backoff when
 * the stream fails, and tears everything down on unmount.
 *
 * It renders nothing except the video. All overlays (no signal text,
 * scanlines, badges) belong to the parent so the HUD owns its own look.
 * The parent learns what to show through onStatusChange.
 */

import { useEffect, useRef } from "react";
import { startWhepSession, WhepSession } from "@/lib/video/whep-client";

export type StreamStatus = "connecting" | "playing" | "failed";

// Backoff for reconnect attempts. Unlike the ROV control socket this
// retries forever: a video feed is passive and safe, and a source that
// comes back (camera reboot, MediaMTX restart) should reappear on screen
// without anyone reloading the page.
const RETRY_BASE_MS = 1_000;
const RETRY_MAX_MS = 15_000;

export function WhepPlayer({
  url,
  onStatusChange,
}: {
  /** Full WHEP endpoint for one camera, from whepUrlFor(). */
  url: string;
  /** Tells the parent what to overlay: connecting, playing or failed. */
  onStatusChange: (status: StreamStatus) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // Kept in a ref so a new callback identity from the parent never tears
  // down and rebuilds a healthy stream. Only the url should do that.
  const onStatusRef = useRef(onStatusChange);
  onStatusRef.current = onStatusChange;

  useEffect(() => {
    // cancelled is this effect run's stale guard. React StrictMode mounts
    // twice in dev: the first run's cleanup flips its own flag, so any of
    // its late async results are ignored instead of fighting the second
    // run's session (same ghost problem the ROV socket hook guards against).
    let cancelled = false;
    let session: WhepSession | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const emit = (status: StreamStatus) => {
      if (!cancelled) onStatusRef.current(status);
    };

    // Drops the current session and books the next attempt. Guarded by
    // retryTimer so a burst of failure signals (thrown POST plus a state
    // change) schedules only one retry.
    const scheduleRetry = () => {
      if (cancelled || retryTimer) return;
      emit("failed");
      session?.close();
      session = null;
      const delay = Math.min(RETRY_BASE_MS * 2 ** attempt, RETRY_MAX_MS);
      attempt += 1;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        connect();
      }, delay);
    };

    const connect = async () => {
      emit("connecting");
      try {
        const s = await startWhepSession({
          url,
          onTrack: (stream) => {
            if (!cancelled && videoRef.current) {
              videoRef.current.srcObject = stream;
            }
          },
          onConnectionChange: (state) => {
            if (cancelled) return;
            if (state === "connected") {
              attempt = 0;
              emit("playing");
            } else if (
              state === "failed" ||
              state === "disconnected" ||
              state === "closed"
            ) {
              // disconnected can sometimes self heal in WebRTC, but on a
              // LAN or same host link it almost never does. Rebuilding the
              // session is cheap and simpler than a grace timer.
              scheduleRetry();
            }
          },
        });
        if (cancelled) {
          s.close();
          return;
        }
        session = s;
      } catch {
        // Typical case: the camera path has no active source yet, so the
        // WHEP POST answered 404. Keep trying until it appears.
        scheduleRetry();
      }
    };

    connect();

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      session?.close();
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [url]);

  return (
    <video
      ref={videoRef}
      muted
      autoPlay
      playsInline
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        // contain, not cover: the pilot needs the whole camera frame for
        // situational awareness, and letterbox bars over the dark feed
        // background look intentional in this design system.
        objectFit: "contain",
        zIndex: 0,
      }}
    />
  );
}
