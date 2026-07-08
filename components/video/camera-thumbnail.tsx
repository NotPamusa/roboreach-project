"use client";

/**
 * components/video/camera-thumbnail.tsx
 *
 * Live-ish preview shown inside each camera selector button in the pilot
 * HUD. Renders differently per camera kind:
 *
 *   - "whep" (pool cameras): polls a low-res JPEG still from
 *     /api/pool-cameras/{camId}/thumbnail, refreshed every couple of
 *     seconds. That endpoint is a thin proxy over a standalone service
 *     (relay/pool-thumbnails.ts) which grabs the still from the camera's
 *     RTSP source directly, so this never opens a WHEP/WebRTC session just
 *     for a thumbnail.
 *   - "ws-mjpeg" (the ROV's onboard camera): draws every few frames from
 *     the same subscribeVideoFrame stream MjpegCanvas already uses for the
 *     main feed, onto a small canvas. No extra network cost: the frames are
 *     already arriving on the relay socket regardless of whether anything
 *     is watching them.
 *
 * Either path falls back to the original placeholder icon (a camera glyph)
 * while no preview is available yet, or if the pool thumbnail endpoint
 * fails to load.
 */

import { useEffect, useRef, useState } from "react";
import type { Camera } from "@/lib/video/cameras";
import type { VideoFrameListener } from "@/app/[lang]/pilot/[rovId]/hooks/use-rov-connection";

/** How often the pool camera thumbnail image is refreshed. */
const POOL_THUMB_POLL_MS = 2_000;

/** Draw only every Nth ROV camera frame onto the thumbnail canvas. */
const ROV_THUMB_FRAME_STRIDE = 3;

/** The same placeholder camera glyph shown before any preview is available. */
function PlaceholderIcon({ dim }: { dim: boolean }) {
  return (
    <svg
      width={22}
      height={16}
      viewBox="0 0 22 16"
      fill="none"
      aria-hidden="true"
      style={{ opacity: dim ? 0.2 : 0.5 }}
    >
      <rect x={1} y={1} width={20} height={14} rx={2} stroke="#60a5fa" strokeWidth={1.2} />
      <circle cx={11} cy={8} r={3.5} stroke="#60a5fa" strokeWidth={1} />
    </svg>
  );
}

/** Thumbnail for a pool (WHEP) camera: a polled low-res still. */
function PoolCameraThumbnail({ mediamtxPath, isActive }: { mediamtxPath: string; isActive: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const poll = () => {
      if (cancelled) return;
      // Cache-busting query param: the browser must not reuse a stale image
      // for what is meant to be a refreshing preview.
      setSrc(`/api/pool-cameras/${mediamtxPath}/thumbnail?t=${Date.now()}`);
    };

    poll();
    const interval = setInterval(poll, POOL_THUMB_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [mediamtxPath]);

  if (!src || failed) {
    return <PlaceholderIcon dim={!isActive} />;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- polled thumbnail, not an optimizable static asset
    <img
      src={src}
      alt=""
      aria-hidden="true"
      onError={() => setFailed(true)}
      onLoad={() => setFailed(false)}
      style={{
        width: "100%",
        height: "100%",
        objectFit: "cover",
        opacity: isActive ? 1 : 0.6,
      }}
    />
  );
}

/** Thumbnail for the ROV's onboard MJPEG camera: reuses the live frame stream. */
function RovCameraThumbnail({
  subscribeVideoFrame,
  isActive,
}: {
  subscribeVideoFrame: (listener: VideoFrameListener) => () => void;
  isActive: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hasFrame, setHasFrame] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let decoding = false;
    let frameCount = 0;

    const unsubscribe = subscribeVideoFrame((frame) => {
      if (cancelled || decoding) return;
      // Throttle: only decode every Nth frame, since the thumbnail is small
      // enough that redrawing at the full 10-15fps would be wasted work.
      frameCount += 1;
      if (frameCount % ROV_THUMB_FRAME_STRIDE !== 0) return;

      decoding = true;
      createImageBitmap(new Blob([frame], { type: "image/jpeg" }))
        .then((bitmap) => {
          if (cancelled) {
            bitmap.close();
            return;
          }
          const canvas = canvasRef.current;
          if (canvas) {
            const ctx = canvas.getContext("2d");
            ctx?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            setHasFrame(true);
          }
          bitmap.close();
        })
        .catch(() => {
          // Truncated/corrupt frame: skip it, the next one repaints.
        })
        .finally(() => {
          decoding = false;
        });
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [subscribeVideoFrame]);

  return (
    <>
      <canvas
        ref={canvasRef}
        width={80}
        height={45}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          objectFit: "cover",
          opacity: isActive ? 1 : 0.6,
          display: hasFrame ? "block" : "none",
        }}
      />
      {!hasFrame && <PlaceholderIcon dim={!isActive} />}
    </>
  );
}

export function CameraThumbnail({
  cam,
  isActive,
  subscribeVideoFrame,
}: {
  cam: Camera;
  isActive: boolean;
  /** ROV camera frame subscription, from useROVConnection. Only used by the "ws-mjpeg" camera. */
  subscribeVideoFrame: (listener: VideoFrameListener) => () => void;
}) {
  if (cam.kind === "whep" && cam.mediamtxPath) {
    return <PoolCameraThumbnail mediamtxPath={cam.mediamtxPath} isActive={isActive} />;
  }
  if (cam.kind === "ws-mjpeg") {
    return <RovCameraThumbnail subscribeVideoFrame={subscribeVideoFrame} isActive={isActive} />;
  }
  return <PlaceholderIcon dim={!isActive} />;
}
