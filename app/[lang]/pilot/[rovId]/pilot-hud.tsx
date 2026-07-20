/**
 * app/[lang]/pilot/[rovId]/pilot-hud.tsx
 *
 * The main interactive HUD for the pilot page. This is a Client Component —
 * it owns all interactive state (active action, active camera, etc.).
 *
 * Architecture:
 *   page.tsx  (Server Component)
 *     └─ PilotHUD  (Client Component — this file)
 *           ├─ HudHeader          — ROV name, link indicators, latency, disconnect
 *           ├─ FeedArea           — feed + camera strip + telemetry + thrust overlays
 *           └─ ControlsSection    — drive controls + stop + config selector
 *
 * Drive controls come in two presets the pilot can toggle between: Basic
 * (on/off directional buttons plus WASD) and Advanced (analog joystick and
 * depth lever, in controls/). Every input is mirrored onto both protocol
 * tiers (command and axes, translated by controls/control-mapping.ts), so
 * the ROV responds no matter which tier its firmware reads.
 *
 * Wire protocol: documentation/ws-communication/protocol.md. The HUD talks to
 * the relay through useROVConnection and shows two honest link indicators:
 * RELAY (browser to relay socket) and SUB (relay's rov_status plus fresh
 * end-to-end pongs). Latency is the full browser ↔ ROV round trip.
 *
 * Video: the feed is a live WebRTC (WHEP) stream of the selected pool camera
 * served by MediaMTX (see documentation/video/pool_cameras.md), or the ROV's
 * onboard camera whose JPEG frames arrive on the relay socket.
 *
 * Input sources: on-screen buttons and widgets, keyboard
 * (use-keyboard-controls) and game controllers (use-gamepad-controls), all
 * merged through one emit path so they can be used interchangeably.
 */

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import type { Dictionary } from "../../dictionaries";
import { CAMERAS, type CameraId, whepUrlFor } from "@/lib/video/cameras";
import { CameraThumbnail } from "@/components/video/camera-thumbnail";
// Type-only import (erased at compile time, no runtime cost). The runtime
// component is loaded lazily just below.
import type { StreamStatus } from "@/components/video/whep-player";

// The two live-feed players are WebRTC / canvas components that only do
// meaningful work once mounted in the browser, so we load them lazily and
// skip SSR (ssr: false). This keeps their code out of the pilot route's
// initial JS bundle until the HUD actually mounts and picks a camera.
const WhepPlayer = dynamic(
  () => import("@/components/video/whep-player").then((m) => m.WhepPlayer),
  { ssr: false }
);
const MjpegCanvas = dynamic(
  () => import("@/components/video/mjpeg-canvas").then((m) => m.MjpegCanvas),
  { ssr: false }
);
import { useKeyboardControls } from "./hooks/use-keyboard-controls";
import {
  useGamepadControls,
  type GamepadAxes,
} from "./hooks/use-gamepad-controls";
import {
  useROVConnection,
  type ConnectionStatus,
  type LogLine,
  type TelemetryReading,
  type VideoFrameListener,
} from "./hooks/use-rov-connection";
import { Joystick } from "@/components/controls/joystick";
import { Lever } from "@/components/controls/lever";
import { ControlButton } from "@/components/controls/control-button";
import {
  ACTIVE_CONFIG_STORAGE_KEY,
  type ActiveConfigId,
  type Axes,
  bindingFor,
  buildKeyMap,
  commandForSlot,
  type ControlsConfig,
  type ControlSlot,
  dominantSlot,
  getBuiltinConfigs,
  NEUTRAL_AXES,
  type SavedControlsConfig,
  slotAxes,
} from "@/lib/controls/config";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Rov {
  id: string;
  name: string;
  /** API token used to authenticate with the relay server. */
  token: string;
}

interface PilotHUDProps {
  rov: Rov;
  lang: string;
  dict: Dictionary; // Full dictionary; only dict.pilot.* keys are used here
  /**
   * The pilot's saved custom control configs, fetched (and validated)
   * server-side by page.tsx. Empty for pilots who never made one.
   */
  customConfigs: SavedControlsConfig[];
  /** Where the disconnect button returns the user to. The server resolves
   *  this from the ?from param, falling back to the personal my-rovs list. */
  backHref: string;
}

// Camera definitions (ids, labels and MediaMTX paths) live in
// lib/video/cameras.ts so the player and the HUD share one list.

// ─── Control configs ──────────────────────────────────────────────────────────
//
// The controls bar renders whatever the active controls config describes:
// the built-in Basic (button pad) and Advanced (joystick + depth lever)
// presets, or a custom setup saved in Supabase and made in the controls
// editor. The config model, its validation, and the helpers that keep the
// two wire tiers in sync live in lib/controls/config.ts. Whichever config is
// active, every input is sent on BOTH protocol tiers: buttons send their
// command string plus the equivalent axes vector, and analog widgets stream
// axes plus the closest command whenever it changes.

// ─── Motor thrust calibration ─────────────────────────────────────────────────

/** Motor ids known to the default firmware. */
type MotorId = "A" | "B" | "C";

/** Per-motor maximum-thrust caps (0 to 1), one entry per motor. */
type MotorLimits = Record<MotorId, number>;

/**
 * Initial calibration caps: every motor at full power (1.0), the protocol
 * default (section 3.3). The pilot lowers a motor here to balance a sub that
 * swerves because one thruster is stronger than another.
 */
const DEFAULT_MOTOR_LIMITS: MotorLimits = { A: 1, B: 1, C: 1 };

// ─── Sub-components ───────────────────────────────────────────────────────────

/** Visual tone of a link indicator dot. */
type DotTone = "ok" | "warn" | "bad" | "dim";

/** Small status dot used by the link indicators in the header. */
function StatusDot({
  tone,
  pulse,
  label,
}: {
  tone: DotTone;
  pulse: boolean;
  label: string;
}) {
  const color =
    tone === "ok"
      ? "var(--d-green-bright)"
      : tone === "warn"
      ? "var(--d-amber-bright)"
      : tone === "bad"
      ? "var(--d-red-bright)"
      : "var(--d-text-dim)";

  return (
    <span
      aria-label={label}
      style={{
        display: "inline-block",
        width: 8,
        height: 8,
        borderRadius: "50%",
        background: color,
        boxShadow: tone === "dim" ? undefined : `0 0 6px ${color}`,
        animation: pulse ? "hud-pulse 1.4s ease-in-out infinite" : "none",
        flexShrink: 0,
        transition: "background 0.3s, box-shadow 0.3s",
      }}
    />
  );
}

/** A tracked-uppercase label plus a status dot, e.g. "RELAY ●". */
function LinkIndicator({
  text,
  tone,
  pulse,
  title,
  ariaLabel,
}: {
  text: string;
  tone: DotTone;
  pulse: boolean;
  title?: string;
  ariaLabel: string;
}) {
  return (
    <span
      title={title}
      style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
    >
      <span
        style={{
          fontSize: 9,
          fontWeight: 500,
          letterSpacing: "0.12em",
          textTransform: "uppercase",
          color: "var(--d-text-dim)",
        }}
      >
        {text}
      </span>
      <StatusDot tone={tone} pulse={pulse} label={ariaLabel} />
    </span>
  );
}

