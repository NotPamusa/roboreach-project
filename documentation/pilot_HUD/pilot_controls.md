# Pilot controls

This document explains the controls section of the pilot HUD: how a pilot's
input (button press, key, joystick drag, lever pull) turns into wire
messages for the ROV, how the two built-in presets and custom setups are
modeled, and how the "edit your pilot controls" page works.

For the wire format itself (message shapes, the `command` and `axes` message
types, the safety failsafe), see `documentation/ws-communication/protocol.md`.
This document is about what happens **before** a message is built: how the
HUD decides which command string and which axes vector to send.

## 1. The big picture

The controls bar at the bottom of the pilot HUD is driven entirely by one
JSON object called a **controls config**. A config describes:

- what the horizontal drive zone looks like (an on/off button pad, or a
  360° joystick) and what each direction sends,
- what the vertical drive zone looks like (up/down buttons, or a depth
  lever) and what each direction sends.

There are always at least two configs available, **Basic** (the familiar
button pad) and **Advanced** (joystick + lever). A pilot can also create,
save, and share any number of **custom configs** on the "edit your pilot
controls" page. Basic, Advanced, and every custom config are the exact same
shape — the HUD does not treat them differently. Switching between them is
just switching which config object is currently active.

Whichever config is active, and whichever widget the pilot is actually
touching, every input is sent on **both** wire tiers at once:

- a `command` string (edge-triggered: one message when a direction starts,
  one `"stop"` when it ends),
- an `axes` vector (streamed while an analog widget is off-center).

This is deliberate: the ROV's firmware might read `command`, might read
`axes`, might read both. Dual-sending means the pilot can fly the ROV
"well" with a joystick, or "roughly" with a button pad, and the firmware
author doesn't have to pick a side.

## 2. The config model (`lib/controls/config.ts`)

### 2.1 Slots: the six directions

A config always has exactly six **slots**: `forward`, `backward`, `left`,
`right`, `up`, `down`. `forward`/`backward`/`left`/`right` belong to the
**horizontal** zone, `up`/`down` to the **vertical** zone.

Each slot has a fixed, non-editable **physics**: the axes vector it
contributes at full deflection.

| Slot       | Axes contribution | Nautical meaning |
|------------|--------------------|-------------------|
| `forward`  | `x: +1`            | surge forward     |
| `backward` | `x: -1`            | surge backward    |
| `right`    | `yaw: +1`          | turn right        |
| `left`     | `yaw: -1`          | turn left         |
| `up`       | `z: +1`            | rise              |
| `down`     | `z: -1`            | dive              |

This mapping matches the protocol's axis table and the reference firmware
(`AdvancedControl.ino`), which mixes `x`, `z`, and `yaw` — turning is what
`left`/`right` means for a three-motor ROV that cannot strafe. The `y`
(sway/strafe) axis is left neutral by every built-in and custom config; it
exists on the wire for a future vectored-thrust ROV but nothing in the HUD
drives it today.

Slot physics is intentionally **not** part of the editable config. A
student can rename `forward`'s command string to `"endavant"`, but the
slot still means "surge +1" no matter what it's called — that's what lets
a renamed button and a joystick pointing forward agree on what to send.

### 2.2 Bindings: what's actually editable

Each slot carries a **binding**:

```ts
interface ControlBinding {
  label: string;    // text on the button (also used for aria-labels)
  keys: string[];    // KeyboardEvent.key values that drive this slot
  command: string;   // the command string sent on the wire
}
```

These three fields are the entire editable surface of a config. Renaming a
button, rebinding a key, or changing what string goes over the wire are all
edits to a binding — nothing else about a slot can change.

### 2.3 Zones and widgets

```ts
interface ControlsConfig {
  v: 1;
  name: string;
  horizontal: { widget: "pad" | "joystick"; bindings: {...} };
  vertical:   { widget: "buttons" | "lever"; bindings: {...} };
}
```

- **`pad`**: four `ControlButton`s (forward/back/left/right), hold-to-press.
- **`joystick`**: one 360° analog stick; its vertical axis drives `forward`/
  `backward`, its horizontal axis drives `right`/`left` (i.e. it feeds `x`
  and `yaw`).
- **`buttons`**: two `ControlButton`s (up/down), hold-to-press.
- **`lever`**: one vertical analog throttle that holds its position and
  feeds `z`.

