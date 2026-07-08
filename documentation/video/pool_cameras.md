# Pool cameras: RTSP to WebRTC pipeline (as built)

The pilot page shows a live feed of the selected pool camera. This document
describes the pipeline as implemented, why each choice was made, and how to
test it without the real cameras.

## Pipeline

```
Hikvision NVR (4 cameras, RTSP H.264 sub-streams)
      |  rtsp://user:pass@84.88.154.152:12954/Streaming/Channels/{102,202,302,402}
      v
MediaMTX (pull source, one path per camera: cirs_cam1..cirs_cam4)
      |  WebRTC (WHEP endpoint at :8889/{path}/whep)
      v
Browser pilot page (WhepPlayer component -> <video>)
```

The cameras already produce H.264, which WebRTC plays natively, so MediaMTX
re-serves the streams without any transcoding. That is what makes this path
genuinely low latency (roughly 150 to 300 ms glass to glass) with zero CPU
cost on the server. This is also why WebRTC was chosen over HLS, which
buffers segments and adds 2 to 6 seconds.

## Code map

- `lib/video/cameras.ts` maps HUD camera ids (cam1..cam4) to MediaMTX path
  names (cirs_cam1..cirs_cam4) and builds WHEP URLs from
  `NEXT_PUBLIC_MEDIAMTX_URL`.
- `lib/video/whep-client.ts` is the hand rolled WHEP session (no npm
  dependency, only RTCPeerConnection and fetch).
- `components/video/whep-player.tsx` owns the React lifecycle: connect on
  mount, retry forever with capped backoff, teardown on unmount, and a
  connecting / playing / failed status callback for the HUD overlay.
- `app/[lang]/pilot/[rovId]/pilot-hud.tsx` mounts one `WhepPlayer` keyed by
  the active camera. Switching cameras remounts the player, which tears the
  old session down and opens a new one. That remount is the entire
  switching implementation.

## The WHEP handshake, as implemented

1. Create an `RTCPeerConnection` with no ICE servers. The browser only ever
   needs to reach the MediaMTX host directly (localhost in dev, the public
   server in production), so local host candidates are enough and no STUN
   round trip happens.
2. Add one receive-only video transceiver. The pool cameras carry no useful
   audio and the video element is muted anyway.
3. Create the offer and wait for ICE gathering to finish (2 second safety
   timeout). MediaMTX expects a complete offer; trickle ICE from readers is
   not reliably supported, and a complete offer means the WHEP PATCH
   mechanism never needs to be implemented. With no STUN configured,
   gathering completes in milliseconds.
4. POST the offer SDP to `{base}/{path}/whep` with content type
   `application/sdp`. MediaMTX answers 201 with its SDP and a relative
   `Location` header identifying the session.
5. Apply the answer. Media flows.
6. Teardown is a DELETE to the Location URL (sent with `keepalive` so it
   survives page navigation) followed by closing the peer connection.

A failed POST (usually 404 when the path has no active source) makes the
player show the no-signal placeholder and retry with exponential backoff,
1 s doubling up to 15 s, forever. A camera or MediaMTX restart therefore
reappears on screen without a page reload.

## Configuration

- `mediamtx.yml` (gitignored, real credentials) defines the four pull paths.
  `mediamtx.example.yml` is the committed template. MediaMTX does not read
  `.env`: the `CAM_USER` / `CAM_PASSWORD` entries there only document what
  must be written into the source URLs by hand.
- `webrtcAdditionalHosts` tells the browser which hosts it may reach media
  on. `localhost` covers same-machine dev. Add the dev machine's LAN IP to
  test from a phone or second laptop, and the server's public hostname or
  IP in production.
- CORS needs no configuration: `webrtcAllowOrigin` defaults to `*`.
- `NEXT_PUBLIC_MEDIAMTX_URL` is the base URL the client appends
  `/{path}/whep` to. It is inlined into the JS bundle at build time, so
  changing it in production requires a rebuild.

## Production caveats

- The page is HTTPS in production, so `NEXT_PUBLIC_MEDIAMTX_URL` must be a
  same-origin HTTPS URL behind the reverse proxy (for example
  `https://yourserver.edu/streams`, with the proxy forwarding `/streams*`
  to port 8889). A plain `http://host:8889` would be blocked as mixed
  content.
- The reverse proxy only carries the WHEP HTTP calls. The media itself
  flows over WebRTC to MediaMTX's ICE port, UDP 8189 by default
  (`webrtcLocalUDPAddress`), which must be reachable through the server's
  firewall. If UDP cannot be opened, MediaMTX has an ICE over TCP fallback
  (`webrtcLocalTCPAddress`).
- If the NVR ever switches a sub-stream to H.265, browsers will connect but
  show a black frame or fail, because browser WebRTC does not decode H.265.
  The fix is to set that channel back to H.264.

## Testing without the real cameras

