# Chat Conversation

> **Historical document.** This is the transcript of the planning conversation that shaped the pilot page before any of it was built. Some files it mentions no longer exist (for example `lib/ws/client.ts`, which evolved into the `use-rov-connection.ts` hook), and every planned phase, including the gamepad support listed as "add last", has since been implemented. Kept as a record of the design process only.

Note: _This is purely the output of the chat conversation and does not contain any raw data, codebase snippets, etc. used to generate the output._

### User Input

I want to start building the @[/Users/psm/Documents/Programes/roboreach/app/[lang]/pilot/[rovId]] pilot page, but have no idea where to begin or how to tackle it, it's a huge task with many complex parts.
@[/Users/psm/Documents/Programes/roboreach/documentation/pilot_HUD/pilot_page.md] @[/Users/psm/Documents/Programes/roboreach/documentation/pilot_HUD/HUD_diagram.png] .

Help me with planning how to BEGIN tackling this, plan it out in general and high level. Do not implement anything, only communicate with me.



### Planner Response

Good. I now have a thorough understanding of the full picture. Let me put together a high-level planning breakdown for you.

---

Okay, I've read through everything — the [pilot_page.md](file:///Users/psm/Documents/Programes/roboreach/documentation/pilot_HUD/pilot_page.md), the [HUD diagram](file:///Users/psm/Documents/Programes/roboreach/documentation/pilot_HUD/HUD_diagram.png), the [communication protocol](file:///Users/psm/Documents/Programes/roboreach/documentation/websockets/communication_protocol.md), the existing [ROVClient](file:///Users/psm/Documents/Programes/roboreach/lib/ws/client.ts), the [relay types](file:///Users/psm/Documents/Programes/roboreach/relay/types.ts), and the current [placeholder page](file:///Users/psm/Documents/Programes/roboreach/app/%5Blang%5D/pilot/%5BrovId%5D/page.tsx). Here's how I'd decompose this beast.

## The Big Picture: 5 Independent Layers

The pilot page looks monolithic in the diagram, but it's actually **5 mostly-independent systems** that happen to live on one screen. The key insight is: **you can build them in isolation and wire them together later.** Almost nothing depends on everything else being ready.

```
┌──────────────────────────────────────────────────┐
│  Layer 1: SHELL (layout, fullscreen chrome)      │  ← Start here
│  ┌────────────────────────┬─────────────────┐    │
│  │  Layer 2: VIDEO FEED   │  Layer 4: MAP   │    │
│  │  (RTSP → browser)      │  (placeholder)  │    │
│  ├────────────────────────┴─────────────────┤    │
│  │  Layer 3: CONTROLS                       │    │
│  │  (buttons, keyboard, gamepad)            │    │
│  └──────────────────────────────────────────┘    │
│  Layer 5: WEBSOCKET CONNECTION (glue layer)      │  ← Wire last
└──────────────────────────────────────────────────┘
```

---

### Layer 1: The Shell (do this first)

**What it is:** The fullscreen layout container — the HUD header bar (ROV name, connection status dot, latency badge, disconnect button), the CSS grid that positions everything, and the bubbles background. This is pure layout, zero interactivity.

**Why first:** Everything else slots _into_ this shell. If you nail the layout and deep-sea aesthetic now, every subsequent piece just drops into a named grid area. The current page already has the server-side ROV fetch and auth check — you keep that, but replace the centered placeholder card with the actual fullscreen grid.

**Key decisions needed:**
- Fixed aspect ratio for the video area, or fluid?
- Mobile layout at all, or landscape-only / desktop-only for now?

---

### Layer 2: Video Feed

**What it is:** An `<video>` / HLS / WebRTC player that consumes the MediaMTX RTSP-to-browser stream. Plus the camera switcher thumbnails at the bottom.

**Why it's independent:** The video player is entirely self-contained — it connects to a MediaMTX URL and renders. It doesn't need WebSocket commands or controls to function. You can build and test it in isolation (just point it at a test stream).

**Key decisions needed:**
- What's the playback protocol? MediaMTX can output HLS, WebRTC, or LL-HLS. You need to decide which one you consume in the browser. WebRTC gives lowest latency but is more complex; HLS is simpler but adds 2–5s delay.
- Are the camera thumbnails live previews (tiny streams) or still snapshots? The diagram says "still frame, not live feed."

**This layer can be deferred** if you don't have MediaMTX running yet. Just put a styled placeholder `<div>` in the grid area that says "POOL CAMERA 1 — No Signal" and move on.

