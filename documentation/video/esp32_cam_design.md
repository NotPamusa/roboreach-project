# ESP32-CAM onboard video: design (implemented)

The ROV carries a second board, an ESP32-CAM (AI-Thinker style, OV2640
sensor), that streams first-person video into the pilot page next to the
four pool cameras. This document records the decided architecture and the
alternatives that were weighed. The chosen path is now implemented across:

- **Firmware:** the RoboReach Arduino library (camera support landed in
  v1.0.2; the library is now at v1.1.0 per `library.properties`)
  (`firmware/RoboReachLIBRARY/RoboReach/`, `RoboReach.beginCamera(...)` and
  the CameraStream example).
- **Relay:** `relay/types.ts` (role `rovCam`, `cam_info`), `relay/registry.ts`
  (camera socket per room, binary fan-out with backpressure, cam_info
  replay), `relay/index.ts` (registration and routing).
- **Browser:** `lib/video/cameras.ts` (camera `kind`, the "ROV" entry),
  `use-rov-connection.ts` (binary frames on the control socket,
  `subscribeVideoFrame`, `camInfo`), `components/video/mjpeg-canvas.tsx`
  (the canvas player), and FeedArea in `pilot-hud.tsx` (picks the player by
  camera kind).

The wire details below are also specced in
`documentation/ws-communication/protocol.md` section 4.7.

## Constraints that shape everything

1. **The OV2640 outputs JPEG frames only.** The classic ESP32 has no H.264
   encoder and nowhere near the CPU to run one in software. Whatever leaves
   the board is MJPEG (a sequence of JPEG stills), full stop. Browser WebRTC
   does not accept MJPEG as a codec, so just using WebRTC from the camera is
   not possible without a transcode somewhere.
2. **The camera can only make outbound connections.** In production the
   server (Next.js, relay, MediaMTX) lives outside the pool WiFi. The
   ESP32-CAM sits behind that WiFi's NAT, possibly with AP client isolation on
   top. Nothing can dial in to it; it must dial out, exactly like the motor
   ESP32 already does with the relay.
3. **Latency matters more than fidelity.** This is a piloting aid. A steady
   500 kbps VGA stream at 200 ms beats a beautiful 720p stream at 600 ms.
4. **Realistic sensor budget:** 640x480 (VGA) at 10 to 15 fps with JPEG
   quality 12 to 15 is the sweet spot, roughly 0.5 to 1.5 Mbps. Higher
   resolutions drop the frame rate sharply.

## DECIDED: MJPEG over the existing WebSocket relay

The camera board connects to the same relay the motor board uses, and the
browser paints the JPEG frames onto a canvas. No new server software, no
transcoding, and the same firewall story as the control link.

```
ESP32-CAM --outbound WS--> relay --binary fan-out--> browser <canvas>
           register as               one JPEG frame
           role "rovCam"             per binary message
```

Expected latency: roughly 150 to 250 ms glass to glass (capture plus one
network hop in, one out). This is lower than any transcoding path.

### Protocol

The wire protocol (documentation/ws-communication/protocol.md) already
reserves the `rovCam` role. The camera board registers exactly like the
motor board, with the same ROV token:

```json
{ "type": "register", "role": "rovCam", "token": "<rov token>", "v": 1 }
```

After `registered`, every **binary** WebSocket message from the rovCam
socket is one complete JPEG frame, no framing header. This works because
there is exactly one camera per room, JPEG is self delimiting, and binary
versus text already distinguishes frames from the JSON control protocol.
Stream metadata stays JSON to match the protocol's flat style, for example
`{ "type": "cam_info", "width": 640, "height": 480 }` sent once after
registering. The camera also sends the usual quiet `heartbeat` so liveness
sweeping works unchanged.

### Relay changes (sketch)

- `relay/types.ts`: `Role` union gains `'rovCam'`.
- `relay/registry.ts`: `Room` gains `rovCam: WebSocket | null` with the same
  supersede-a-ghost logic `registerRov` uses (a reconnecting board replaces
  its stale socket), plus its own lastSeen timestamp for the sweep.
- `relay/index.ts`: binary messages from a rovCam socket are fanned out to
  the room's users with a new `broadcastBinaryToUsers(token, data)`.
