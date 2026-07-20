# RoboReach

RoboReach is a web platform for piloting student-built underwater robots (ROVs) live from the browser. Students in a robotics workshop build a small submarine around an ESP32 (or ESP8266), flash it with firmware built on the RoboReach Arduino library, and drive it in a pool through a real-time HUD with live video, telemetry and configurable controls.

The project was developed as a final degree project (PFG) at the University of Girona and runs in production at `roboreach.udg.edu`.

## What it does

- **Pilot HUD**: a fullscreen deep-sea themed cockpit with live video (four pool cameras plus the ROV's onboard camera), direction buttons, keyboard input, an analog joystick and depth lever, game controller support, per-motor thrust calibration, live telemetry readouts and a firmware log console.
- **Configurable controls**: pilots can rebind keys, rename the command strings sent to their firmware (for example "forward" becomes "endavant") and save custom control layouts, which are stored in Supabase and shareable by copy.
- **Workshops (editions)**: teachers create editions, share a join code, and manage members. Students join with the code, form teams, and register shared ROVs.
- **Guest mode**: anyone can try the platform without an account. Guests get a Supabase anonymous session, can create and pilot a personal ROV, and keep everything if they later upgrade to a full account.
- **Live presence**: the relay mirrors each ROV's online and lock state into the database, so lists and status dots update in real time via Supabase Realtime.

## Architecture

Four processes run behind an nginx reverse proxy, so the browser only ever talks to one origin:

```
[Browser]
    |  HTTPS / WSS
    v
[nginx]
    |-- /            -> Next.js app        (port 3000)  UI, auth, API routes
    |-- /ws          -> WebSocket relay    (port 3001)  pairs browsers with ESP32s
    |-- /streams/    -> MediaMTX           (port 8889)  RTSP to WebRTC for pool cameras
    |
    |   (server-side fetch only, no public route)
    \-- pool-thumbnails                    (port 3002)  cached camera stills for the HUD
    ^
    |  WebSocket (outbound from the ROV)
[ESP32 / ESP8266 on WiFi] -- drives the motors
```

- The **relay** (`relay/`) validates each connection's ROV token against Supabase, pairs the pilot's browser with its ESP32, forwards control and telemetry messages, arbitrates who is piloting versus spectating, and fans out the onboard camera's JPEG frames. The wire protocol is specified in [documentation/ws-communication/protocol.md](documentation/ws-communication/protocol.md).
- **MediaMTX** re-serves the pool cameras' RTSP streams as WebRTC (WHEP), which the pilot page plays with sub-second latency.
- The **ROV firmware** is written by students on top of the [RoboReach Arduino library](documentation/ARDUINO_LIBRARY/RoboReachLibrary.md), which hides WiFi, WebSockets, JSON and the safety failsafe behind a Serial-like API.

## Tech stack

| Layer | Choice |
|---|---|
| Web framework | Next.js (App Router, TypeScript) |
| Auth and database | Supabase (Postgres, RLS, Realtime, anonymous sign-in) |
| Styling | Tailwind CSS with a custom deep-sea CSS variable design system |
| WebSocket relay | Node.js + `ws`, run with ts-node |
| Camera streaming | MediaMTX (RTSP to WebRTC), ffmpeg for thumbnails |
| Process management | PM2 |
| Firmware | Arduino (ESP32, ESP32-CAM, ESP8266) |

## Repository layout

```
app/                  Next.js App Router pages, under app/[lang]/ (ca, en, es)
components/           Shared React components (navbar, controls, video players...)
lib/                  Supabase clients, controls config model, camera list, i18n
relay/                The WebSocket relay and the pool-thumbnails service
firmware/             Arduino sketches, the RoboReach library and dev test sketches
supabase/             SQL migrations (applied by hand through the Supabase dashboard)
documentation/        Detailed docs, one folder per topic (start here to go deeper)
public/               Static assets
ecosystem.config.js   PM2 definition for all four processes
proxy.ts              Locale detection, auth guards and routing middleware
```

## Getting started

### Prerequisites

- Node.js and npm
- A Supabase project (schema in `supabase/migrations/`, applied through the dashboard)
- ffmpeg on the PATH (only needed for the pool camera thumbnails)
- The MediaMTX binary in `bin/` (see below)

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

Copy `.env.example` to `.env` and fill in the Supabase keys and service URLs. Note that `NEXT_PUBLIC_*` variables are inlined into the client bundle at build time, so production values must be set before `npm run build`.

### 3. MediaMTX

Download the right executable for your platform into `bin/mediamtx`, and copy `mediamtx.example.yml` to `mediamtx.yml` with your camera sources:

```bash
# Mac (Apple Silicon), for development
curl -L https://github.com/bluenviron/mediamtx/releases/download/v1.19.1/mediamtx_v1.19.1_darwin_arm64.tar.gz | tar -xz -C bin/

# Linux amd64, for the server
curl -L https://github.com/bluenviron/mediamtx/releases/download/v1.19.1/mediamtx_v1.19.1_linux_amd64.tar.gz | tar -xz -C bin/
```

Releases: https://github.com/bluenviron/mediamtx/releases

### 4. Run

Everything at once through PM2:

```bash
npx pm2 start ecosystem.config.js
npx pm2 logs        # tail all processes
```

Or individually during development:

```bash
npm run dev                              # Next.js on :3000
npx pm2 start ws-relay                   # WebSocket relay on :3001
ngrok http 3001                          # Start ngrok tunnel to relay (optional, otherwise need to change .env's "NEXT_PUBLIC_WS_RELAY_URL")
npx pm2 start mediamtx                   # MediaMTX on :8889
npx pm2 start pool-thumbnails            # thumbnail service on :3002 (optional)
```

In development the pilot page also shows two test camera feeds that MediaMTX can serve by looping the videos in `test-media/`, so the whole video path can be exercised without real cameras (see [documentation/video/pool_cameras.md](documentation/video/pool_cameras.md)).

## Languages

The interface is available in Catalan (default), English and Spanish. All routes live under `app/[lang]/` and every user-facing string comes from the dictionaries in `app/[lang]/dictionaries/`.

## Documentation

The `documentation/` folder is organized by topic rather than as one large document:

- [ws-communication/protocol.md](documentation/ws-communication/protocol.md): the authoritative WebSocket protocol spec
- [database/](documentation/database/): schema, RLS policies and application flow
- [pilot_HUD/pilot_controls.md](documentation/pilot_HUD/pilot_controls.md): how pilot input becomes wire messages
- [video/](documentation/video/): the pool camera pipeline and the ESP32-CAM design
- [ARDUINO_LIBRARY/](documentation/ARDUINO_LIBRARY/): the student-facing firmware library
- [deployment/deployment.md](documentation/deployment/deployment.md): the production setup at roboreach.udg.edu
- [design/design-notes.md](documentation/design/design-notes.md): the deep-sea design system rules