/** Top strip: ROV name, link indicators, latency badge, disconnect button. */
function HudHeader({
  rovName,
  status,
  latencyMs,
  rovOnline,
  isSpectator,
  dict,
  onDisconnect,
}: {
  rovName: string;
  status: ConnectionStatus;
  latencyMs: number | null;
  rovOnline: boolean | null;
  isSpectator: boolean;
  dict: Dictionary;
  onDisconnect: () => void;
}) {
  // RELAY: the state of our own socket to the relay server.
  const relayTone: DotTone =
    status === "connected"
      ? "ok"
      : status === "connecting"
      ? "warn"
      : status === "error"
      ? "bad"
      : "dim";

  // SUB: whether the actual submarine is reachable. rov_status is the
  // relay's word; a fresh pong (latencyMs not null) proves the full path.
  const subTone: DotTone =
    rovOnline === true && latencyMs !== null
      ? "ok"
      : rovOnline === true
      ? "warn" // relay says online but pongs aren't coming back (yet)
      : rovOnline === false
      ? "bad"
      : "dim"; // unknown until the relay tells us

  return (
    <header
      className="hud-header"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "0 16px",
        height: 44,
        background: "var(--d-surface)",
        borderBottom: "0.5px solid var(--d-border)",
        flexShrink: 0,
        zIndex: 20,
      }}
    >
      {/* Left: ROV name + role labels */}
      <span
        className="font-medium text-sm tracking-wide"
        style={{ color: "var(--d-text)" }}
      >
        {rovName}
      </span>
      <span
        className="text-[10px] uppercase tracking-[0.12em]"
        style={{ color: "var(--d-text-dim)" }}
      >
        {dict.pilot.piloting}
      </span>

      {/* Spectator chip: another browser holds the controls */}
      {isSpectator && (
        <span
          title={dict.pilot.spectatorHint}
          style={{
            fontSize: 9,
            fontWeight: 500,
            letterSpacing: "0.1em",
            textTransform: "uppercase",
            color: "var(--d-amber-bright)",
            background: "rgba(212,146,10,0.12)",
            border: "0.5px solid rgba(212,146,10,0.25)",
            borderRadius: 99,
            padding: "2px 8px",
          }}
        >
          {dict.pilot.spectator}
        </span>
      )}

      {/* Spacer */}
      <div style={{ flex: 1 }} />

      {/* Right: link indicators + latency badge */}
      <LinkIndicator
        text={dict.pilot.relayLink}
        tone={relayTone}
        pulse={status === "connected" || status === "connecting"}
        ariaLabel={`relay link ${status}`}
      />
      <LinkIndicator
        text={dict.pilot.subLink}
        tone={subTone}
        pulse={subTone === "ok"}
        title={rovOnline === false ? dict.pilot.rovOffline : undefined}
        ariaLabel={
          rovOnline === false
            ? dict.pilot.rovOffline
            : `sub link ${subTone === "ok" ? "live" : subTone === "warn" ? "no response" : "unknown"}`
        }
      />

      {/* Latency badge: full browser ↔ ROV round trip, colour-coded */}
      <span
        aria-label="latency"
        style={{
          fontFamily: "var(--font-mono, monospace)",
          fontSize: 11,
          // Colour thresholds: green <80ms, amber <180ms, red ≥180ms
          color:
            latencyMs === null
              ? "var(--d-text-dim)"
              : latencyMs < 80
              ? "var(--d-green-bright)"
              : latencyMs < 180
              ? "var(--d-amber-bright)"
              : "var(--d-red-bright)",
          letterSpacing: "0.04em",
          background: "var(--d-card)",
          border: "0.5px solid var(--d-border)",
          borderRadius: 4,
          padding: "2px 7px",
          transition: "color 0.4s",
        }}
      >
        {latencyMs !== null ? `${latencyMs}ms` : "— ms"}
      </span>

      {/* Disconnect button */}
      <button
        id="pilot-disconnect-btn"
        onClick={onDisconnect}
        aria-label={dict.pilot.disconnect}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 5,
          padding: "4px 12px",
          borderRadius: 6,
          fontSize: 11,
          fontWeight: 500,
          cursor: "pointer",
          background: "rgba(139,32,32,0.25)",
          border: "0.5px solid var(--d-red-bright)",
          color: "#f87171",
          transition: "background 0.15s",
        }}
        onMouseEnter={(e) =>
          ((e.currentTarget as HTMLButtonElement).style.background =
            "rgba(139,32,32,0.45)")
        }
        onMouseLeave={(e) =>
          ((e.currentTarget as HTMLButtonElement).style.background =
            "rgba(139,32,32,0.25)")
        }
      >
        {dict.pilot.disconnect}
      </button>
    </header>
  );
}

/**
 * Telemetry + console overlay panel (top-right of the feed).
 *
 * Telemetry is informational only (protocol section 4.1): whatever named
 * readings the firmware sends show up here as chips, and log lines appear
 * in a small console so students can debug their ROV without a USB cable.
 */
function TelemetryPanel({
  telemetry,
  logs,
  dict,
}: {
  telemetry: Record<string, TelemetryReading>;
  logs: LogLine[];
  dict: Dictionary;
}) {
  const names = Object.keys(telemetry).sort();
  const recentLogs = logs.slice(-5);

  const sectionLabel: React.CSSProperties = {
    fontSize: 9,
    fontWeight: 500,
    letterSpacing: "0.12em",
    textTransform: "uppercase",
    color: "var(--d-text-dim)",
  };

  return (
    <div
      aria-label={dict.pilot.telemetryLabel}
      style={{
        position: "absolute",
        top: 10,
        right: 12,
        zIndex: 10,
        display: "flex",
        flexDirection: "column",
        gap: 6,
        padding: "8px 10px",
        background: "rgba(8,15,28,0.72)",
        backdropFilter: "blur(8px)",
        WebkitBackdropFilter: "blur(8px)",
        borderRadius: 8,
        border: "0.5px solid var(--d-border)",
        minWidth: 150,
        maxWidth: 240,
      }}
    >
      {/* Telemetry readings, one chip per name */}
      <div style={sectionLabel}>{dict.pilot.telemetryLabel}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px" }}>
        {names.length === 0 ? (
          <span style={{ fontSize: 10, color: "var(--d-text-dim)" }}>—</span>
        ) : (
          names.map((name) => (
            <span
              key={name}
              style={{ display: "inline-flex", alignItems: "baseline", gap: 5 }}
            >
              <span
                style={{
                  fontSize: 8,
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  color: "var(--d-text-dim)",
                }}
              >
                {name}
              </span>
              <span
                style={{
                  fontFamily: "var(--font-mono, monospace)",
                  fontSize: 11,
                  color: "var(--d-text)",
                }}
              >
                {telemetry[name].value}
              </span>
            </span>
          ))
        )}
      </div>

      {/* Divider */}
      <div style={{ height: 0.5, background: "var(--d-border)" }} />

      {/* Firmware console: the last few log lines, newest at the bottom */}
      <div style={sectionLabel}>{dict.pilot.consoleLabel}</div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 2,
          fontFamily: "var(--font-mono, monospace)",
          fontSize: 10,
          color: "var(--d-text-muted)",
          overflow: "hidden",
        }}
      >
        {recentLogs.length === 0 ? (
          <span style={{ color: "var(--d-text-dim)" }}>—</span>
        ) : (
          recentLogs.map((line, i) => (
            <span
              key={`${line.at}-${i}`}
              style={{
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              &gt; {line.text}
            </span>
          ))
        )}
      </div>
    </div>
  );
}

