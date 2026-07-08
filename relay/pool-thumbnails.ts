/**
 * relay/pool-thumbnails.ts
 *
 * Standalone service that grabs a low-resolution still from each pool
 * camera's RTSP source on a fixed interval, and serves the latest still per
 * camera over a tiny local HTTP server. This is what feeds the camera
 * selector thumbnails in the pilot HUD (pilot-hud.tsx) without opening a
 * WHEP/WebRTC session per thumbnail.
 *
 * The RTSP sources are the same Hikvision NVR channels MediaMTX already
 * pulls the full-quality WHEP streams from (see documentation/video/
 * pool_cameras.md); this process pulls the same sources independently and
 * only ever asks ffmpeg for a single downscaled frame at a time, so it adds
 * one extra (cheap) connection per camera to the NVR, not per viewer.
 *
 * Run with: npx ts-node relay/pool-thumbnails.ts (PM2 does this via
 * ecosystem.config.js, same pattern as relay/index.ts).
 */

import * as dotenv from 'dotenv';
dotenv.config();

import { spawn } from 'child_process';
import * as http from 'http';
import { POOL_CAMERAS } from '../lib/video/cameras';

/** How often each camera's still is refreshed. */
const GRAB_INTERVAL_MS = 2_000;

/** Width of the generated thumbnail; height follows the source aspect ratio. */
const THUMB_WIDTH = 160;

/** JPEG quality passed to ffmpeg's -q:v (2 best, 31 worst). 5 is plenty for a small thumbnail. */
const JPEG_QUALITY = 5;

const port = process.env.POOL_THUMB_PORT ? parseInt(process.env.POOL_THUMB_PORT) : 3002;

/** One env var per pool camera id, e.g. POOL_CAM1_RTSP_URL. */
function rtspUrlFor(camId: string): string | undefined {
  const envName = `POOL_${camId.toUpperCase()}_RTSP_URL`;
  return process.env[envName];
}

/** Latest grabbed JPEG per camera id, held in memory (no disk I/O). */
const latestStill = new Map<string, Buffer>();

/**
 * Grab a single downscaled frame from one camera's RTSP source. Failures
 * (NVR unreachable, channel down) are logged and simply leave the previous
 * still in place until the next attempt succeeds.
 */
function grabStill(camId: string, rtspUrl: string): void {
  const ffmpeg = spawn('ffmpeg', [
    '-y',
    '-rtsp_transport', 'tcp',
    '-i', rtspUrl,
    '-frames:v', '1',
    '-vf', `scale=${THUMB_WIDTH}:-1`,
    '-q:v', String(JPEG_QUALITY),
    '-f', 'image2',
    'pipe:1',
  ]);

  const chunks: Buffer[] = [];
  ffmpeg.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));

  ffmpeg.stderr.on('data', () => {
    // ffmpeg logs progress/diagnostics to stderr even on success; only the
    // exit code below determines success, so this is intentionally ignored.
  });

  ffmpeg.on('error', (err) => {
    console.error(`[pool-thumbnails] Failed to spawn ffmpeg for ${camId}:`, err.message);
  });

  ffmpeg.on('close', (code) => {
    if (code === 0 && chunks.length > 0) {
      latestStill.set(camId, Buffer.concat(chunks));
    }
    // A non-zero exit (source unreachable, bad credentials) just skips this
    // round; the previous still (if any) keeps serving until it succeeds.
  });
}

/** One grab cycle: fire off an independent ffmpeg grab per configured camera. */
function grabAll(): void {
  for (const cam of POOL_CAMERAS) {
    const rtspUrl = rtspUrlFor(cam.id);
    if (rtspUrl) grabStill(cam.id, rtspUrl);
  }
}

grabAll();
setInterval(grabAll, GRAB_INTERVAL_MS).unref();

// Tiny local HTTP server: GET /{camId}.jpg returns the latest cached still,
// or 404 while none has been grabbed yet. Loopback only, reached by the
// Next.js API route the same way ws-relay and mediamtx are reached by nginx.
const server = http.createServer((req, res) => {
  const match = req.url?.match(/^\/([a-zA-Z0-9_-]+)\.jpg$/);
  const camId = match?.[1];
  const still = camId ? latestStill.get(camId) : undefined;

  if (!still) {
    res.writeHead(404);
    res.end();
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'image/jpeg',
    'Cache-Control': 'no-store',
    'Content-Length': still.length,
  });
  res.end(still);
});

server.listen(port, () => {
  console.log(`[pool-thumbnails] Serving pool camera thumbnails on port ${port}`);
});
