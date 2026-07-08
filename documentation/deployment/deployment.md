# Deployment — roboreach.udg.edu

The site runs as four PM2 processes behind an nginx reverse proxy.
All traffic enters through a single domain (`roboreach.udg.edu`) so the browser never
touches the raw backend ports.

```
[Browser]
    | HTTPS / WSS
    v
[nginx — roboreach.udg.edu]
    |-- /ws        --> WebSocket relay    (localhost:3001)
    |-- /streams/  --> MediaMTX WebRTC   (localhost:8889)
    \-- /          --> Next.js app        (localhost:3000)
                          |
                          | (server-side fetch, never exposed to nginx)
                          v
                    pool-thumbnails       (localhost:3002)
```

The fourth process, `pool-thumbnails` (`relay/pool-thumbnails.ts`), grabs a
low-res still from each pool camera's RTSP source every couple of seconds
and serves it on its own loopback port. It has no nginx route of its own:
the pilot HUD only ever calls the same-origin
`/api/pool-cameras/{camId}/thumbnail` route, which the Next.js app fetches
from `pool-thumbnails` server-side. See
`documentation/video/pool_cameras.md` for how the thumbnail strip works.

---

## Files that need changes before going live

### 1. `.env`

`NEXT_PUBLIC_*` variables are inlined into the client bundle at build time,
so they must be set to the production values **before** running `npm run build`.

Change these two lines:

```bash
# Before (local dev)
NEXT_PUBLIC_WS_RELAY_URL=ws://localhost:3001
NEXT_PUBLIC_MEDIAMTX_URL=http://localhost:8889

# After (production)
NEXT_PUBLIC_WS_RELAY_URL=wss://roboreach.udg.edu/ws
NEXT_PUBLIC_MEDIAMTX_URL=https://roboreach.udg.edu/streams
```

The `wss://` and `https://` schemes are required because an HTTPS page cannot
open plain `ws://` or `http://` connections (browser mixed-content block).

These values are consumed in:
- `app/[lang]/pilot/[rovId]/hooks/use-rov-connection.ts` (line 364) --
  the WebSocket URL for the pilot control link.
- `lib/video/cameras.ts` (line 81) -- the base URL for WHEP camera endpoints.

Also set one RTSP source URL per pool camera, read only by
`relay/pool-thumbnails.ts` (the thumbnail grabber, not MediaMTX):

```bash
POOL_CAM1_RTSP_URL=rtsp://user:<password>@84.88.154.152:12954/Streaming/Channels/102
POOL_CAM2_RTSP_URL=rtsp://user:<password>@84.88.154.152:12954/Streaming/Channels/202
POOL_CAM3_RTSP_URL=rtsp://user:<password>@84.88.154.152:12954/Streaming/Channels/302
POOL_CAM4_RTSP_URL=rtsp://user:<password>@84.88.154.152:12954/Streaming/Channels/402
```

These are the same source URLs as the `paths` section of `mediamtx.yml`
(see `mediamtx.example.yml`), duplicated here because `mediamtx.yml` is
MediaMTX's own config file and is not read by any Node process.

`POOL_THUMB_PORT` (default `3002`) only needs changing if that port is
already in use on the server.

---

### 2. `mediamtx.yml`

MediaMTX embeds ICE candidates for WebRTC. Browsers connecting from the public
internet will not be able to reach `localhost`, so the server's public hostname
must be listed.

Change the last line:

```yaml
# Before
webrtcAdditionalHosts: [localhost]

# After
webrtcAdditionalHosts: [roboreach.udg.edu]
```

---

### 3. Nginx server block (new file on the server -- managed by sysadmin)

The university sysadmin needs to add (or enable) a server block for the site.
SSL certificates are expected to be managed by the university; adjust the
`ssl_certificate` paths to whatever the sysadmin provides.