When the real cameras are unreachable (network maintenance, or connection error), MediaMTX can serve a looping local video file in their
place. This is wired up through two dedicated paths, `test_stream1` and
`test_stream2`, in `mediamtx.yml`.

### How it works

MediaMTX has no built-in file source, so each test path uses `runOnDemand`
to spawn ffmpeg the moment a viewer connects (and stop it a few seconds
after the last viewer leaves). ffmpeg loops the file forever with
`-stream_loop -1` and republishes it as RTSP back into MediaMTX, which then
re-serves it over WebRTC exactly like a camera:

```yaml
test_stream1:
  runOnDemand: >
    ffmpeg -re -stream_loop -1 -i test-media/sample.mp4
    -vf drawbox=w=iw:h=ih:t=18:color=cyan
    -an -c:v libx264 -profile:v baseline -pix_fmt yuv420p
    -preset ultrafast -tune zerolatency -g 30
    -f rtsp rtsp://localhost:$RTSP_PORT/$MTX_PATH
  runOnDemandRestart: yes
```

`test_stream2` is the same with `color=magenta`. Both loop the same clip, so
the coloured border is what tells them apart on screen. The border is a
`drawbox` filter rather than a text label because this project's ffmpeg
build has no `drawtext` (it lacks freetype). Baseline H.264 + yuv420p
guarantees the browser can decode it over WebRTC.

### Setup

1. Put a video file at `test-media/sample.mp4` (any mp4; real pool or
   underwater footage makes the most realistic decode test). The
   `test-media/` folder is gitignored. If you have no clip handy, generate
   a placeholder:
   ```bash
   ffmpeg -f lavfi -i testsrc2=size=1280x720:rate=25 -t 20 \
     -c:v libx264 -pix_fmt yuv420p test-media/sample.mp4
   ```
2. Start MediaMTX from the repo root so the relative path resolves, and so
   ffmpeg is found on PATH:
   ```bash
   ./bin/mediamtx mediamtx.yml
   ```
   The offline `cirs_cam` paths will log pull-retry errors; ignore them.
3. Run the app with `npm run dev`. The pilot page's camera switcher gains two
   extra buttons, T1 and T2, in development only (`lib/video/cameras.ts`
   adds `TEST_CAMERAS` when `NODE_ENV !== "production"`, so they never ship
   to production).

### What to check

Sanity check a stream on MediaMTX's own player page at
`http://localhost:8889/test_stream1`, then open the pilot page and confirm:
T1 plays the looping clip with a cyan border; switching to T2 changes the
border to magenta (proving the switch tears down and rebuilds the session);
switching to a `cirs` camera shows CONNECTING then NO SIGNAL and keeps
retrying (the fallback path); stopping MediaMTX drops the feed to the
placeholder and restarting it recovers within the backoff window.

## Camera selector thumbnails

The camera strip in the pilot HUD (`pilot-hud.tsx`) shows a small live-ish
preview inside each camera button, not just a label. Opening a second WHEP
session per camera just for a thumbnail would mean 4 extra always-on
WebRTC connections, so the pool camera thumbnails instead use periodic
still snapshots pulled independently of MediaMTX:

```
Hikvision NVR (same RTSP sub-streams as above)
      |  ffmpeg -frames:v 1 -vf scale=160:-1 (every 2s, per camera)
      v
relay/pool-thumbnails.ts (standalone PM2 process, in-memory JPEG cache)
      |  GET /{camId}.jpg  (localhost:3002, loopback only)
      v
app/api/pool-cameras/[camId]/thumbnail/route.ts (thin proxy)
      |  GET /api/pool-cameras/{camId}/thumbnail  (polled every ~2s)
      v
components/video/camera-thumbnail.tsx  -->  <img> in the camera button
```

Key points:
- `relay/pool-thumbnails.ts` opens its own short-lived RTSP connection per
  grab (`ffmpeg -rtsp_transport tcp -i <url> -frames:v 1 ...`), independent
  of MediaMTX's own pull. It is NOT configured through `mediamtx.yml`; it
  reads one `POOL_CAM{N}_RTSP_URL` env var per camera (see
  `mediamtx.example.yml` and `documentation/deployment/deployment.md`).
  These are the same NVR channel URLs as the `paths` section of
  `mediamtx.yml`, just duplicated into `.env` since the thumbnail service
  is a separate Node process, not MediaMTX.
- The Next.js route handler never touches ffmpeg or the NVR: it only
  proxies whatever the cache service currently holds in memory, with
  `Cache-Control: no-store` so the browser always re-fetches.
- If the `pool-thumbnails` process is down, the `<img>`'s `onError` falls
  back to the original placeholder camera icon; the main WHEP feed is
  completely unaffected either way.
- The ROV's onboard MJPEG camera needs none of this: its thumbnail reuses
  the exact same JPEG frames already arriving on the relay socket for the
  main view (see `MjpegCanvas` and `CameraThumbnail`'s `RovCameraThumbnail`),
  just drawn onto a smaller canvas at a reduced frame stride.