---

### Layer 3: Controls

**What it is:** The direction buttons (left/right/fwd/back/up/down), the STOP button, and the motor thrust indicators. This is the most complex layer because it has **three input modalities**: touch buttons, keyboard, and gamepad.

**Why it's independent:** The controls layer's only output is: _"the user wants to send instruction X."_ It doesn't need to know about video, maps, or even WebSockets. It just fires a callback like `onInstruction("forward")`. The WebSocket layer (Layer 5) will consume that callback later.

**Suggested sub-steps:**
1. **Touch/click buttons first** — Build the UI as dumb buttons that call `onInstruction(...)`. Wire them to `console.log` initially.
2. **Keyboard bindings** — Add `useEffect` with `keydown`/`keyup` listeners. WASD + Space/Shift for up/down is a natural mapping. This is a small, contained addition.
3. **Gamepad API** — The browser has a native [Gamepad API](https://developer.mozilla.org/en-US/docs/Web/API/Gamepad_API). It's poll-based (`navigator.getGamepads()`). This is the most exotic part but it's a completely isolated hook — `useGamepad()` — that you can add last.

**Key decisions needed:**
- Button press = one-shot command, or hold-to-move (continuous sending while held)?  This affects whether you send on `mousedown`/`mouseup` or just on `click`.
- Motor thrust sliders — are they read-only indicators of what the ESP32 reports, or can the user set thrust levels? The diagram shows them as indicators, but the doc mentions "motor thrust control here?"

**This is the layer to build early** even without WebSockets, because you can iterate on the feel and responsiveness locally.

---

### Layer 4: Map

**What it is:** Per the docs, "currently just a still placeholder image." Future: top-view pool diagram with camera positions.

**This is trivial for now** — a placeholder image in a grid area. Don't overthink it. 5 minutes of work. Build it when you build the shell.

---

### Layer 5: WebSocket Connection (the glue)

**What it is:** The browser-side WebSocket client that registers as a `user`, sends `command` messages, and handles connection state (online/offline dot, latency ping, auto-reconnect, safe disconnect with stop command).

**Why last:** This layer _consumes_ the controls (Layer 3 fires instructions → Layer 5 sends them) and _feeds_ the UI (connection state → status dot in Layer 1's header). It depends on Layers 1 and 3 being at least stubbed out. You also need the relay server running to test it.

**You already have** a basic [ROVClient](file:///Users/psm/Documents/Programes/roboreach/lib/ws/client.ts) class. But it needs significant evolution:
- It uses the old `rovId`-based registration (the protocol now uses `token`-only).
- No reconnect logic, no latency tracking, no connection state events.
- It's a class — for React you'll want a `useROVConnection()` hook (or a context provider) that exposes reactive state.

**Key decisions needed:**
- Where does the relay URL come from? Environment variable? Hardcoded for now?
- Reconnect strategy — exponential backoff? Max retries?

---

## Suggested Build Order

| Phase | What | Why |
|-------|------|-----|
| **Phase 1** | Shell + Map placeholder | Get the full HUD layout on screen. Pure CSS/layout. Zero logic. |
| **Phase 2** | Controls (touch buttons only) | Build the button grid, wire to `console.log`. Iterate on feel. |
| **Phase 3** | Controls (keyboard) | Small add-on. WASD keybindings via a hook. |
| **Phase 4** | WebSocket hook | Evolve `ROVClient` into a React hook. Wire controls to it. |
| **Phase 5** | Video feed | Depends on MediaMTX being available. Integrate player when ready. |
| **Phase 6** | Controls (gamepad) | Polish. Gamepad API is niche; add when core loop works. |

Phases 1–3 can be done **entirely without a running relay or camera setup.** You'd have a fully interactive-looking HUD that logs to console. That's a great milestone.

---

## The One Architecture Decision to Make Now

The whole page needs to be a **client component** (or at least the HUD portion does) because of WebSocket connections, keyboard listeners, gamepad polling, and interactive buttons. But the current page is a server component (it does `await supabase` and `await params`).

The cleanest pattern: **keep `page.tsx` as a thin server component** that does the auth check and ROV fetch, then renders a `<PilotHUD rov={rov} lang={lang} dict={dict} />` client component that owns all the interactive state. This is a structural decision worth making before you write any code.

---

Want me to formalize any of this into an implementation plan for a specific phase, or do you want to discuss any of the open questions first?