/**
 * FeedArea — the main middle section of the HUD.
 *
 * Layout strategy (matches the HUD diagram):
 *   - The live video feed fills the entire available area (position: absolute; inset: 0).
 *   - The camera thumbnail strip is an overlay panel at the bottom-left.
 *   - The motor calibration (max thrust) panel is an overlay at the
 *     bottom-right, where the pool map used to be (the map is commented
 *     out below as future stuff).
 *   - The telemetry + console panel is an overlay at the top-right.
 *
 * This means the feed is always maximised — nothing sits alongside it in a flex row.
 * The feed itself is live video of the selected camera, played by whichever
 * player its kind needs: WhepPlayer (WebRTC) for the pool cameras, or
 * MjpegCanvas for the ROV's onboard camera, whose JPEG frames arrive on the
 * relay socket. While it is connecting or down, the no-signal placeholder shows.
 */
function FeedArea({
  activeCamera,
  onSelectCamera,
  telemetry,
  logs,
  subscribeVideoFrame,
  errorText,
  motorLimits,
  onMotorLimitChange,
  controlsDisabled,
  dict,
}: {
  activeCamera: CameraId;
  onSelectCamera: (id: CameraId) => void;
  telemetry: Record<string, TelemetryReading>;
  logs: LogLine[];
  /** ROV camera frame subscription, from useROVConnection. */
  subscribeVideoFrame: (listener: VideoFrameListener) => () => void;
  /** Fatal connection error to display over the feed, or null. */
  errorText: string | null;
  /** Current max-thrust cap per motor (0 to 1), drives the slider fills. */
  motorLimits: MotorLimits;
  /** Called when a calibration slider moves; sends the motor_limit message. */
  onMotorLimitChange: (motor: MotorId, limit: number) => void;
  /** True while spectating: the calibration sliders are shown but inert. */
  controlsDisabled: boolean;
  dict: Dictionary;
}) {
  const activeCam = CAMERAS.find((c) => c.id === activeCamera)!;

  // Reported by the player: drives the placeholder overlay. Every camera
  // switch remounts the player, which immediately reports "connecting".
  const [streamStatus, setStreamStatus] = useState<StreamStatus>("connecting");

  return (
    /* Positioning context for all overlay panels */
    <div
      style={{
        flex: 1,
        minHeight: 0,
        position: "relative",
      }}
    >
      {/* ── Main feed (fills the entire area) ──────────────────────────── */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: "#040d18",
          overflow: "hidden",
        }}
        aria-label={
          streamStatus === "playing"
            ? `${dict.pilot.cameraLabel} ${activeCam.label}`
            : `${dict.pilot.cameraLabel} ${activeCam.label} — ${
                streamStatus === "connecting"
                  ? dict.pilot.streamConnecting
                  : dict.pilot.noSignal
              }`
        }
      >
        {/* Live feed (zIndex 0, under every overlay), picked by camera kind.
            The key forces a full remount on camera switch: unmount tears the
            old player down (WHEP session or frame subscription), mount opens
            a fresh one. That remount IS the whole switching implementation. */}
        {activeCam.kind === "whep" ? (
          <WhepPlayer
            key={activeCamera}
            url={whepUrlFor(activeCamera)}
            onStatusChange={setStreamStatus}
          />
        ) : (
          <MjpegCanvas
            key={activeCamera}
            subscribe={subscribeVideoFrame}
            onStatusChange={setStreamStatus}
          />
        )}

        {/* Subtle scanline overlay — keeps the "instrument readout" feel */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            backgroundImage:
              "repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(0,0,0,0.06) 2px, rgba(0,0,0,0.06) 4px)",
            pointerEvents: "none",
            zIndex: 1,
          }}
        />

        {/* Placeholder (centred) — only while the stream is not playing.
            "connecting" means a WHEP session is being negotiated (or retried
            after a failure); "failed" means the camera source is down. */}
        {streamStatus !== "playing" && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 12,
            }}
          >
            <svg
              width={56}
              height={42}
              viewBox="0 0 56 42"
              fill="none"
              aria-hidden="true"
              style={{ opacity: 0.15 }}
            >
              <rect x={4} y={6} width={48} height={30} rx={5} stroke="#60a5fa" strokeWidth={1.5} />
              <circle cx={28} cy={21} r={7} stroke="#60a5fa" strokeWidth={1.2} />
              <circle cx={28} cy={21} r={2.5} fill="#60a5fa" fillOpacity={0.4} />
              <rect x={42} y={11} width={7} height={5} rx={2} fill="#60a5fa" fillOpacity={0.3} />
            </svg>
            <span
              style={{
                fontSize: 10,
                fontWeight: 500,
                letterSpacing: "0.16em",
                color: "var(--d-text-dim)",
                textTransform: "uppercase",
              }}
            >
              {streamStatus === "connecting"
                ? dict.pilot.streamConnecting
                : dict.pilot.noSignal}
            </span>
          </div>
        )}

        {/* Top-left: active camera badge */}
        <div
          style={{
            position: "absolute",
            top: 10,
            left: 12,
            zIndex: 2,
            fontSize: 9,
            color: "var(--d-text-dim)",
            background: "rgba(4,13,24,0.7)",
            backdropFilter: "blur(4px)",
            WebkitBackdropFilter: "blur(4px)",
            padding: "3px 8px",
            borderRadius: 4,
            letterSpacing: "0.1em",
            textTransform: "uppercase",
            border: "0.5px solid var(--d-border)",
          }}
        >
          {dict.pilot.cameraLabel} {activeCam.label}
        </div>
      </div>

      {/* ── Fatal error banner — centred over everything ─────────────────── */}
      {errorText && (
        <div
          role="alert"
          style={{
            position: "absolute",
            top: "38%",
            left: "50%",
            transform: "translate(-50%, -50%)",
            zIndex: 30,
            padding: "10px 18px",
            background: "rgba(139,32,32,0.35)",
            backdropFilter: "blur(8px)",
            WebkitBackdropFilter: "blur(8px)",
            border: "0.5px solid var(--d-red-bright)",
            borderRadius: 8,
            color: "#f87171",
            fontSize: 12,
            fontWeight: 500,
            letterSpacing: "0.04em",
            maxWidth: "80%",
            textAlign: "center",
          }}
        >
          {errorText}
        </div>
      )}

      {/* ── Telemetry + console panel — overlaid top-right ───────────────── */}
      <TelemetryPanel telemetry={telemetry} logs={logs} dict={dict} />

      {/* ── Camera thumbnail strip — overlaid bottom-left ───────────────── */}
      <div
        role="group"
        aria-label="Camera selector"
        style={{
          position: "absolute",
          bottom: 12,
          left: 12,
          zIndex: 10,
          display: "flex",
          gap: 6,
          padding: "6px 8px",
          background: "rgba(8,15,28,0.72)",
          backdropFilter: "blur(8px)",
          WebkitBackdropFilter: "blur(8px)",
          borderRadius: 8,
          border: "0.5px solid var(--d-border)",
        }}
      >
        {CAMERAS.map((cam) => {
          const isActive = cam.id === activeCamera;
          return (
            <button
              key={cam.id}
              id={`pilot-cam-${cam.id}`}
              aria-label={`${dict.pilot.cameraLabel} ${cam.label}`}
              aria-pressed={isActive}
              onClick={() => onSelectCamera(cam.id)}
              style={{
                width: 80,
                aspectRatio: "16/9",
                background: "#040d18",
                border: `0.5px solid ${
                  isActive ? "var(--d-blue-bright)" : "var(--d-border)"
                }`,
                borderRadius: 4,
                position: "relative",
                cursor: "pointer",
                overflow: "hidden",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: 0,
                transition: "border-color 0.15s, box-shadow 0.15s",
                boxShadow: isActive
                  ? "0 0 8px rgba(42,142,232,0.4)"
                  : "none",
              }}
            >
              {/* Live-ish preview (falls back to the placeholder icon internally) */}
              <CameraThumbnail
                cam={cam}
                isActive={isActive}
                subscribeVideoFrame={subscribeVideoFrame}
              />

              {/* Label badge */}
              <div
                style={{
                  position: "absolute",
                  bottom: 3,
                  left: 4,
                  fontSize: 8,
                  color: isActive ? "var(--d-blue-bright)" : "var(--d-text-dim)",
                  background: "rgba(0,0,0,0.6)",
                  padding: "1px 4px",
                  borderRadius: 2,
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  transition: "color 0.15s",
                }}
              >
                {cam.label}
              </div>
            </button>
          );
        })}
      </div>

      {/* ── Map panel — future stuff ─────────────────────────────────────
          The pool map placeholder used to live in this bottom-right spot.
          It is parked here (not deleted) until live position tracking
          exists; the motor calibration panel below took its place. The
          inner JSX comments were flattened to plain text so this block
          stays one comment.

      <div
        aria-label="Pool map placeholder"
        style={{
          position: "absolute",
          bottom: 12,
          right: 12,
          zIndex: 10,
          padding: "8px 10px",
          background: "rgba(8,15,28,0.72)",
          backdropFilter: "blur(8px)",
          WebkitBackdropFilter: "blur(8px)",
          borderRadius: 8,
          border: "0.5px solid var(--d-border)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 6,
          minWidth: 130,
        }}
      >
        Section label:
        <div
          style={{
            fontSize: 9,
            fontWeight: 500,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
            color: "var(--d-text-dim)",
            alignSelf: "flex-start",
          }}
        >
          {dict.pilot.mapLabel}
        </div>

        Pool outline SVG, top-view placeholder:
        <svg
          width={110}
          height={72}
          viewBox="0 0 72 52"
          fill="none"
          aria-hidden="true"
          style={{ opacity: 0.55 }}
        >
          <rect x={4} y={4} width={64} height={44} rx={6} stroke="#1a6eb5" strokeWidth={1.2} />
          Lane dividers:
          <line x1={4} y1={17.3} x2={68} y2={17.3} stroke="#1a6eb5" strokeWidth={0.5} strokeDasharray="2 3" />
          <line x1={4} y1={30.6} x2={68} y2={30.6} stroke="#1a6eb5" strokeWidth={0.5} strokeDasharray="2 3" />
          ROV position dot with glow ring:
          <circle cx={36} cy={26} r={3} fill="#2a8ee8" fillOpacity={0.85} />
          <circle cx={36} cy={26} r={6} stroke="#2a8ee8" strokeWidth={0.8} strokeOpacity={0.3} />
        </svg>
      </div>
      */}

      {/* ── Motor calibration panel — overlaid bottom-right ──────────────
          Max-thrust caps per motor (protocol section 3.3). Living here as
          a feed overlay keeps the controls bar free for the drive widgets.
          Dimmed and inert while spectating, matching the controls bar. */}
      <div
        aria-label={dict.pilot.maxThrust}
        aria-disabled={controlsDisabled}
        style={{
          position: "absolute",
          bottom: 12,
          right: 12,
          zIndex: 10,
          padding: "8px 12px",
          background: "rgba(8,15,28,0.72)",
          backdropFilter: "blur(8px)",
          WebkitBackdropFilter: "blur(8px)",
          borderRadius: 8,
          border: "0.5px solid var(--d-border)",
          display: "flex",
          flexDirection: "column",
          gap: 6,
          width: 170,
          opacity: controlsDisabled ? 0.45 : 1,
          pointerEvents: controlsDisabled ? "none" : undefined,
        }}
      >
        {/* Group label: these are max-thrust caps, not a live thrust readout */}
        <div
          style={{
            fontSize: 9,
            fontWeight: 500,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
            color: "var(--d-text-dim)",
          }}
        >
          {dict.pilot.maxThrust}
        </div>
        <MotorSlider
          motorId="A"
          label={dict.pilot.motorA}
          limit={motorLimits.A}
          onChange={onMotorLimitChange}
          disabled={controlsDisabled}
        />
        <MotorSlider
          motorId="B"
          label={dict.pilot.motorB}
          limit={motorLimits.B}
          onChange={onMotorLimitChange}
          disabled={controlsDisabled}
        />
        <MotorSlider
          motorId="C"
          label={dict.pilot.motorC}
          limit={motorLimits.C}
          onChange={onMotorLimitChange}
          disabled={controlsDisabled}
        />
      </div>
    </div>
  );
}

