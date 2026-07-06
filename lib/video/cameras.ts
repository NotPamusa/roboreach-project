/**
 * lib/video/cameras.ts
 *
 * Single source of truth for the pool cameras the pilot page can show.
 * Maps the short HUD camera ids (cam1..cam4, used for UI state and labels)
 * to the MediaMTX path names (cirs_cam1..cirs_cam4, defined in mediamtx.yml)
 * that the WHEP player actually connects to.
 *
 * This list is hardcoded for the CIRS pool today. If RoboReach ever runs at
 * more than one venue, it should move to the database (one row per camera
 * per venue) and be fetched by the pilot page server component.
 */

export const POOL_CAMERAS = [
  { id: "cam1", label: "1", mediamtxPath: "cirs_cam1" },
  { id: "cam2", label: "2", mediamtxPath: "cirs_cam2" },
  { id: "cam3", label: "3", mediamtxPath: "cirs_cam3" },
  { id: "cam4", label: "4", mediamtxPath: "cirs_cam4" },
] as const;

/**
 * Development only mock feeds. MediaMTX serves these by looping a local video
 * file (see the test_stream paths in mediamtx.yml and
 * documentation/video/pool_cameras.md), so the pilot page can be exercised
 * end to end while the real cameras are unreachable.
 */
export const TEST_CAMERAS = [
  { id: "test1", label: "T1", mediamtxPath: "test_stream1" },
  { id: "test2", label: "T2", mediamtxPath: "test_stream2" },
] as const;

export type CameraId =
  | (typeof POOL_CAMERAS)[number]["id"]
  | (typeof TEST_CAMERAS)[number]["id"];

export interface Camera {
  id: CameraId;
  label: string;
  mediamtxPath: string;
}

// The test cameras only appear in development. NODE_ENV is inlined into the
// client bundle by Next at build time, so a production build ships just the
// real pool cameras with no extra env var to manage.
const SHOW_TEST_CAMERAS = process.env.NODE_ENV !== "production";

export const CAMERAS: readonly Camera[] = SHOW_TEST_CAMERAS
  ? [...POOL_CAMERAS, ...TEST_CAMERAS]
  : POOL_CAMERAS;

/**
 * Builds the WHEP endpoint URL for one camera.
 *
 * NEXT_PUBLIC_MEDIAMTX_URL is inlined into the client bundle at build time
 * (same pattern as NEXT_PUBLIC_WS_RELAY_URL in use-rov-connection.ts).
 * Trailing slashes are stripped so both "http://localhost:8889" and a
 * proxied base like "https://server.edu/streams/" produce a valid URL.
 */
export function whepUrlFor(id: CameraId): string {
  const base = (
    process.env.NEXT_PUBLIC_MEDIAMTX_URL ?? "http://localhost:8889"
  ).replace(/\/+$/, "");
  // Search both sets so the URL resolves even for a test camera that is not
  // part of the currently shown CAMERAS list.
  const cam = [...POOL_CAMERAS, ...TEST_CAMERAS].find((c) => c.id === id)!;
  return `${base}/${cam.mediamtxPath}/whep`;
}