- **Backpressure policy, the one subtle part:** before relaying a frame to
  each user, check that socket's `bufferedAmount`. If it is above roughly
  256 KB (a few VGA frames), skip that user for this frame. Latest frame
  wins per viewer: a slow spectator gets a lower frame rate instead of an
  ever-growing queue that turns into seconds of lag for everyone.

### Firmware (sketch)

Lives in the RoboReach Arduino library (`firmware/RoboReachLIBRARY/RoboReach/`),
so a student's camera sketch is just `beginCamera(...)` plus `update()`:

- `esp_camera_init` with the AI-Thinker pin map, `FRAMESIZE_VGA`,
  `jpeg_quality` 12 to 15, 2 frame buffers in PSRAM.
- Same WS client library as the motor board, `WiFi.setSleep(false)` (same
  latency reason as ws_test5), same token from the ROV settings page.
- Loop: `esp_camera_fb_get()`, send the buffer as one binary message,
  return the frame buffer, pace to the target fps. JSON heartbeat when
  quiet.

### Browser (sketch)

- The camera list in `lib/video/cameras.ts` gains a fifth entry
  `{ id: "rov", label: "ROV", kind: "ws-mjpeg" }` and the pool entries get
  `kind: "whep"`, so FeedArea picks the player by kind.
- A small `MjpegCanvas` component in `components/video/` subscribes to
  binary messages from the relay connection, decodes each frame with
  `createImageBitmap(new Blob([data], { type: "image/jpeg" }))` and draws
  it to a canvas styled identically to the WHEP video element.

## ALTERNATIVE (documented, not chosen): push + ffmpeg into MediaMTX

Kept here in equal detail because it becomes the right answer if viewer
counts grow.

```
ESP32-CAM --outbound MJPEG push--> ingest on server --> ffmpeg
                                                          | H.264, RTSP publish
                                                          v
                                   MediaMTX --WHEP--> browser <video>
```

The camera pushes its MJPEG stream outbound to a tiny ingest endpoint on
the server (a long-lived HTTP POST or the same WS path). The ingest pipes
frames into ffmpeg, which transcodes to H.264 and publishes into MediaMTX:

```bash
ffmpeg -f mjpeg -i - \
  -c:v libx264 -preset ultrafast -tune zerolatency -pix_fmt yuv420p \
  -f rtsp rtsp://localhost:8554/rov_cam
```

The browser then plays `rov_cam` through the exact same `WhepPlayer` as the
pool cameras; the HUD change is a one-entry addition to `cameras.ts`.

- **Pros:** one uniform playback path for every camera; MediaMTX handles
  any number of viewers natively; recording and re-serving come for free;
  no relay or binary-protocol changes.
- **Cons:** ffmpeg becomes a supervised dependency (a new PM2 app plus the
  ingest glue); one x264 encode of CPU per active camera; roughly 400 to
  600 ms latency (encoder buffering plus the WebRTC jitter buffer), about
  double the relay path; one more moving part to fail during a workshop.

### Comparison

| | MJPEG over relay (chosen) | ffmpeg into MediaMTX |
|---|---|---|
| Glass-to-glass latency | ~150-250 ms | ~400-600 ms |
| New server dependencies | none | ffmpeg + ingest glue + PM2 app |
| Server CPU | negligible | one x264 encode per camera |
| Many viewers | relay sends each viewer a copy (~1 Mbps each) | scales natively in MediaMTX |
| Code touched | relay + small canvas player | ingest + config, HUD reuses WhepPlayer |
| Failure modes | relay restart drops video and control together | ffmpeg can die independently of everything else |

**Revisit trigger:** if ROV video ever needs many simultaneous spectators
(whole-class viewing) or recording, the relay fan-out cost grows linearly
and the ffmpeg path wins. The firmware is identical either way (JPEG frames
pushed over one outbound connection), so switching later only touches the
server side and one HUD entry.

## REJECTED: RTSP server on the ESP32-CAM

The obvious-sounding option (libraries like Micro-RTSP exist) dies on this
project's topology:

- Browsers cannot play RTSP, so MediaMTX would have to pull from the
  camera. That is an **inbound** connection to the ESP32, which the pool
  WiFi's NAT blocks from the university server, and AP client isolation
  commonly blocks even from the same LAN.
- Even where reachable, those libraries serve RTSP carrying MJPEG, so the
  WebRTC output would still need the ffmpeg transcode. All of the
  alternative's costs, plus a networking dead end, and none of the chosen
  path's latency win.