```nginx
server {
    listen 443 ssl;
    server_name roboreach.udg.edu;

    ssl_certificate     /etc/ssl/certs/roboreach.udg.edu.pem;
    ssl_certificate_key /etc/ssl/private/roboreach.udg.edu.key;

    # WebSocket relay -- must forward Upgrade headers or the connection
    # is downgraded to HTTP and the relay rejects it immediately.
    location /ws {
        proxy_pass         http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header   Upgrade    $http_upgrade;
        proxy_set_header   Connection "upgrade";
        proxy_set_header   Host       $host;
        proxy_set_header   X-Real-IP  $remote_addr;
        # Long timeout so idle pilot connections are not dropped mid-session.
        proxy_read_timeout 86400s;
    }

    # MediaMTX WebRTC (WHEP signalling uses an HTTP POST, but the
    # subsequent media channel upgrades to a WebSocket).
    location /streams/ {
        proxy_pass         http://127.0.0.1:8889/;
        proxy_http_version 1.1;
        proxy_set_header   Upgrade    $http_upgrade;
        proxy_set_header   Connection "upgrade";
        proxy_set_header   Host       $host;
        proxy_set_header   X-Real-IP  $remote_addr;
    }

    # Next.js app -- catch-all, must come last.
    location / {
        proxy_pass         http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header   Host              $host;
        proxy_set_header   X-Real-IP         $remote_addr;
        proxy_set_header   X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;
    }
}

# Redirect bare HTTP to HTTPS.
server {
    listen 80;
    server_name roboreach.udg.edu;
    return 301 https://$host$request_uri;
}
```

> **Note:** The trailing slash on `proxy_pass http://127.0.0.1:8889/;` inside
> `location /streams/` is intentional. nginx strips the `/streams` prefix before
> forwarding so MediaMTX receives paths starting from `/`, matching its internal
> route table (e.g. `/cirs_cam1/whep`).

---

## Firewall requirements (confirm with sysadmin)

| Port | Protocol | Direction | Purpose |
|------|----------|-----------|---------|
| 80 | TCP | Inbound | HTTP (redirected to HTTPS by nginx) |
| 443 | TCP | Inbound | HTTPS / WSS (nginx) |
| 3000 | TCP | Loopback only | Next.js (not exposed externally) |
| 3001 | TCP | Loopback only | WebSocket relay (not exposed externally) |
| 3002 | TCP | Loopback only | Pool camera thumbnail cache (not exposed externally, only Next.js talks to it) |
| 8889 | TCP | Loopback only | MediaMTX HTTP/WHEP signalling (not exposed externally) |
| 8000-8999 | **UDP** | Inbound | MediaMTX WebRTC media (ICE/SRTP) -- **must be open externally** |

The UDP range is the most commonly forgotten item. Without it, WHEP signalling
succeeds but video never arrives.

---

## Deployment steps (on the server)

```bash
# 1. Pull latest code
git pull

# 2. Install dependencies
npm install

# 3. Build with production env vars already set in .env
npm run build

# 4. Start (or restart) all processes
pm2 start ecosystem.config.js   # first time
pm2 reload ecosystem.config.js  # subsequent deploys (zero-downtime reload)

# 5. Persist across reboots (run once after first deploy)
pm2 save
pm2 startup
```

After the build step, the `NEXT_PUBLIC_*` values are frozen inside the `.next/`
bundle. If you ever change them, you must rebuild and redeploy.

---

## What does NOT change

| Component | Reason |
|-----------|--------|
| `proxy.ts` (Next.js middleware) | Reads cookies and headers; works identically behind any reverse proxy |
| `relay/index.ts` | Plain WebSocket server on a port; nginx terminates TLS before it |
| `relay/pool-thumbnails.ts` | Plain HTTP server on a loopback port, only ever reached by the Next.js app |
| `ecosystem.config.js` | PM2 runs the same four processes regardless of what sits in front |
| All app pages and components | No hardcoded URLs; all service addresses flow through env vars |
| Supabase connection | Cloud-hosted; the proxy layer does not touch it |

---

## Questions to confirm with the sysadmin before deploying

1. Is there already an nginx instance running? If so, add a new `server {}` block
   rather than installing a second instance.
2. Who manages SSL certificates -- the university CA, Let's Encrypt via certbot,
   or something else? Adjust the `ssl_certificate` paths accordingly.
3. Are the loopback ports (3000, 3001, 8889) accessible on `127.0.0.1`? They do
   not need to be open externally, but nginx must be able to reach them locally.
4. Is the UDP 8000-8999 range open for inbound traffic? MediaMTX needs it for
   WebRTC media transport.
