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
 *           ├─ FeedArea           — feed + camera strip + map + telemetry overlays
 *           └─ ControlsSection    — directional buttons + stop + motor calibration sliders
 *
 * Wire protocol: documentation/ws-communication/protocol.md. The HUD talks to
 * the relay through useROVConnection and shows two honest link indicators:
 * RELAY (browser to relay socket) and SUB (relay's rov_status plus fresh
 * end-to-end pongs). Latency is the full browser ↔ ROV round trip.
 *
 * Video: the feed is a live WebRTC (WHEP) stream of the selected pool camera
 * served by MediaMTX. See documentation/video/pool_cameras.md.
 *
 * Still to come:
 *   Phase 6 — Gamepad input (the axes API is already exposed by the hook)
 */

"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import type { DefaultAction, RovAction } from "@/relay/types";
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
  useROVConnection,
  type AxesInput,
  type ConnectionStatus,
  type LogLine,
  type TelemetryReading,
  type VideoFrameListener,
} from "./hooks/use-rov-connection";
import { Joystick } from "./controls/joystick";
import { Lever } from "./controls/lever";
import { axesToCommand, commandToAxes } from "./controls/control-mapping";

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
}

// Camera definitions (ids, labels and MediaMTX paths) live in
// lib/video/cameras.ts so the player and the HUD share one list.

// ─── Control presets ──────────────────────────────────────────────────────────

/**
 * Which control tier the pilot has selected:
 *   - "basic":    the on/off directional button pad (WASD + up/down).
 *   - "advanced": a 360-degree joystick (surge + sway) and a vertical lever
 *                 (heave). These send analog `axes`, and each also sends the
 *                 most equivalent `command` so the ROV moves no matter which
 *                 tier its firmware reads (protocol sections 3.1 and 3.2).
 */
type ControlPreset = "basic" | "advanced";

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
 *   - The map panel is an overlay panel at the bottom-right.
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

      {/* ── Map panel — overlaid bottom-right ──────────────────────────── */}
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
        {/* Section label */}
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

        {/* Pool outline SVG — top-view placeholder */}
        <svg
          width={110}
          height={72}
          viewBox="0 0 72 52"
          fill="none"
          aria-hidden="true"
          style={{ opacity: 0.55 }}
        >
          <rect x={4} y={4} width={64} height={44} rx={6} stroke="#1a6eb5" strokeWidth={1.2} />
          {/* Lane dividers */}
          <line x1={4} y1={17.3} x2={68} y2={17.3} stroke="#1a6eb5" strokeWidth={0.5} strokeDasharray="2 3" />
          <line x1={4} y1={30.6} x2={68} y2={30.6} stroke="#1a6eb5" strokeWidth={0.5} strokeDasharray="2 3" />
          {/* ROV position dot with glow ring */}
          <circle cx={36} cy={26} r={3} fill="#2a8ee8" fillOpacity={0.85} />
          <circle cx={36} cy={26} r={6} stroke="#2a8ee8" strokeWidth={0.8} strokeOpacity={0.3} />
        </svg>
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
 * A single directional control button.
 * Uses hold-to-press semantics: fires onStart on mousedown/touchstart,
 * fires onStop on mouseup/touchend/mouseleave.
 */
function ControlButton({
  id,
  label,
  action,
  onStart,
  onStop,
  isActive,
  variant = "default",
  style: extraStyle,
}: {
  id: string;
  label: string;
  action: DefaultAction;
  onStart: (action: DefaultAction) => void;
  onStop: () => void;
  isActive: boolean;
  variant?: "default" | "stop";
  style?: React.CSSProperties;
}) {
  const isStop = variant === "stop";

  const baseStyle: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 6,
    fontWeight: 500,
    letterSpacing: "0.08em",
    cursor: "pointer",
    border: "0.5px solid",
    userSelect: "none",
    touchAction: "none", // prevent scroll hijack on touch
    transition: "background 0.08s, border-color 0.08s, transform 0.06s",
    // Active (pressed) visual feedback
    ...(isStop
      ? {
          background: isActive
            ? "rgba(139,32,32,0.7)"
            : "rgba(139,32,32,0.25)",
          borderColor: "var(--d-red-bright)",
          color: "#f87171",
          padding: "8px 16px",
          fontSize: 12,
          transform: isActive ? "scale(0.95)" : "scale(1)",
        }
      : {
          background: isActive
            ? "rgba(26,110,181,0.6)"
            : "var(--d-card)",
          borderColor: isActive
            ? "var(--d-blue-bright)"
            : "var(--d-border-bright)",
          color: isActive ? "#e0f0ff" : "var(--d-text-muted)",
          padding: "7px 10px",
          fontSize: 10,
          transform: isActive ? "scale(0.93)" : "scale(1)",
          boxShadow: isActive
            ? "0 0 8px rgba(42,142,232,0.35)"
            : "none",
        }),
    ...extraStyle,
  };

  return (
    <button
      id={id}
      aria-label={label}
      aria-pressed={isActive}
      style={baseStyle}
      // Mouse events
      onMouseDown={(e) => {
        e.preventDefault();
        onStart(action);
      }}
      onMouseUp={() => onStop()}
      onMouseLeave={() => {
        if (isActive) onStop();
      }}
      // Touch events (mobile / tablet)
      onTouchStart={(e) => {
        e.preventDefault();
        onStart(action);
      }}
      onTouchEnd={(e) => {
        e.preventDefault();
        onStop();
      }}
    >
      {label}
    </button>
  );
}