A zone's widget choice is orthogonal to its bindings: swapping "pad" for
"joystick" keeps the same labels/keys/commands sitting on the same slots,
it just changes how the pilot interacts with them. The keys keep working
either way, and an analog widget mirrors keyboard (and gamepad) input on
screen — see §3.2 and §3.3.

### 2.4 Built-ins are configs too

`getBuiltinConfigs(dict.pilot)` builds the Basic and Advanced presets as
regular `ControlsConfig` objects: Basic is `{ horizontal: pad, vertical:
buttons }` with the original command strings (`"forward"`, `"up"`, …) and
key bindings (WASD + arrows, Space, Shift); Advanced is the same bindings
with `{ horizontal: joystick, vertical: lever }`. Their labels come from
the dictionary so they follow the page language; custom configs carry
literal text the student typed instead.

### 2.5 Validation

Anything that didn't originate from the HUD itself — a Supabase row, an
imported JSON file, a share-code copy — is untrusted and passed through
`validateControlsConfig()` before use. It enforces: schema version `1`,
non-empty name and commands (length-capped), at most 3 keys per slot, and
**no key bound to two slots** (a later claim on an already-used key is
silently dropped). A config that fails validation is treated as absent;
the page falls back to Basic rather than rendering something broken.

## 3. Reading user input

### 3.1 The shared widgets

The visual controls live in `components/controls/` so both the pilot HUD
and the editor's live preview use the exact same components:

- **`ControlButton`** — hold-to-press: fires `onPress` on
  mousedown/touchstart, `onRelease` on mouseup/touchend/mouseleave. This is
  what makes STOP and the direction buttons "hold to move, release to
  stop" instead of one-shot clicks.
- **`Joystick`** — a draggable knob in a ring, clamped to the unit circle
  (a diagonal drag never exceeds full deflection), springs back to center
  and fires `onRelease` once when let go.
- **`Lever`** — a draggable vertical handle that, unlike the joystick,
  **holds its position** on release (like a real throttle), snapping to
  center only if released very close to it.

All three are plain, config-agnostic React components — they know nothing
about slots or the wire protocol. They just report positions and presses;
the HUD (or the editor) decides what those mean.

### 3.2 The unified emit model

Every input source — a held button, a held key, a joystick drag, a lever
drag — funnels into one small piece of state in `pilot-hud.tsx`:

```
buttonSlotRef   — the single slot currently held by a button or key,
                  or null. Only one at a time (protocol §3.1: the wire
                  carries one command at a time).
analogRef       — the on-screen analog widgets' own drag contribution
                  (joystick's x/yaw, lever's z).
gamepadRef      — the game controller's contribution (fixed mapping, §3.4).
```

`emitState()` sums all three per axis (`button + analog + gamepad`,
clamped to ±1), sends the merged vector as `axes`, and resolves a
"dominant slot": the held button's slot if one is held, otherwise
whichever slot the merged vector is closest to (`dominantSlot()`, dead
zone 0.15). That slot's `command` — from the *active config's* bindings —
is sent only when it changes from the last one sent, keeping `command`
edge-triggered exactly as the protocol requires. A vector inside the dead
zone (or no button held) resolves to no slot, which always sends the
literal `"stop"`.

This is why a renamed command reaches the wire from *every* input path:
button, key, joystick, or gamepad all resolve to a slot, and the slot's
command string is looked up from whichever config is currently active.

