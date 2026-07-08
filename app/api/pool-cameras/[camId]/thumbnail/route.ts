/**
 * app/api/pool-cameras/[camId]/thumbnail/route.ts
 *
 * Thin proxy for one pool camera's cached thumbnail still, fetched from the
 * pool-thumbnails standalone service (relay/pool-thumbnails.ts), which
 * grabs a downscaled frame from the camera's RTSP source every couple of
 * seconds. This route never talks to ffmpeg or the NVR itself; it only
 * relays whatever the cache service currently holds.
 *
 * GET handlers are dynamic (not cached) by default in this Next.js version,
 * so no extra route segment config is needed to keep this from being
 * statically cached: every request reaches the cache service fresh.
 */

import { NextResponse } from "next/server";
import { POOL_CAMERAS } from "@/lib/video/cameras";

const POOL_THUMB_PORT = process.env.POOL_THUMB_PORT ?? "3002";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ camId: string }> }
) {
  const { camId } = await params;

  // Only accept ids we know about; never forward an arbitrary path segment
  // to the internal service.
  const cam = POOL_CAMERAS.find((c) => c.id === camId);
  if (!cam) {
    return NextResponse.json({ error: "Unknown camera" }, { status: 404 });
  }

  try {
    const upstream = await fetch(
      `http://localhost:${POOL_THUMB_PORT}/${cam.id}.jpg`,
      { cache: "no-store" }
    );

    if (!upstream.ok || !upstream.body) {
      // No still grabbed yet (service just started, or the camera source is
      // down). The frontend falls back to the placeholder icon on this.
      return NextResponse.json({ error: "No thumbnail available" }, { status: 404 });
    }

    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    // The pool-thumbnails service isn't reachable (not started in dev, or
    // down in production). Same soft failure as above.
    return NextResponse.json({ error: "Thumbnail service unavailable" }, { status: 503 });
  }
}