/**
 * The full controls section: directional pad, motor calibration sliders,
 * stop button.
 *
 * Layout (mirrors the HUD diagram):
 *   [LEFT]  [FWD ]  [RIGHT]    [motorA slider]   [STOP]   [UP  ]
 *           [BACK]             [motorB slider]            [DOWN ]
 *                              [motorC slider]
 */
function ControlsSection({
  preset,
  onTogglePreset,
  activeAction,
  onStart,
  onStop,
  leverValue,
  onJoystickChange,
  onJoystickRelease,
  onLeverChange,
  motorLimits,
  onMotorLimitChange,
  disabled,
  hint,
  dict,
}: {
  /** Which control tier is showing: the button pad or the joystick + lever. */
  preset: ControlPreset;
  /** Flip between the two presets. */
  onTogglePreset: () => void;
  activeAction: RovAction | null;
  onStart: (action: DefaultAction) => void;
  onStop: () => void;
  /** Current lever value (-1..+1), drives the Advanced preset's lever fill. */
  leverValue: number;
  /** Advanced joystick moved: clamped unit-circle vector (x surge, y sway). */
  onJoystickChange: (x: number, y: number) => void;
  /** Advanced joystick released and recentered. */
  onJoystickRelease: () => void;
  /** Advanced lever moved: new z value (-1..+1). */
  onLeverChange: (z: number) => void;
  /** Current max-thrust cap per motor (0 to 1), drives the slider fills. */
  motorLimits: MotorLimits;
  /** Called when a slider moves; sends the motor_limit message. */
  onMotorLimitChange: (motor: MotorId, limit: number) => void;
  /** True while spectating: sliders are shown but inert. */
  disabled: boolean;
  /** Right-aligned hint text (keyboard map, or the spectator explanation). */
  hint: string;
  dict: Dictionary;
}) {
  const isAdvanced = preset === "advanced";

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

      {/* ── Primary drive area: button pad (Basic) or joystick (Advanced) ──── */}
      {isAdvanced ? (
        <Joystick
          label={dict.pilot.joystickLabel}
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
          <ControlButton
            id="pilot-btn-fwd"
            label={dict.pilot.fwd}
            action="forward"
            onStart={onStart}
            onStop={onStop}
            isActive={activeAction === "forward"}
          />
          <div />

          {/* Row 2: [left] [back] [right] */}
          <ControlButton
            id="pilot-btn-left"
            label={dict.pilot.left}
            action="left"
            onStart={onStart}
            onStop={onStop}
            isActive={activeAction === "left"}
          />
          <ControlButton
            id="pilot-btn-back"
            label={dict.pilot.back_btn}
            action="backward"
            onStart={onStart}
            onStop={onStop}
            isActive={activeAction === "backward"}
          />
          <ControlButton
            id="pilot-btn-right"
            label={dict.pilot.right}
            action="right"
            onStart={onStart}
            onStop={onStop}
            isActive={activeAction === "right"}
          />
        </div>
      )}

      {/* ── Motor calibration sliders ─────────────────────────────────────── */}
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          gap: 6,
          minWidth: 110,
          maxWidth: 200,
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
          disabled={disabled}
        />
        <MotorSlider
          motorId="B"
          label={dict.pilot.motorB}
          limit={motorLimits.B}
          onChange={onMotorLimitChange}
          disabled={disabled}
        />
        <MotorSlider
          motorId="C"
          label={dict.pilot.motorC}
          limit={motorLimits.C}
          onChange={onMotorLimitChange}
          disabled={disabled}
        />
      </div>

      {/* ── STOP button ───────────────────────────────────────────────────── */}
      <ControlButton
        id="pilot-btn-stop"
        label={dict.pilot.stop}
        action="stop"
        onStart={onStart}
        onStop={() => {}} // stop is always a one-shot, no "release" needed
        isActive={activeAction === "stop"}
        variant="stop"
        style={{ minWidth: 72, minHeight: 52 }}
      />

      {/* ── Vertical control: up/down buttons (Basic) or lever (Advanced) ─── */}
      {isAdvanced ? (
        <Lever
          label={dict.pilot.leverLabel}
          value={leverValue}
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
          <ControlButton
            id="pilot-btn-up"
            label={dict.pilot.up}
            action="up"
            onStart={onStart}
            onStop={onStop}
            isActive={activeAction === "up"}
            style={{ minWidth: 44, minHeight: 36 }}
          />
          <ControlButton
            id="pilot-btn-down"
            label={dict.pilot.down}
            action="down"
            onStart={onStart}
            onStop={onStop}
            isActive={activeAction === "down"}
            style={{ minWidth: 44, minHeight: 36 }}
          />
        </div>
      )}

      {/* ── Right column: preset toggle + hint ────────────────────────────── */}
      <div
        style={{
          marginLeft: "auto",
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
          gap: 6,
          flexShrink: 0,
        }}
      >
        {/* Preset toggle. Shows the name of the preset you'd switch TO, so the
            button reads as an action. Disabled is not applied here on purpose:
            a spectator can still preview both layouts. */}
        <button
          id="pilot-preset-toggle"
          onClick={onTogglePreset}
          aria-label={dict.pilot.switchPreset}
          aria-pressed={isAdvanced}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "5px 10px",
            borderRadius: 6,
            fontSize: 9,
            fontWeight: 500,
            letterSpacing: "0.1em",
            textTransform: "uppercase",
            cursor: "pointer",
            background: isAdvanced
              ? "rgba(26,110,181,0.25)"
              : "var(--d-card)",
            border: `0.5px solid ${
              isAdvanced ? "var(--d-blue-bright)" : "var(--d-border-bright)"
            }`,
            color: isAdvanced ? "#e0f0ff" : "var(--d-text-muted)",
            transition: "background 0.15s, border-color 0.15s, color 0.15s",
          }}
        >
          {isAdvanced ? dict.pilot.presetAdvanced : dict.pilot.presetBasic}
          <span aria-hidden="true" style={{ opacity: 0.6 }}>
            ⇄
          </span>
        </button>

        {/* Hint (keyboard map, or spectator explanation) */}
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
export function PilotHUD({ rov, lang, dict }: PilotHUDProps) {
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
  const [activeAction, setActiveAction] = useState<RovAction | null>(null);

  // Which control tier is active: the on/off button pad, or the analog
  // joystick + lever. Defaults to the familiar Basic pad.
  const [controlPreset, setControlPreset] = useState<ControlPreset>("basic");

  // Advanced preset live state. The lever value drives the vertical control's
  // fill and does NOT spring back, so it is React state. The joystick's
  // horizontal vector springs back on release, so it only lives in a ref
  // (below) and never needs to trigger a re-render.
  const [leverValue, setLeverValue] = useState(0);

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

  // Advanced-preset drive state kept in refs (no re-render on every move):
  //  - the joystick's live surge/sway vector (springs back to 0 on release)
  //  - the lever's live heave value (mirrors leverValue state)
  //  - the command last emitted from the analog vector, so we only send a new
  //    `command` when the dominant direction actually changes (edge-triggered,
  //    like the keyboard; protocol section 3.1).
  const joyVecRef = useRef({ x: 0, y: 0 });
  const leverRef = useRef(0);
  const lastAdvancedCmdRef = useRef<DefaultAction | null>(null);

  // ── Action callbacks ────────────────────────────────────────────────────────
  /**
   * Called when a control button is pressed or a key is held (Basic preset).
   * Sends the named `command` and, alongside it, the equivalent full-deflection
   * `axes` vector, so the ROV moves whether its firmware reads commands or axes
   * (the pilot's dual-send idea; protocol sections 3.1 and 3.2). Commands are
   * edge-triggered, so each is sent once.
   */
  const handleActionStart = useCallback(
    (action: DefaultAction) => {
      setActiveAction(action);
      sendCommand(action);
      sendAxes(commandToAxes(action));
    },
    [sendCommand, sendAxes]
  );

  /**
   * Called when a control button is released or all keys are lifted (Basic).
   * Sends a 'stop' command plus an all-zero `axes`, and clears the highlight.
   */
  const handleActionStop = useCallback(() => {
    setActiveAction(null);
    sendCommand("stop");
    sendAxes({ x: 0, y: 0, z: 0, yaw: 0 });
  }, [sendCommand, sendAxes]);

  // ── Advanced preset (joystick + lever) ────────────────────────────────────────
  /**
   * Push the current combined analog vector (joystick surge/sway + lever heave)
   * to the ROV as `axes`, and, when the dominant direction has changed, also
   * send the most equivalent `command` so command-reading firmware still moves
   * (protocol section 3.2). The command is edge-triggered off axesToCommand, so
   * it is sent once per change, mirroring the keyboard's behaviour.
   */
  const emitAdvanced = useCallback(() => {
    const { x, y } = joyVecRef.current;
    const z = leverRef.current;
    const axes: AxesInput = { x, y, z, yaw: 0 };
    sendAxes(axes);

    const cmd = axesToCommand(axes);
    if (cmd !== lastAdvancedCmdRef.current) {
      lastAdvancedCmdRef.current = cmd;
      sendCommand(cmd);
      // Reflect the resolved direction in the shared active-action highlight
      // (null for "stop" so nothing lights up at neutral).
      setActiveAction(cmd === "stop" ? null : cmd);
    }
  }, [sendAxes, sendCommand]);

  /** Joystick moved: store the clamped surge/sway vector and emit. */
  const handleJoystickChange = useCallback(
    (x: number, y: number) => {
      joyVecRef.current = { x, y };
      emitAdvanced();
    },
    [emitAdvanced]
  );

  /** Joystick released and recentered: zero the horizontal vector and emit. */
  const handleJoystickRelease = useCallback(() => {
    joyVecRef.current = { x: 0, y: 0 };
    emitAdvanced();
  }, [emitAdvanced]);

  /** Lever moved: store the heave value (state + ref) and emit. */
  const handleLeverChange = useCallback(
    (z: number) => {
      leverRef.current = z;
      setLeverValue(z);
      emitAdvanced();
    },
    [emitAdvanced]
  );

  /**
   * Flip between the Basic and Advanced presets. Switching is a clean handoff:
   * bring the ROV to neutral (stop + zero axes) and reset the advanced controls,
   * so a held direction in one preset never carries into the other.
   */
  const handleTogglePreset = useCallback(() => {
    sendCommand("stop");
    sendAxes({ x: 0, y: 0, z: 0, yaw: 0 });
    joyVecRef.current = { x: 0, y: 0 };
    leverRef.current = 0;
    lastAdvancedCmdRef.current = null;
    setLeverValue(0);
    setActiveAction(null);
    setControlPreset((p) => (p === "basic" ? "advanced" : "basic"));
  }, [sendCommand, sendAxes]);

  // ── Keyboard controls ───────────────────────────────────────────────────────
  useKeyboardControls({
    onAction: (action) => {
      if (action === "stop") {
        handleActionStop();
      } else {
        handleActionStart(action);
      }
    },
    // Keyboard driving belongs to the Basic preset (its on/off keys map to the
    // button pad). In Advanced mode the joystick and lever own the drive, so
    // WASD is suspended to avoid the two input paths fighting. Spectators watch
    // and don't get to drive from the keyboard either.
    enabled: !isSpectator && controlPreset === "basic",
  });

  // ── Disconnect handler ──────────────────────────────────────────────────────
  /**
   * wsDisconnect() already sends a 'stop' command before closing (safety).
   * After disconnecting, navigate back to the user's ROV list.
   */
  const handleDisconnect = useCallback(() => {
    wsDisconnect();
    router.push(`/${lang}/my-rovs`);
  }, [wsDisconnect, lang, router]);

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
        Root: full viewport, no scroll.
        CSS grid — 3 rows:
          [header  ] — 44px fixed
          [content ] — flex row: video + map
          [controls] — fixed height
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
            preset={controlPreset}
            onTogglePreset={handleTogglePreset}
            activeAction={activeAction}
            onStart={handleActionStart}
            onStop={handleActionStop}
            leverValue={leverValue}
            onJoystickChange={handleJoystickChange}
            onJoystickRelease={handleJoystickRelease}
            onLeverChange={handleLeverChange}
            motorLimits={motorLimits}
            onMotorLimitChange={handleMotorLimitChange}
            disabled={isSpectator}
            hint={
              isSpectator
                ? dict.pilot.spectatorHint
                : controlPreset === "advanced"
                ? dict.pilot.advancedHint
                : dict.pilot.keyboardHint
            }
            dict={dict}
          />
        </div>
      </div>
    </>
  );
}
