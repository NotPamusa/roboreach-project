# ROV Control Platform

A real-time web application for university students to pilot hand-built submarines from a web browser.

---

## Overview

Students log in with credentials issued by a teacher, select an available ROV from a lobby, and pilot it live using the web browser's HUD buttons, keyboard, or joystick/game controller. Pool cameras and an onboard ROV camera stream directly to the browser. A teacher admin page handles user management and ROV oversight without requiring developer access.

Non-logged users can't access any groups or teams, or existing rovs, BUT they can access a page to create one rov instance (randomly generated name + normally generated token) related to an anonymous user session cookie in their localStorage, and pilot it just like normal users can.

---

## Hardware

- **ROV** — student-built submarine (made with some plastic tubes and tape) with 3 small motors
- **ESP32** — microcontroller on the ROV, connects to building WiFi, drives motors
- **ESP32-CAM** — separate chip mounted on ROV, streams first-person video
- **Pool cameras** — fixed RTSP cameras around the pool
- **University server** — hosts site, is in a separate location from the pool.

---

## Architecture

```
[Browser]
    │  HTTPS / WSS (all traffic under one domain via reverse proxy)
    ▼
[Reverse Proxy — Caddy or university-managed]
    ├── /          → Next.js app         (port 3000)
    ├── /ws        → WebSocket relay     (port 3001)
    └── /streams   → MediaMTX WebRTC     (port 8889)
    │
    ├── Next.js app        — UI, auth, API routes
    ├── WebSocket relay    — Node.js process, pairs browsers with ESP32s
    └── MediaMTX           — RTSP → WebRTC transcoder for all cameras
    │
    │  WebSocket (outbound from ESP32, connects to /ws)
    ▼
[ESP32 on building WiFi]
    └── 3 motors via PWM
```

All three services are managed by PM2 and sit behind a single reverse proxy so the browser only ever talks to one origin. See the Deployment section for proxy details.

---

## Stack

| Layer | Choice |
|---|---|
| Framework | Next.js (App Router, TypeScript) |
| Auth + Database | Supabase |
| Styling | Tailwind CSS |
| State Management | Zustand |
| WebSocket Relay | Node.js (separate PM2 process) |
| Camera Streaming | MediaMTX → WebRTC |
| Process Management | PM2 |
| Reverse Proxy | Caddy (or university-managed — see Deployment) |

---

## Project Structure

```
/
├── app/                        # Next.js App Router
│   ├── (auth)/login/           # Login page
│   ├── lobby/                  # ROV selection screen
│   ├── pilot/[rovId]/          # Live control interface
│   ├── admin/                  # Teacher dashboard
│   └── api/                    # API routes (user management, etc.)
├── components/
│   ├── ui/                     # Base components (buttons, cards…)
│   ├── joystick/               # Gamepad API + virtual touch fallback
│   ├── video/                  # WebRTC player component
│   └── rov/                    # ROV status cards, lock indicators
├── lib/
│   ├── supabase/               # client.ts + server.ts
│   ├── stores/                 # Zustand stores (connection state, joystick)
│   └── ws/                     # Browser WebSocket client helpers
├── relay/                      # Separate Node process — never imported by Next.js
│   ├── index.ts                # WebSocket server entry point
│   ├── registry.ts             # ROV ↔ user pairing logic
│   └── types.ts                # Shared message types
├── supabase/
│   └── migrations/
├── ecosystem.config.js         # PM2: starts Next.js + relay + MediaMTX
├── Caddyfile                   # Reverse proxy config (if managing SSL ourselves)
└── mediamtx.yml
```

> `relay/` lives alongside the Next.js app for convenience (shared TypeScript types), but PM2 runs it as a completely separate process. It is never imported by Next.js.

---

## Database (Supabase)

**users** — managed by Supabase Auth, extended with roles via profiles

**profiles**

| column | type | notes |
|---|---|---|
| id | uuid | FK → auth.users.id |
| role | enum `('student', 'teacher')` | assigned by teacher at account creation |
| display_name | text | |

**rovs**

| column | type | notes |
|---|---|---|
| id | text | e.g. `'rov-1'` — matches the ID flashed onto each ESP32 |
| name | text | human label, e.g. `'Blue Sub'` |
| locked_by | uuid nullable | FK → profiles.id |
| locked_at | timestamptz | for detecting stale locks |
| online | boolean | set by relay when ESP32 connects/disconnects |
| last_ping | timestamptz | updated by relay on each ESP32 heartbeat |

`online` and `last_ping` are written by the relay process (using the Supabase service role key), not by the browser. Students cannot claim a ROV that is offline.

---

## User Roles

| Role | Capabilities |
|---|---|
| Student | Log in, claim an available ROV, pilot it |
| Teacher | All of the above + manage users, force-release any ROV |

---

## ROV Locking

A ROV can only be controlled by one user at a time. Claiming a ROV sets `locked_by` in the database. The lock releases automatically when the user disconnects from the WebSocket relay. Teachers can force-release any ROV from the admin page.

