/**
 * lib/video/cameras.ts
 *
 * Single source of truth for the cameras the pilot page can show.
 *
 * Two kinds of camera exist, each with its own player:
 *   - "whep":     pool cameras served by MediaMTX over WebRTC (WhepPlayer).
 *                 Their `mediamtxPath` maps the short HUD id (cam1..cam4) to
 *                 the path name defined in mediamtx.yml (cirs_cam1..4).
 *   - "ws-mjpeg": the ROV's onboard ESP32-CAM. Its JPEG frames arrive as
 *                 binary messages on the SAME relay WebSocket the pilot page
 *                 already holds for control, and are painted by MjpegCanvas.
 *                 No URL of its own, hence no mediamtxPath.
 *
 * This list is hardcoded for the CIRS pool today. If RoboReach ever runs at
 * more than one venue, it should move to the database (one row per camera
 * per venue) and be fetched by the pilot page server component.
 */

/** Which player a camera needs. See the header comment. */
export type CameraKind = "whep" | "ws-mjpeg";

export const POOL_CAMERAS = [
  { id: "cam1", label: "1", kind: "whep", mediamtxPath: "cirs_cam1" },
  { id: "cam2", label: "2", kind: "whep", mediamtxPath: "cirs_cam2" },
  { id: "cam3", label: "3", kind: "whep", mediamtxPath: "cirs_cam3" },
  { id: "cam4", label: "4", kind: "whep", mediamtxPath: "cirs_cam4" },
] as const;

/**
 * The ROV's own first-person camera (the onboard ESP32-CAM). Video comes
 * through the relay connection, so it works wherever the control link works.
 */
export const ROV_CAMERA = { id: "rov", label: "ROV", kind: "ws-mjpeg" } as const;

/**
 * Development only mock feeds. MediaMTX serves these by looping a local video
 * file (see the test_stream paths in mediamtx.yml and
 * documentation/video/pool_cameras.md), so the pilot page can be exercised
 * end to end while the real cameras are unreachable.
 */
export const TEST_CAMERAS = [
  { id: "test1", label: "T1", kind: "whep", mediamtxPath: "test_stream1" },
  { id: "test2", label: "T2", kind: "whep", mediamtxPath: "test_stream2" },
] as const;

export type CameraId =
  | (typeof POOL_CAMERAS)[number]["id"]
  | (typeof ROV_CAMERA)["id"]
  | (typeof TEST_CAMERAS)[number]["id"];

export interface Camera {
  id: CameraId;
  label: string;
  kind: CameraKind;
  /** MediaMTX path name. Only present on "whep" cameras. */
  mediamtxPath?: string;
}

// The test cameras only appear in development. NODE_ENV is inlined into the
// client bundle by Next at build time, so a production build ships just the
// real cameras with no extra env var to manage.
const SHOW_TEST_CAMERAS = process.env.NODE_ENV !== "production";

export const CAMERAS: readonly Camera[] = SHOW_TEST_CAMERAS
  ? [...POOL_CAMERAS, ROV_CAMERA, ...TEST_CAMERAS]
  : [...POOL_CAMERAS, ROV_CAMERA];

/**
 * Builds the WHEP endpoint URL for one camera. Only meaningful for "whep"
 * cameras; the caller picks the player by `kind` and never asks for the
 * ROV camera's URL (it has none, its frames ride the relay socket).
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