/** Round a 0–1 value to whole-percent steps and clamp to the valid range. */
function clampLimit(value: number): number {
  return Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
}

/**
 * Interactive motor calibration slider. The fill level is the motor's maximum
 * thrust cap (0 to 1), NOT a live readout of what is being commanded: it stays
 * put no matter which direction buttons are pressed, and only moves when the
 * pilot drags it. Each change calls onChange, which sends a `motor_limit`
 * message (protocol section 3.3).
 *
 * Built as a custom pointer + keyboard slider rather than a native range input
 * so it matches the deep-sea instrument look. Arrow / Home / End keys adjust it
 * and are kept from bubbling to the window-level driving keys, so WASD still
 * flies the ROV while a slider is focused.
 */
function MotorSlider({
  motorId,
  label,
  limit,
  onChange,
  disabled,
}: {
  motorId: MotorId;
  label: string;
  limit: number;
  onChange: (motor: MotorId, limit: number) => void;
  disabled: boolean;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  // State (not a ref) so the fill/handle can drop their transitions while a
  // drag is in flight and pick them back up when it ends.
  const [dragging, setDragging] = useState(false);
  const pct = Math.min(1, Math.max(0, limit));

  // Map a pointer's horizontal position to a 0–1 value along the track.
  const valueFromClientX = useCallback((clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    return clampLimit((clientX - rect.left) / rect.width);
  }, []);

  // Commit a new value only when it actually differs, so a drag that stays
  // within one percent step doesn't spam identical motor_limit messages.
  const commit = useCallback(
    (value: number) => {
      if (value !== limit) onChange(motorId, value);
    },
    [limit, motorId, onChange]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    // Capture so the drag keeps tracking even if the pointer leaves the track.
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    commit(valueFromClientX(e.clientX));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    // Belt-and-braces: if the primary button is no longer held (e.g. the
    // browser missed a pointerup while the pointer was outside the window),
    // end the drag now rather than continuing to track a released pointer.
    if (e.buttons === 0) {
      setDragging(false);
      e.currentTarget.releasePointerCapture?.(e.pointerId);
      return;
    }
    commit(valueFromClientX(e.clientX));
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };

  // lostpointercapture fires whenever the browser releases pointer capture for
  // ANY reason -- button up outside the viewport, tab switch, programmatic
  // release -- so it is the single reliable place to stop dragging. The
  // pointerup handler above stays as a fast path for the normal in-window case.
  const handleLostPointerCapture = () => {
    setDragging(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const step = e.shiftKey ? 0.1 : 0.05;
    let next: number;
    switch (e.key) {
      case "ArrowRight":
      case "ArrowUp":
        next = limit + step;
        break;
      case "ArrowLeft":
      case "ArrowDown":
        next = limit - step;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = 1;
        break;
      default:
        // Any other key (e.g. WASD) is left to bubble to the driving controls.
        return;
    }
    // Stop the arrow keys from also reaching the window-level driving handler.
    e.preventDefault();
    e.stopPropagation();
    commit(clampLimit(next));
  };

  const valuePct = Math.round(pct * 100);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {/* Label + current cap readout */}
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
        }}
      >
        <span
          style={{
            fontSize: 9,
            letterSpacing: "0.1em",
            textTransform: "uppercase",
            color: "var(--d-text-dim)",
            fontWeight: 500,
          }}
        >
          {label}
        </span>
        <span
          style={{
            fontFamily: "var(--font-mono, monospace)",
            fontSize: 10,
            color: "var(--d-text-muted)",
          }}
        >
          {valuePct}%
        </span>
      </div>

      {/* Draggable track. role="slider" plus the aria-value* trio makes it a
          proper slider for assistive tech and keyboard users. */}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuenow={valuePct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={`${valuePct}%`}
        aria-disabled={disabled}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={handleLostPointerCapture}
        onKeyDown={handleKeyDown}
        style={{
          position: "relative",
          height: 10,
          display: "flex",
          alignItems: "center",
          cursor: disabled ? "default" : "pointer",
          touchAction: "none", // let us own the drag on touch, no page scroll
          outline: "none",
        }}
      >
        {/* Track groove */}
        <div
          style={{
            width: "100%",
            height: 4,
            background: "var(--d-border)",
            borderRadius: 2,
            overflow: "hidden",
          }}
        >
          {/* Filled portion up to the cap */}
          <div
            style={{
              height: "100%",
              width: `${pct * 100}%`,
              background: pct > 0.7 ? "var(--d-green-bright)" : "var(--d-blue)",
              borderRadius: 2,
              transition: dragging ? "none" : "width 0.12s ease",
            }}
          />
        </div>

        {/* Draggable handle, centred on the fill edge */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: `${pct * 100}%`,
            transform: "translateX(-50%)",
            width: 10,
            height: 10,
            borderRadius: "50%",
            background: pct > 0.7 ? "var(--d-green-bright)" : "var(--d-blue-bright)",
            border: "0.5px solid var(--d-bg)",
            boxShadow: "0 0 4px rgba(0,0,0,0.5)",
            transition: dragging ? "none" : "left 0.12s ease",
          }}
        />
      </div>
    </div>
  );
}

