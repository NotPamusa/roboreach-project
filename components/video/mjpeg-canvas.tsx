"use client";

/**
 * components/video/mjpeg-canvas.tsx
 *
 * The MJPEG player for the ROV's onboard ESP32-CAM. The camera pushes one
 * complete JPEG per binary WebSocket message through the relay (see
 * documentation/video/esp32_cam_design.md); the pilot page receives them on
 * the control socket it already holds, and this component paints them onto
 * a canvas. There is no URL and no session to open: whoever subscribes gets
 * whatever the camera is currently sending.
 *
 * Mirrors WhepPlayer's contract so FeedArea can treat both players the same:
 * it renders nothing except the canvas, and reports connecting / playing /
 * failed through onStatusChange for the parent's overlays. "connecting"
 * until the first frame lands, "playing" while frames keep coming, "failed"
 * once they stop for a few seconds (camera off, rebooting, or out of WiFi
 * range). Unlike WHEP there is nothing to retry here: if the camera comes
 * back, its frames simply resume and the status returns to "playing".
 */

import { useEffect, useRef } from "react";
import type { StreamStatus } from "@/components/video/whep-player";
import type { VideoFrameListener } from "@/app/[lang]/pilot/[rovId]/hooks/use-rov-connection";

/**
 * No frame for this long means the camera is gone. The camera targets
 * 12 fps and its relay heartbeat cycle is 5 s, so 3 s is comfortably past
 * "one slow frame" but still reacts before the pilot starts wondering.
 */
const STALE_MS = 3_000;

/** How often the staleness watchdog checks. */
const WATCHDOG_INTERVAL_MS = 1_000;

export function MjpegCanvas({
  subscribe,
  onStatusChange,
}: {
  /** Frame subscription from useROVConnection (subscribeVideoFrame). */
  subscribe: (listener: VideoFrameListener) => () => void;
  /** Tells the parent what to overlay: connecting, playing or failed. */
  onStatusChange: (status: StreamStatus) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Kept in a ref so a new callback identity from the parent never tears
  // down the subscription. Same pattern as WhepPlayer: the ref is refreshed
  // in its own effect (not during render) so the rules of hooks are
  // respected, and onStatusRef.current is only read inside async callbacks
  // that run after commit.
  const onStatusRef = useRef(onStatusChange);
  useEffect(() => {
    onStatusRef.current = onStatusChange;
  });

  useEffect(() => {
    // Stale guard for this effect run, same reason as in WhepPlayer:
    // StrictMode's double mount must not leave a ghost decode loop drawing
    // onto the second run's canvas.
    let cancelled = false;

    // JPEG decode is async (createImageBitmap), and at 12 fps a slow decode
    // could fall behind the network. So only one decode runs at a time and
    // `pending` holds just the newest undecoded frame: latest frame wins,
    // matching the camera's own GRAB_LATEST policy end to end.
    let decoding = false;
    let pending: ArrayBuffer | null = null;

    let lastFrameAt = 0;
    let playing = false;

    onStatusRef.current("connecting");

    const drawFrame = async (buffer: ArrayBuffer) => {
      decoding = true;
      try {
        const bitmap = await createImageBitmap(
          new Blob([buffer], { type: "image/jpeg" })
        );
        if (cancelled) {
          bitmap.close();
          return;
        }
        const canvas = canvasRef.current;
        if (canvas) {
          // Size the backing store to the stream once (and again if the
          // camera ever changes resolution). Resizing clears a canvas, so
          // it must not happen per frame.
          if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
          }
          canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
        }
        bitmap.close();
        if (!playing) {
          playing = true;
          onStatusRef.current("playing");
        }
      } catch {
        // A truncated or corrupt JPEG (dropped mid-frame by the camera's
        // reconnect, for example). Skip it; the next frame repaints.
      } finally {
        decoding = false;
        if (!cancelled && pending) {
          const next = pending;
          pending = null;
          void drawFrame(next);
        }
      }
    };

    const unsubscribe = subscribe((frame) => {
      if (cancelled) return;
      lastFrameAt = performance.now();
      if (decoding) {
        pending = frame;
      } else {
        void drawFrame(frame);
      }
    });

    // Watchdog: frames stopping is the only way to notice the camera died,
    // since there is no session or connection state of its own to observe.
    const watchdog = setInterval(() => {
      if (playing && performance.now() - lastFrameAt > STALE_MS) {
        playing = false;
        onStatusRef.current("failed");
      }
    }, WATCHDOG_INTERVAL_MS);

    return () => {
      cancelled = true;
      pending = null;
      clearInterval(watchdog);
      unsubscribe();
    };
  }, [subscribe]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        // contain, not cover: same reasoning as the WHEP video element. The
        // pilot needs the whole frame, and letterbox bars over the dark
        // feed background look intentional in this design system.
        objectFit: "contain",
        zIndex: 0,
      }}
    />
  );
}