**Mirroring input back onto the widgets.** Because the sources simply sum,
`emitState()` also feeds the *external* part of the sum (everything except
the widget's own drag, i.e. `button + gamepad`) back to the on-screen
joystick and lever as `drivenVec` (`{x, yaw}`) and `drivenZ`. The joystick
shows that deflection on its knob whenever it is not being dragged, and the
lever adds `drivenZ` to its held handle position for display. So pressing
`W`, or pushing the controller stick, moves the joystick knob; pressing the
rise key (Space) or the R2 trigger lifts the lever, and the dive key
(Shift) or L2 lowers it — the same live feedback the button pad already
gives, now on the analog widgets too. The mirror is display-only: it never
disturbs the pilot's held lever setting or the widgets' drag math.

### 3.3 Keyboard

`useKeyboardControls` takes a `keyMap: Record<string, ControlSlot>`
built by `buildKeyMap(config)` from the active config's bindings. **Every**
zone contributes its keys, whichever widget it uses: the keyboard is always
a valid way to drive. When a zone shows an analog widget (joystick / lever),
the held key still sends its command *and* the widget mirrors it on screen
(§3.2), so a key and a drag add together through the shared sum rather than
fighting. This means the Advanced preset (and any joystick/lever config) is
fully keyboard-drivable, with the on-screen stick and throttle moving to
match.

The hook does last-pressed-wins reconciliation: it tracks every key
currently held, and on release falls back to the most recently pressed key
that's still held, or to neutral if none remain. Single-character keys are
matched case-insensitively (so Caps Lock doesn't strand a "w" binding).

### 3.4 Gamepad (console controllers)

`useGamepadControls` (`app/[lang]/pilot/[rovId]/hooks/use-gamepad-controls.ts`)
adds support for console game controllers (Xbox, PlayStation, Switch Pro and
anything else the browser Gamepad API recognises), connected by USB or
Bluetooth. No library is involved; it is the plain browser API.

The mapping is fixed and built in, on purpose. Like slot physics, it is not
part of the editable config: a stick pushed forward always means "surge +1"
no matter what the active config renamed its commands to. Because the
gamepad's contribution goes through the same unified emit path as every
other input, the dominant direction still resolves to the *active config's*
command string, so renamed commands work from a controller with no extra
wiring.

Standard-layout mapping:

| Controller input | Effect |
|---|---|
| Left stick horizontal | yaw (turn), proportional |
| Left stick vertical (inverted) | x (surge), proportional |
| R2 / RT trigger | z rise, proportional |
| L2 / LT trigger | z dive, proportional (net z is R2 minus L2) |
| D-pad | digital full-deflection x / yaw |
| B / Circle | emergency STOP, same path as the on-screen STOP button |

Details worth knowing:

- The Gamepad API is poll-only, so while a pad is connected the hook runs a
  `requestAnimationFrame` loop and only reports values that actually
  changed. The wire stays at the protocol's ~10 Hz because `sendAxes` is
  throttled in the connection hook.
- The stick gets a radial dead zone (`AXES_DEAD_ZONE`, 0.15) with
  rescaling, so output ramps smoothly from 0 just outside the dead zone to
  1 at full deflection instead of jumping. Triggers get a small dead zone
  of their own (0.05) because worn triggers can rest slightly depressed.
- Browsers hide gamepads until the user presses something on one (a privacy
  rule), so the pad shows up on its first input. While one is connected the
  controls bar shows a small "gamepad connected" badge.
- Failsafe: when the pad disconnects, the pilot becomes a spectator, or the
  HUD unmounts, one final all-neutral contribution is emitted so a
  deflected stick can never strand a moving ROV.
- Spectators do not get gamepad input, same as keyboard.

### 3.5 STOP is not a slot

The STOP button always exists, on every config, and is never part of the
editable binding set. Pressing it clears `buttonSlotRef` and `analogRef`,
recenters the lever, and unconditionally sends `command: "stop"` plus an
all-neutral `axes` — even if `"stop"` was already the last command sent.
It's the one all-stop that's guaranteed to work regardless of what a
student has renamed everything else to.

### 3.6 Switching configs

Switching the active config (BASIC / ADVANCED / a custom one) always
passes through a clean neutral handoff first: stop command, all-zero axes,
cleared button/analog state, recentered lever. This means a direction held
under one config can never keep driving the ROV after the switch. The
choice is remembered per browser in `localStorage`
(`roboreach.activeControls`), read once after mount (not during SSR, so
hydration never disagrees with the server-rendered markup).

## 4. Editing the controls

The editor lives at `/[lang]/pilot-controls`
(`app/[lang]/(shared)/pilot-controls/`), reachable from the pilot HUD's
CUSTOM ▾ picker. It's under the `(shared)` route group so both guests and
full accounts can use it, same as `/my-rovs`.

### 4.1 You never start from nothing

There's no blank-canvas mode. Every new draft begins as a full copy of
Basic or Advanced ("New from Basic" / "New from Advanced" in the sidebar)
or a duplicate of an existing saved config. From there the student edits:

- **Label** and **command** text per slot (in a text input, live).
- **Keys** per slot: a "+ key" button enters capture mode, and the next
  physical key press becomes a binding (Escape cancels; a key already
  used elsewhere is refused with a message rather than silently stealing
  it).
- **Widget** per zone: a two-segment switch (`BUTTONS`/`JOYSTICK` for
  horizontal, `BUTTONS`/`LEVER` for vertical).

Slot physics and the STOP button are not editable anywhere in this UI —
there's no control that could reach them.

### 4.2 Live preview and the wire console

The editor's preview section renders the **same** `ControlButton`/
`Joystick`/`Lever` components the pilot HUD uses, wired to a private copy
of the exact emit logic described in §3.2 (so what the student sees here
behaves identically to the real HUD). Nothing is sent to a WebSocket;
instead every `command` and `axes` message that *would* be sent is printed
into a small "WHAT THE ROV HEARS" console as its literal JSON. This is
meant to double as a teaching tool: a student renaming `forward` to
`endavant` immediately sees `{"type":"command","action":"endavant"}` appear
when they press the button, which is exactly the string their firmware's
`RoboReach.read()` will return.

### 4.3 Saving, using, sharing

- **Save** validates the draft (`validateControlsConfig`) and either
  updates the saved row it came from or inserts a new one.
- **Use on pilot page** writes the config's id into the same
  `localStorage` key the HUD reads, so it becomes the pilot page's active
  CUSTOM config without needing the HUD open. Only available once a draft
  has been saved (only saved configs have a stable id to remember).
- **Share** calls the `share_control_config` RPC, which mints a short,
  human-typeable code (6 characters, no look-alike glyphs) valid for 7
  days.
- **Import** (by code) calls `import_control_config`, which **copies** the
  shared config into the caller's own account server-side. Sharing is
  always by copy, never a live link: editing the original afterwards never
  changes a classmate's copy, and there's no cross-user database access to
  reason about.
- **Duplicate** does the same copy locally (client-side, no round trip)
  for a student's own configs.
- **Download** / **import a JSON file** round-trip the config as a plain
  `.json` file, for backups or sharing outside the share-code system (e.g.
  over the class's messaging app). An imported file goes through the same
  `validateControlsConfig()` as everything else.

## 5. Database

Migration: `supabase/migrations/008_control_configs.sql`.

**Table `control_configs`**: `id`, `owner_id` (defaults to `auth.uid()`,
so the client never sets it directly), `name`, `config jsonb` (opaque to
the database, capped at 16 KB), `share_code` / `share_code_expires_at`
(nullable — `NULL` means not currently shared), timestamps.

**RLS**: strictly owner-only SELECT/INSERT/UPDATE/DELETE. There is no
policy that ever lets one user read another user's row — sharing never
grants row access, it goes through the two RPCs below instead, following
the same shape as the edition join-code system
(`documentation/database/`).

**`share_control_config(config_id)`**: verifies the caller owns the row,
generates a unique code, stores it with a 7-day expiry, returns the code.
Callable by any authenticated user (including guests) on their own rows.

**`import_control_config(code)`**: looks up the code (case-insensitive),
checks it hasn't expired, caps a single account at 50 saved configs, then
**inserts a fresh row** owned by the caller with the same name and config
blob. Returns the new row's id. The source row is untouched and the copy
has no link back to it.

## 6. File map

| Concern | File |
|---|---|
| Config schema, slot physics, validation, built-ins | `lib/controls/config.ts` |
| Hold-to-press button | `components/controls/control-button.tsx` |
| Analog joystick | `components/controls/joystick.tsx` |
| Analog depth lever | `components/controls/lever.tsx` |
| Keyboard reconciliation | `app/[lang]/pilot/[rovId]/hooks/use-keyboard-controls.ts` |
| Gamepad (console controller) input | `app/[lang]/pilot/[rovId]/hooks/use-gamepad-controls.ts` |
| WebSocket connection (`sendCommand`/`sendAxes`) | `app/[lang]/pilot/[rovId]/hooks/use-rov-connection.ts` |
| Pilot HUD: unified emit, config selector | `app/[lang]/pilot/[rovId]/pilot-hud.tsx` |
| Pilot page: fetches + validates the pilot's saved configs | `app/[lang]/pilot/[rovId]/page.tsx` |
| Controls editor page (server) | `app/[lang]/(shared)/pilot-controls/page.tsx` |
| Controls editor (client, all the interactive logic) | `app/[lang]/(shared)/pilot-controls/controls-editor.tsx` |
| Database schema, RLS, share/import RPCs | `supabase/migrations/008_control_configs.sql` |
| Wire protocol (message shapes, safety failsafe) | `documentation/ws-communication/protocol.md` |