/**
 * The full controls section: drive controls, stop button, and the config
 * selector. What the drive area shows comes entirely from the active
 * controls config: an on/off button pad or a joystick on the horizontal
 * zone, up/down buttons or a depth lever on the vertical one, with labels
 * straight from the config's bindings. The motor calibration sliders live
 * on the feed as an overlay (FeedArea), not here.
 *
 * Layout: one flex row spanning the bar. The horizontal drive zone hugs
 * the left, the vertical zone hugs the right, and two equal spacers keep
 * the STOP button roughly centred between them:
 *
 *   [label] [LEFT][FWD][RIGHT]  ....  [STOP]  ....  [UP/DOWN] [selector]
 */
function ControlsSection({
  config,
  activeId,
  customConfigs,
  onSelectConfig,
  activeSlot,
  onSlotPress,
  onSlotRelease,
  onStop,
  leverValue,
  drivenVec,
  drivenZ,
  onJoystickChange,
  onJoystickRelease,
  onLeverChange,
  disabled,
  gamepadConnected,
  hint,
  lang,
  dict,
}: {
  /** The active controls config; the drive area renders what it describes. */
  config: ControlsConfig;
  /** Which config is active: "basic", "advanced", or a custom config's id. */
  activeId: ActiveConfigId;
  /** The pilot's saved custom configs, listed in the CUSTOM picker. */
  customConfigs: SavedControlsConfig[];
  /** Called when the pilot picks a config on the selector. */
  onSelectConfig: (id: ActiveConfigId) => void;
  /** Slot currently driving ("stop" right after an all-stop), for highlights. */
  activeSlot: ControlSlot | "stop" | null;
  /** A directional button went down / was released. */
  onSlotPress: (slot: ControlSlot) => void;
  onSlotRelease: () => void;
  /** Emergency all-stop (the STOP button). */
  onStop: () => void;
  /** Current depth lever value (-1..+1); the lever holds it between drags. */
  leverValue: number;
  /**
   * External (keyboard + gamepad) horizontal deflection, mirrored onto the
   * joystick knob so it moves for those sources when not being dragged.
   */
  drivenVec: { x: number; yaw: number };
  /** External (keyboard + gamepad) heave, added to the lever handle display. */
  drivenZ: number;
  /** Joystick moved: clamped vector (x surge, yaw turn). */
  onJoystickChange: (x: number, yaw: number) => void;
  /** Joystick released and sprung back to center. */
  onJoystickRelease: () => void;
  /** Depth lever moved: new z value (-1..+1). */
  onLeverChange: (z: number) => void;
  /** True while spectating: the analog widgets are shown but inert. */
  disabled: boolean;
  /** True while a game controller is connected (shows the badge). */
  gamepadConnected: boolean;
  /** Right-aligned hint text (input map, or the spectator explanation). */
  hint: string;
  lang: string;
  dict: Dictionary;
}) {
  // The CUSTOM picker popover (list of saved configs + editor link).
  const [pickerOpen, setPickerOpen] = useState(false);

  /** One directional button, wired to its slot's binding in the config. */
  const slotButton = (
    slot: ControlSlot,
    id: string,
    style?: React.CSSProperties
  ) => (
    <ControlButton
      id={id}
      label={bindingFor(config, slot).label}
      onPress={() => onSlotPress(slot)}
      onRelease={onSlotRelease}
      isActive={activeSlot === slot}
      style={style}
    />
  );

  // The custom config whose id is active, if any (for the segment label).
  const activeCustom = customConfigs.find((c) => c.id === activeId);

  return (
    <section
      aria-label={dict.pilot.controlsLabel}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 16,
        padding: "10px 16px",
        background: "var(--d-surface)",
        borderTop: "0.5px solid var(--d-border)",
        flexShrink: 0,
      }}
    >
      {/* Section label */}
      <div
        style={{
          fontSize: 9,
          fontWeight: 500,
          letterSpacing: "0.12em",
          textTransform: "uppercase",
          color: "var(--d-text-dim)",
          writingMode: "vertical-rl",
          transform: "rotate(180deg)",
          flexShrink: 0,
        }}
      >
        {dict.pilot.controlsLabel}
      </div>

      {/* ── Horizontal drive zone (left): button pad or joystick ──────────── */}
      {config.horizontal.widget === "joystick" ? (
        <Joystick
          label={dict.pilot.joystickLabel}
          value={drivenVec}
          onChange={onJoystickChange}
          onRelease={onJoystickRelease}
          disabled={disabled}
        />
      ) : (
        /*
          Grid:
            col:  [gap]  [fwd]   [gap]
            col:  [left] [back]  [right]
        */
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, 44px)",
            gridTemplateRows: "repeat(2, 36px)",
            gap: 4,
            flexShrink: 0,
          }}
        >
          {/* Row 1: [empty] [fwd] [empty] */}
          <div />
          {slotButton("forward", "pilot-btn-fwd")}
          <div />

          {/* Row 2: [left] [back] [right] */}
          {slotButton("left", "pilot-btn-left")}
          {slotButton("backward", "pilot-btn-back")}
          {slotButton("right", "pilot-btn-right")}
        </div>
      )}

      {/* Spacer: pairs with the one after STOP to keep it centred */}
      <div style={{ flex: 1 }} />

      {/* ── STOP button (centre): fixed, never part of the config (safety) ── */}
      <ControlButton
        id="pilot-btn-stop"
        label={dict.pilot.stop}
        onPress={onStop}
        onRelease={() => {}} // stop is always a one-shot, no "release" needed
        isActive={activeSlot === "stop"}
        variant="stop"
        style={{ minWidth: 72, minHeight: 52 }}
      />

      {/* Spacer: pairs with the one before STOP to keep it centred */}
      <div style={{ flex: 1 }} />

      {/* ── Vertical drive zone (right): up/down buttons or depth lever ───── */}
      {config.vertical.widget === "lever" ? (
        <Lever
          label={dict.pilot.leverLabel}
          value={leverValue}
          driven={drivenZ}
          onChange={onLeverChange}
          disabled={disabled}
        />
      ) : (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 4,
            flexShrink: 0,
          }}
        >
          {slotButton("up", "pilot-btn-up", { minWidth: 44, minHeight: 36 })}
          {slotButton("down", "pilot-btn-down", { minWidth: 44, minHeight: 36 })}
        </div>
      )}

      {/* ── Right column: config selector above the hint ──────────────────── */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
          gap: 8,
          flexShrink: 0,
          position: "relative",
        }}
      >
        {/* Config selector: BASIC | ADVANCED | CUSTOM. Left usable while
            spectating on purpose, so a spectator can preview the layouts;
            the controls themselves stay inert. */}
        <div
          role="group"
          aria-label={dict.pilot.switchPreset}
          style={{
            display: "inline-flex",
            padding: 2,
            gap: 2,
            borderRadius: 6,
            background: "var(--d-card)",
            border: "0.5px solid var(--d-border-bright)",
          }}
        >
          {(["basic", "advanced"] as const).map((p) => {
            const selected = activeId === p;
            return (
              <button
                key={p}
                id={`pilot-preset-${p}`}
                onClick={() => {
                  setPickerOpen(false);
                  onSelectConfig(p);
                }}
                aria-pressed={selected}
                style={{
                  padding: "3px 9px",
                  borderRadius: 4,
                  fontSize: 9,
                  fontWeight: 500,
                  letterSpacing: "0.1em",
                  textTransform: "uppercase",
                  cursor: "pointer",
                  border: "0.5px solid",
                  borderColor: selected ? "var(--d-blue-bright)" : "transparent",
                  background: selected ? "rgba(26,110,181,0.35)" : "transparent",
                  color: selected ? "#e0f0ff" : "var(--d-text-dim)",
                  transition: "background 0.15s, border-color 0.15s, color 0.15s",
                }}
              >
                {p === "basic" ? dict.pilot.presetBasic : dict.pilot.presetAdvanced}
              </button>
            );
          })}

          {/* CUSTOM: shows the active custom config's name when one is in
              use, and opens the picker (saved configs + editor link). */}
          <button
            id="pilot-preset-custom"
            onClick={() => setPickerOpen((v) => !v)}
            aria-pressed={activeCustom !== undefined}
            aria-expanded={pickerOpen}
            aria-haspopup="menu"
            style={{
              padding: "3px 9px",
              borderRadius: 4,
              fontSize: 9,
              fontWeight: 500,
              letterSpacing: "0.1em",
              textTransform: "uppercase",
              cursor: "pointer",
              border: "0.5px solid",
              borderColor: activeCustom ? "var(--d-blue-bright)" : "transparent",
              background: activeCustom ? "rgba(26,110,181,0.35)" : "transparent",
              color: activeCustom ? "#e0f0ff" : "var(--d-text-dim)",
              transition: "background 0.15s, border-color 0.15s, color 0.15s",
              maxWidth: 110,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {activeCustom ? activeCustom.name : dict.pilot.presetCustom} ▾
          </button>
        </div>

        {/* Picker popover: the pilot's saved configs plus the editor link */}
        {pickerOpen && (
          <>
            {/* Invisible backdrop that closes the picker on outside click */}
            <div
              aria-hidden="true"
              onClick={() => setPickerOpen(false)}
              style={{ position: "fixed", inset: 0, zIndex: 40 }}
            />
            <div
              role="menu"
              aria-label={dict.pilot.presetCustom}
              style={{
                position: "absolute",
                bottom: "calc(100% + 6px)",
                right: 0,
                zIndex: 41,
                minWidth: 180,
                maxWidth: 260,
                display: "flex",
                flexDirection: "column",
                padding: 6,
                gap: 2,
                background: "var(--d-surface)",
                border: "0.5px solid var(--d-border-bright)",
                borderRadius: 8,
                boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
              }}
            >
              {customConfigs.length === 0 ? (
                <span
                  style={{
                    padding: "6px 8px",
                    fontSize: 10,
                    color: "var(--d-text-dim)",
                  }}
                >
                  {dict.pilot.noCustomConfigs}
                </span>
              ) : (
                customConfigs.map((c) => {
                  const selected = c.id === activeId;
                  return (
                    <button
                      key={c.id}
                      role="menuitem"
                      onClick={() => {
                        setPickerOpen(false);
                        onSelectConfig(c.id);
                      }}
                      style={{
                        textAlign: "left",
                        padding: "6px 8px",
                        borderRadius: 4,
                        fontSize: 11,
                        cursor: "pointer",
                        border: "0.5px solid",
                        borderColor: selected
                          ? "var(--d-blue-bright)"
                          : "transparent",
                        background: selected
                          ? "rgba(26,110,181,0.25)"
                          : "transparent",
                        color: selected ? "#e0f0ff" : "var(--d-text-muted)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {c.name}
                    </button>
                  );
                })
              )}

              {/* Divider */}
              <div style={{ height: 0.5, background: "var(--d-border)", margin: "4px 0" }} />

              {/* Link to the controls editor page */}
              <Link
                href={`/${lang}/pilot-controls`}
                role="menuitem"
                style={{
                  padding: "6px 8px",
                  borderRadius: 4,
                  fontSize: 10,
                  fontWeight: 500,
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  color: "var(--d-blue-bright)",
                  textDecoration: "none",
                }}
              >
                {dict.pilot.editControls} →
              </Link>
            </div>
          </>
        )}

        {/* Gamepad badge: shown while a game controller is connected */}
        {gamepadConnected && (
          <div
            id="pilot-gamepad-badge"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 5,
              fontSize: 9,
              fontWeight: 500,
              letterSpacing: "0.1em",
              textTransform: "uppercase",
              color: "var(--d-green-bright)",
            }}
          >
            {/* Bioluminescent green dot, matching the other "live" markers */}
            <span
              aria-hidden="true"
              style={{
                width: 6,
                height: 6,
                borderRadius: "50%",
                background: "var(--d-green-bright)",
                boxShadow: "0 0 5px var(--d-green-bright)",
              }}
            />
            {dict.pilot.gamepad}
          </div>
        )}

        {/* Hint (input map, or spectator explanation) */}
        <div
          style={{
            fontSize: 9,
            letterSpacing: "0.1em",
            textTransform: "uppercase",
            color: "var(--d-text-dim)",
            textAlign: "right",
          }}
          aria-label="Controls hint"
        >
          {hint}
        </div>
      </div>
    </section>
  );
}