---

## ESP32 Connection Flow

Each ESP32 has a `rovId` (e.g. `rov-1`) burned in at flash time. This ID must match a row in the `rovs` database table.

```
ESP32 powers on
  → connects to building WiFi
  → opens outbound WebSocket to university server (/ws)
  → sends: { type: "register", role: "rov", rovId: "rov-1" }
  → sends: { type: "ping" } every 5 seconds
  → waits for motor commands

User claims ROV in browser
  → browser WebSocket connects to relay (/ws)
  → sends: { type: "register", role: "user", rovId: "rov-1" }
  → joystick input streams at ~20 Hz as: { type: "cmd", motors: { fwd, lat, vert } }
    (values are floats in [-1, 1], mapped to PWM on the ESP32)

Relay forwards commands to the correct ESP32
ESP32 sets PWM on 3 motors

User disconnects → relay detects → ROV lock released → motors zeroed immediately
ESP32 goes quiet → relay sets online: false in DB after missed pings
```

---

## Camera Streams

MediaMTX runs on the university server and handles two stream types:

- **Pool cameras** — MediaMTX pulls from fixed RTSP sources on startup
- **ESP32-CAM** — pushes its stream to MediaMTX when the ROV powers on

Both are re-served as WebRTC for low-latency (~100–300ms) playback in the browser.

```yaml
# mediamtx.yml (credentials stored in .env, not committed to repo)
paths:
  cirs_cam1:
    source: rtsp://user:<password>@84.88.154.152:12954/Streaming/Channels/102
  cirs_cam2:
    source: rtsp://user:<password>@84.88.154.152:12954/Streaming/Channels/202
  cirs_cam3:
    source: rtsp://user:<password>@84.88.154.152:12954/Streaming/Channels/302
  cirs_cam4:
    source: rtsp://user:<password>@84.88.154.152:12954/Streaming/Channels/402

# Required for browser WebRTC connections
webrtcAdditionalHosts: [yourserver.edu]
allowOrigin: https://yourserver.edu
```

---

## Environment Variables

No port or URL is hardcoded in the application. All service addresses are read from environment variables so that switching from local development to production is a one-line change per variable.

```bash
# Supabase
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

# Internal services (update these for production)
NEXT_PUBLIC_WS_RELAY_URL=ws://localhost:3001
NEXT_PUBLIC_MEDIAMTX_URL=http://localhost:8889
WS_RELAY_PORT=3001

# Camera RTSP credentials (keep out of repo)
CAM_USER=
CAM_PASSWORD=
```

---

## Running Locally

```bash
# Install dependencies
npm install

# Start Supabase locally (optional, or point to cloud project)
npx supabase start

# Run all processes via PM2
pm2 start ecosystem.config.js

# Or run individually for development
npm run dev                      # Next.js on :3000
npx ts-node relay/index.ts       # WebSocket relay on :3001
./mediamtx mediamtx.yml          # MediaMTX on :8889
```

---

## Deployment (University Server)

### What we don't know yet

The university server's existing proxy configuration is not known at time of writing. **Do not install Caddy or Nginx until you have access to the server and can confirm what's already running.** Installing a second proxy can cause port conflicts.

### When you get server access — ask the sysadmin:

1. Is there already a reverse proxy (Nginx, Apache, HAProxy, Traefik…) in front of applications?
2. Is SSL already terminated upstream, or does the application need to handle it?
3. Can we run arbitrary processes on open ports (3000, 3001, 8889), or is there a firewall?
4. Is there an existing mechanism for deploying Node.js apps (systemd, Docker, etc.)?

### Likely scenarios

**A) University already has a reverse proxy**
Update their config to add three routes (or ask the sysadmin to do it). Then update the production `.env` to use the public URLs:
```bash
NEXT_PUBLIC_WS_RELAY_URL=wss://yourserver.edu/ws
NEXT_PUBLIC_MEDIAMTX_URL=https://yourserver.edu/streams
```
No proxy setup needed on our end.

**B) Server is bare (no existing proxy)**
Install Caddy — it handles SSL certificates automatically with no manual certbot setup:
```bash
# Install
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
sudo apt install caddy

# Caddyfile
yourserver.edu {
    handle /ws*      { reverse_proxy localhost:3001 }
    handle /streams* { reverse_proxy localhost:8889 }
    handle           { reverse_proxy localhost:3000 }
}
```
One `caddy reload` and it's live with HTTPS.

**C) SSL is already terminated upstream**
Best case. Just deploy the three processes, confirm ports are reachable, update env vars.

### Process management on the server

```bash
# Start everything
pm2 start ecosystem.config.js

# Persist across reboots
pm2 save
pm2 startup
```

---

## Safety

- If a user disconnects, the relay zeros all motors immediately before releasing the lock
- If an ESP32 stops sending pings, the relay marks it offline and prevents new claims
- Teachers can force-release any ROV from the admin page at any time