// ─── Main export ──────────────────────────────────────────────────────────────

/**
 * PilotHUD — the fullscreen client shell for the pilot page.
 *
 * Receives ROV name and dictionary from the server component (page.tsx)
 * and manages all interactive state locally.
 */
export function PilotHUD({ rov, lang, dict, customConfigs, backHref }: PilotHUDProps) {
  const router = useRouter();

  // ── WebSocket connection ────────────────────────────────────────────────────
  // The hook manages the WS lifecycle, registration, the steady latency ping
  // (which also feeds the firmware failsafe), reconnects, and inbound
  // telemetry / log / rov_status / control messages.
  const {
    status: wsStatus,
    errorCode,
    latencyMs,
    rovOnline,
    hasControl,
    telemetry,
    logs,
    subscribeVideoFrame,
    sendCommand,
    sendAxes,
    sendMotorLimit,
    disconnect: wsDisconnect,
  } = useROVConnection(rov.token);

  // hasControl === false means another browser holds the pilot seat and we
  // are spectating: controls are visible but inert. Null (not yet told) is
  // treated as having control so the UI doesn't flash on connect.
  const isSpectator = hasControl === false;

  // ── UI state ────────────────────────────────────────────────────────────────
  const [activeCamera, setActiveCamera] = useState<CameraId>("cam1");

  // The two built-in presets, rebuilt only when the dictionary changes so
  // their labels follow the page language.
  const builtins = useMemo(() => getBuiltinConfigs(dict.pilot), [dict]);

  // Which controls config is active: "basic", "advanced", or a custom id.
  // Starts as Basic and picks up the device's remembered choice after mount.
  // localStorage cannot be read during render (SSR markup and hydration
  // would disagree), so this is the one place a mount effect setting state
  // is the honest option; the lint rule is disabled with that reasoning.
  const [activeId, setActiveId] = useState<ActiveConfigId>("basic");
  useEffect(() => {
    const stored = window.localStorage.getItem(ACTIVE_CONFIG_STORAGE_KEY);
    if (!stored) return;
    if (
      stored === "basic" ||
      stored === "advanced" ||
      customConfigs.some((c) => c.id === stored)
    ) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setActiveId(stored);
    }
  }, [customConfigs]);

  const activeConfig: ControlsConfig =
    activeId === "basic"
      ? builtins.basic
      : activeId === "advanced"
      ? builtins.advanced
      : customConfigs.find((c) => c.id === activeId)?.config ?? builtins.basic;

  // The slot lighting up in the UI ("stop" keeps the STOP button lit right
  // after an all-stop; null means nothing is active).
  const [activeSlot, setActiveSlot] = useState<ControlSlot | "stop" | null>(
    null
  );

  // The depth lever's value is state because the lever holds its position
  // between drags, so the UI must remember it across renders.
  const [leverValue, setLeverValue] = useState(0);

  // The external (keyboard + gamepad) contribution to the analog widgets,
  // mirrored back so the on-screen joystick and lever move for those sources
  // too. drivenVec is the horizontal {x surge, yaw turn} the joystick shows
  // when it is not being dragged; drivenZ is the heave the lever adds to its
  // held position. Both deliberately exclude the widgets' own drag (analogRef)
  // to avoid a feedback echo, and are set from emitState().
  const [drivenVec, setDrivenVec] = useState({ x: 0, yaw: 0 });
  const [drivenZ, setDrivenZ] = useState(0);

  // Per-motor max-thrust caps. These are calibration, not movement: the pilot
  // owns them by dragging the sliders, and they hold their value regardless of
  // which direction is being driven (protocol section 3.3).
  const [motorLimits, setMotorLimits] = useState<MotorLimits>(DEFAULT_MOTOR_LIMITS);

  /**
   * Called when a calibration slider moves. Stores the new cap locally (so the
   * slider reflects it) and forwards it to the ROV as a motor_limit message.
   */
  const handleMotorLimitChange = useCallback(
    (motor: MotorId, limit: number) => {
      setMotorLimits((prev) =>
        prev[motor] === limit ? prev : { ...prev, [motor]: limit }
      );
      sendMotorLimit(motor, limit);
    },
    [sendMotorLimit]
  );

  // ── Drive state and the unified emit path ───────────────────────────────────
  // Every input (buttons, keys, joystick, lever, gamepad) funnels into one
  // model:
  //   - buttonSlotRef: the single button or key slot currently held
  //     (protocol 3.1: one command at a time; the input layers reconcile).
  //     Keyboard drives every zone now, including ones showing an analog
  //     widget, so this can name a horizontal slot even under a joystick.
  //   - analogRef: the analog widgets' own drag contributions (joystick x/yaw,
  //     lever z).
  //   - gamepadRef: the game controller's contribution (fixed mapping, see
  //     use-gamepad-controls). Independent of the active config's widgets.
  // The three simply sum per axis and clamp, so keyboard and gamepad can add
  // to a widget's drag rather than fighting it. To close the loop visually,
  // the external (non-drag) part of the sum is mirrored back onto the
  // on-screen joystick and lever through drivenVec / drivenZ below, so those
  // widgets light up and move for keyboard and gamepad the way the button pad
  // already does.
  // Refs, not state: joystick moves arrive many times a second and must not
  // re-render the HUD. emitState() merges the sources, streams the axes
  // vector, and sends the active config's command string for the dominant
  // direction whenever that command changes (edge-triggered on the wire).
  const buttonSlotRef = useRef<ControlSlot | null>(null);
  const analogRef = useRef<Axes>({ ...NEUTRAL_AXES });
  const gamepadRef = useRef<GamepadAxes>({ x: 0, z: 0, yaw: 0 });
  const lastCommandRef = useRef("stop");
  // Latest config for the stable callbacks below.
  const configRef = useRef(activeConfig);
  useEffect(() => {
    configRef.current = activeConfig;
  });

  const emitState = useCallback(() => {
    const button = slotAxes(buttonSlotRef.current);
    const analog = analogRef.current;
    const pad = gamepadRef.current;
    const clamp = (v: number) => Math.min(1, Math.max(-1, v));
    const merged: Axes = {
      x: clamp(button.x + analog.x + pad.x),
      y: 0,
      z: clamp(button.z + analog.z + pad.z),
      yaw: clamp(button.yaw + analog.yaw + pad.yaw),
    };
    sendAxes(merged);

    // Mirror the external (keyboard + gamepad) contribution back onto the
    // analog widgets so the joystick and lever move for those sources. The
    // widgets own the analog part while being dragged, so it is excluded here.
    // Functional updates with an equality bail-out keep a pure joystick or
    // lever drag (which leaves these unchanged) from re-rendering needlessly.
    const drivenX = clamp(button.x + pad.x);
    const drivenYaw = clamp(button.yaw + pad.yaw);
    setDrivenVec((prev) =>
      prev.x === drivenX && prev.yaw === drivenYaw
        ? prev
        : { x: drivenX, yaw: drivenYaw }
    );
    const nextDrivenZ = clamp(button.z + pad.z);
    setDrivenZ((prev) => (prev === nextDrivenZ ? prev : nextDrivenZ));

    // A held button names its own slot; otherwise the analog vector
    // translates to its closest one. Both resolve through the active
    // config, so renamed commands ("endavant") reach the wire from every
    // input, and neutral resolves to the universal "stop".
    const slot = buttonSlotRef.current ?? dominantSlot(merged);
    const command = commandForSlot(configRef.current, slot);
    if (command !== lastCommandRef.current) {
      lastCommandRef.current = command;
      sendCommand(command);
    }
    setActiveSlot(slot);
  }, [sendAxes, sendCommand]);

  /** A directional button went down. */
  const handleSlotPress = useCallback(
    (slot: ControlSlot) => {
      buttonSlotRef.current = slot;
      emitState();
    },
    [emitState]
  );

  /** The held directional button was released. */
  const handleSlotRelease = useCallback(() => {
    buttonSlotRef.current = null;
    emitState();
  }, [emitState]);

  /** Keyboard reconciliation result: a new slot, or null when none is held. */
  const handleKeySlotChange = useCallback(
    (slot: ControlSlot | null) => {
      buttonSlotRef.current = slot;
      emitState();
    },
    [emitState]
  );

  /** Joystick moved: update the surge / turn contributions and emit. */
  const handleJoystickChange = useCallback(
    (x: number, yaw: number) => {
      analogRef.current = { ...analogRef.current, x, yaw };
      emitState();
    },
    [emitState]
  );

  /** Joystick released: it sprang back to center, surge and turn go neutral. */
  const handleJoystickRelease = useCallback(() => {
    analogRef.current = { ...analogRef.current, x: 0, yaw: 0 };
    emitState();
  }, [emitState]);

  /** Depth lever moved: remember its held position (UI state) and emit. */
  const handleLeverChange = useCallback(
    (z: number) => {
      setLeverValue(z);
      analogRef.current = { ...analogRef.current, z };
      emitState();
    },
    [emitState]
  );

  /**
   * Emergency all-stop (the STOP button, protocol 3.1): returns every input
   * source to neutral, recenters the lever, and always sends the literal
   * "stop" plus all-neutral axes, even if "stop" was already the last
   * command on the wire.
   */
  const handleStop = useCallback(() => {
    buttonSlotRef.current = null;
    analogRef.current = { ...NEUTRAL_AXES };
    gamepadRef.current = { x: 0, z: 0, yaw: 0 };
    lastCommandRef.current = "stop";
    setLeverValue(0);
    setDrivenVec({ x: 0, yaw: 0 });
    setDrivenZ(0);
    setActiveSlot("stop");
    sendCommand("stop");
    sendAxes({ ...NEUTRAL_AXES });
  }, [sendCommand, sendAxes]);

  /**
   * Config switch. Always a clean handoff through neutral, so a direction
   * held under one config can never keep driving the ROV into the next.
   * The choice is remembered per device in localStorage.
   */
  const handleSelectConfig = useCallback(
    (id: ActiveConfigId) => {
      if (id === activeId) return;
      buttonSlotRef.current = null;
      analogRef.current = { ...NEUTRAL_AXES };
      gamepadRef.current = { x: 0, z: 0, yaw: 0 };
      lastCommandRef.current = "stop";
      setLeverValue(0);
      setDrivenVec({ x: 0, yaw: 0 });
      setDrivenZ(0);
      setActiveSlot(null);
      sendCommand("stop");
      sendAxes({ ...NEUTRAL_AXES });
      setActiveId(id);
      try {
        window.localStorage.setItem(ACTIVE_CONFIG_STORAGE_KEY, id);
      } catch {
        // Storage can be unavailable (private mode); the choice simply
        // won't persist across visits.
      }
    },
    [activeId, sendCommand, sendAxes]
  );

  // ── Keyboard controls ───────────────────────────────────────────────────────
  // The key map comes from the active config, so rebound keys just work.
  // Zones owned by an analog widget contribute no keys (buildKeyMap), which
  // is how the Advanced preset ends up with keyboard driving off entirely.
  const keyMap = useMemo(() => buildKeyMap(activeConfig), [activeConfig]);
  useKeyboardControls({
    keyMap,
    onSlotChange: handleKeySlotChange,
    // Spectators watch; they don't get to drive from the keyboard either.
    enabled: !isSpectator,
  });

  // ── Gamepad controls ────────────────────────────────────────────────────────
  // Fixed standard mapping (use-gamepad-controls), independent of the active
  // config: the pad's contribution merges into emitState() like every other
  // source, so renamed commands work from a controller too. The connected
  // flag drives a small badge in the controls bar.
  const [gamepadConnected, setGamepadConnected] = useState(false);

  /** Gamepad contribution changed: store it and re-emit the merged state. */
  const handleGamepadAxes = useCallback(
    (axes: GamepadAxes) => {
      gamepadRef.current = axes;
      emitState();
    },
    [emitState]
  );

  useGamepadControls({
    onAxesChange: handleGamepadAxes,
    // The controller's B / Circle button is the same emergency all-stop as
    // the on-screen STOP button.
    onStop: handleStop,
    onConnectedChange: setGamepadConnected,
    // Spectators don't get to drive from a controller either.
    enabled: !isSpectator,
  });

  // ── Disconnect handler ──────────────────────────────────────────────────────
  /**
   * wsDisconnect() already sends a 'stop' command before closing (safety).
   * After disconnecting, navigate back to the user's ROV list.
   */
  const handleDisconnect = useCallback(() => {
    wsDisconnect();
    router.push(backHref);
  }, [wsDisconnect, backHref, router]);

  // Fatal connection problems get a visible banner instead of an endless
  // "connecting" state: a relay rejection (e.g. invalid token) or the
  // reconnect loop giving up.
  const errorText =
    errorCode === "invalid_token"
      ? dict.pilot.errorInvalidToken
      : errorCode !== null || wsStatus === "error"
      ? dict.pilot.errorConnection
      : null;

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <>
      {/* Keyframe for the status dot pulse — injected once as a style tag */}
      <style>{`
        @keyframes hud-pulse {
          0%, 100% { opacity: 1; }
          50%       { opacity: 0.35; }
        }
      `}</style>

      {/*
        Root: full viewport, no scroll. A flex column of three rows:
          [header]   fixed 44px
          [feed]     fills the remaining space, overlays float on top
          [controls] fixed height bar
      */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          height: "100dvh", // dynamic viewport height — accounts for mobile browser chrome
          overflow: "hidden",
          background: "var(--d-bg)",
          color: "var(--d-text)",
          position: "relative",
        }}
      >
        {/* ── Header ── */}
        <HudHeader
          rovName={rov.name}
          status={wsStatus}
          latencyMs={latencyMs}
          rovOnline={rovOnline}
          isSpectator={isSpectator}
          dict={dict}
          onDisconnect={handleDisconnect}
        />

        {/* ── Middle content: feed fills everything, overlays on top ── */}
        <FeedArea
          activeCamera={activeCamera}
          onSelectCamera={setActiveCamera}
          telemetry={telemetry}
          logs={logs}
          subscribeVideoFrame={subscribeVideoFrame}
          errorText={errorText}
          motorLimits={motorLimits}
          onMotorLimitChange={handleMotorLimitChange}
          controlsDisabled={isSpectator}
          dict={dict}
        />

        {/* ── Controls bar (dimmed and inert while spectating) ── */}
        <div
          style={
            isSpectator
              ? { opacity: 0.45, pointerEvents: "none" }
              : undefined
          }
          aria-disabled={isSpectator}
        >
          <ControlsSection
            config={activeConfig}
            activeId={activeId}
            customConfigs={customConfigs}
            onSelectConfig={handleSelectConfig}
            activeSlot={activeSlot}
            onSlotPress={handleSlotPress}
            onSlotRelease={handleSlotRelease}
            onStop={handleStop}
            leverValue={leverValue}
            drivenVec={drivenVec}
            drivenZ={drivenZ}
            onJoystickChange={handleJoystickChange}
            onJoystickRelease={handleJoystickRelease}
            onLeverChange={handleLeverChange}
            disabled={isSpectator}
            gamepadConnected={gamepadConnected}
            hint={
              isSpectator
                ? dict.pilot.spectatorHint
                : activeId === "basic"
                ? dict.pilot.keyboardHint
                : activeId === "advanced"
                ? dict.pilot.advancedHint
                : activeConfig.name
            }
            lang={lang}
            dict={dict}
          />
        </div>
      </div>
    </>
  );
}
