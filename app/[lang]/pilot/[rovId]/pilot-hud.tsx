/**
 * app/[lang]/pilot/[rovId]/pilot-hud.tsx
 *
 * The main interactive HUD for the pilot page. This is a Client Component —
 * it owns all interactive state (active instruction, active camera, etc.).
 *
 * Architecture:
 *   page.tsx  (Server Component)
 *     └─ PilotHUD  (Client Component — this file)
 *           ├─ HudHeader          — ROV name, connection dot, latency, disconnect
 *           ├─ FeedArea           — live feed background + camera strip + map overlays
 *           └─ ControlsSection    — directional buttons + stop + motor indicators
 *
 * Phases implemented here:
 *   Phase 1 — Shell: fullscreen layout, HUD header, video placeholder, map overlay
 *   Phase 2 — Controls (click/touch): button grid, hold-to-move semantics
 *   Phase 3 — Controls (keyboard): WASD + Space/Shift via useKeyboardControls
 *   Phase 4 — WebSocket: useROVConnection hook wired to controls and header
 *   Phase 5 — Video feed (placeholder, real stream TBD)
 */

"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import type { Instruction } from "@/relay/types";
import { useKeyboardControls } from "./hooks/use-keyboard-controls";
import {
  useROVConnection,
  type ConnectionStatus,
} from "./hooks/use-rov-connection";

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
  dict: any; // Full dictionary; only dict.pilot.* keys are used here
}

// ─── Camera definitions ───────────────────────────────────────────────────────
// Each entry represents one pool camera that can be selected.
// In the future these could come from the database / environment.

const CAMERAS = [
  { id: "cam1", label: "1" },
  { id: "cam2", label: "2" },
  { id: "cam3", label: "3" },
  { id: "cam4", label: "4" },
] as const;

type CameraId = (typeof CAMERAS)[number]["id"];

// ─── Motor thrust — placeholder values ───────────────────────────────────────
// In Phase 4+ these will be driven by telemetry from the relay.
const INITIAL_MOTORS = { A: 0, B: 0, C: 0 };

// ─── Sub-components ───────────────────────────────────────────────────────────

/** Animated status dot — colour and pulse driven by ConnectionStatus. */
function StatusDot({ status }: { status: ConnectionStatus }) {
  // Map connection state to a colour and optional pulse animation
  const isConnected = status === "connected";
  const isError = status === "error";

  let bg: string;
  let glow: string | undefined;
  if (isConnected) {
    bg = "var(--d-green-bright)";
    glow = "0 0 6px var(--d-green-bright)";
  } else if (isError) {
    bg = "var(--d-red-bright)";
    glow = "0 0 6px var(--d-red-bright)";
  } else {
    // connecting
    bg = "var(--d-amber-bright)";
    glow = undefined;
  }

  const label =
    status === "connected"
      ? "connected"
      : status === "error"
      ? "connection error"
      : status === "disconnected"
      ? "disconnected"
      : "connecting";

  return (
    <span
      aria-label={label}
      style={{
        display: "inline-block",
        width: 8,
        height: 8,
        borderRadius: "50%",
        background: bg,
        boxShadow: glow,
        // Pulse only when connected or connecting
        animation:
          isConnected || status === "connecting"
            ? "hud-pulse 1.4s ease-in-out infinite"
            : "none",
        flexShrink: 0,
        transition: "background 0.3s, box-shadow 0.3s",
      }}
    />
  );
}

/** Top strip: ROV name, status dot, latency badge, disconnect button. */
function HudHeader({
  rovName,
  status,
  latencyMs,
  dict,
  onDisconnect,
}: {
  rovName: string;
  status: ConnectionStatus;
  latencyMs: number | null;
  dict: any;
  onDisconnect: () => void;
}) {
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
      {/* Left: status dot + ROV name */}
      <StatusDot status={status} />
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

      {/* Spacer */}
      <div style={{ flex: 1 }} />

      {/* Right: latency badge — colour-coded by severity */}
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
 * FeedArea — the main middle section of the HUD.
 *
 * Layout strategy (matches the HUD diagram):
 *   - The live video feed fills the entire available area (position: absolute; inset: 0).
 *   - The camera thumbnail strip is an overlay panel at the bottom-left.
 *   - The map panel is an overlay panel at the bottom-right.
 *
 * This means the feed is always maximised — nothing sits alongside it in a flex row.
 * Phase 5: replace the inner feed placeholder with a real <video> / WebRTC element.
 */
function FeedArea({
  activeCamera,
  onSelectCamera,
  dict,
}: {
  activeCamera: CameraId;
  onSelectCamera: (id: CameraId) => void;
  dict: any;
}) {
  const activeCam = CAMERAS.find((c) => c.id === activeCamera)!;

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
      {/* Phase 5: swap this div for <video> / WebRTC player component */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: "#040d18",
          overflow: "hidden",
        }}
        aria-label={`${dict.pilot.cameraLabel} ${activeCam.label} — ${dict.pilot.noSignal}`}
      >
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

        {/* No-signal placeholder (centred) */}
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
            {dict.pilot.noSignal}
          </span>
        </div>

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
              {/* Thumbnail placeholder icon */}
              <svg
                width={22}
                height={16}
                viewBox="0 0 22 16"
                fill="none"
                aria-hidden="true"
                style={{ opacity: isActive ? 0.5 : 0.2 }}
              >
                <rect x={1} y={1} width={20} height={14} rx={2} stroke="#60a5fa" strokeWidth={1.2} />
                <circle cx={11} cy={8} r={3.5} stroke="#60a5fa" strokeWidth={1} />
              </svg>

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

// MapPlaceholder is now inlined inside FeedArea as an overlay panel.
// Keeping this comment so the removal is traceable.

/**
 * Motor thrust bar — read-only for now.
 * Phase 4+: wire to telemetry from the relay (ESP32 reporting actual motor speeds).
 */
function MotorBar({ label, thrust }: { label: string; thrust: number }) {
  // thrust 0–1, clamped
  const pct = Math.min(1, Math.max(0, thrust));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <div
        style={{
          fontSize: 9,
          letterSpacing: "0.1em",
          textTransform: "uppercase",
          color: "var(--d-text-dim)",
          fontWeight: 500,
        }}
      >
        {label}
      </div>
      <div
        style={{
          height: 4,
          background: "var(--d-border)",
          borderRadius: 2,
          overflow: "hidden",
        }}
        role="meter"
        aria-label={`${label} thrust ${Math.round(pct * 100)}%`}
        aria-valuenow={Math.round(pct * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          style={{
            height: "100%",
            width: `${pct * 100}%`,
            background: pct > 0.7 ? "var(--d-green-bright)" : "var(--d-blue)",
            borderRadius: 2,
            transition: "width 0.12s ease",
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
  instruction,
  onStart,
  onStop,
  isActive,
  variant = "default",
  style: extraStyle,
}: {
  id: string;
  label: string;
  instruction: Instruction;
  onStart: (inst: Instruction) => void;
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
    fontSize: 10,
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
        onStart(instruction);
      }}
      onMouseUp={() => onStop()}
      onMouseLeave={() => {
        if (isActive) onStop();
      }}
      // Touch events (mobile / tablet)
      onTouchStart={(e) => {
        e.preventDefault();
        onStart(instruction);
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
 * The full controls section: directional pad, motor bars, stop button.
 *
 * Layout (mirrors the HUD diagram):
 *   [LEFT]  [FWD ]  [RIGHT]    [motorA bar]   [STOP]   [UP  ]
 *           [BACK]             [motorB bar]            [DOWN ]
 *                              [motorC bar]
 */
function ControlsSection({
  activeInstruction,
  onStart,
  onStop,
  motors,
  dict,
}: {
  activeInstruction: Instruction | null;
  onStart: (inst: Instruction) => void;
  onStop: () => void;
  motors: typeof INITIAL_MOTORS;
  dict: any;
}) {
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

      {/* ── Directional pad (horizontal 4-way + fwd/back) ─────────────────── */}
      {/*
        Grid:
          col:  [gap]  [fwd]   [gap]
          col:  [left] [back]  [right]
      */}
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
          instruction="forward"
          onStart={onStart}
          onStop={onStop}
          isActive={activeInstruction === "forward"}
        />
        <div />

        {/* Row 2: [left] [back] [right] */}
        <ControlButton
          id="pilot-btn-left"
          label={dict.pilot.left}
          instruction="left"
          onStart={onStart}
          onStop={onStop}
          isActive={activeInstruction === "left"}
        />
        <ControlButton
          id="pilot-btn-back"
          label={dict.pilot.back_btn}
          instruction="backward"
          onStart={onStart}
          onStop={onStop}
          isActive={activeInstruction === "backward"}
        />
        <ControlButton
          id="pilot-btn-right"
          label={dict.pilot.right}
          instruction="right"
          onStart={onStart}
          onStop={onStop}
          isActive={activeInstruction === "right"}
        />
      </div>

      {/* ── Motor thrust bars ─────────────────────────────────────────────── */}
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          gap: 8,
          minWidth: 80,
          maxWidth: 180,
        }}
      >
        <MotorBar label={dict.pilot.motorA} thrust={motors.A} />
        <MotorBar label={dict.pilot.motorB} thrust={motors.B} />
        <MotorBar label={dict.pilot.motorC} thrust={motors.C} />
      </div>

      {/* ── STOP button ───────────────────────────────────────────────────── */}
      <ControlButton
        id="pilot-btn-stop"
        label={dict.pilot.stop}
        instruction="stop"
        onStart={onStart}
        onStop={() => {}} // stop is always a one-shot, no "release" needed
        isActive={activeInstruction === "stop"}
        variant="stop"
        style={{ minWidth: 72, minHeight: 52 }}
      />

      {/* ── Vertical: up / down ───────────────────────────────────────────── */}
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
          instruction="up"
          onStart={onStart}
          onStop={onStop}
          isActive={activeInstruction === "up"}
          style={{ minWidth: 44, minHeight: 36 }}
        />
        <ControlButton
          id="pilot-btn-down"
          label={dict.pilot.down}
          instruction="down"
          onStart={onStart}
          onStop={onStop}
          isActive={activeInstruction === "down"}
          style={{ minWidth: 44, minHeight: 36 }}
        />
      </div>

      {/* ── Keyboard hint ─────────────────────────────────────────────────── */}
      <div
        style={{
          marginLeft: "auto",
          fontSize: 9,
          letterSpacing: "0.1em",
          textTransform: "uppercase",
          color: "var(--d-text-dim)",
          textAlign: "right",
          flexShrink: 0,
        }}
        aria-label="Keyboard shortcut hint"
      >
        {dict.pilot.keyboardHint}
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

  // ── Phase 4: WebSocket connection ────────────────────────────────────────────
  // The hook manages the WS lifecycle, registration, latency ping, and reconnect.
  const {
    status: wsStatus,
    latencyMs,
    sendInstruction: wsSendInstruction,
    disconnect: wsDisconnect,
  } = useROVConnection(rov.token);

  // ── UI state ────────────────────────────────────────────────────────────────
  const [activeCamera, setActiveCamera] = useState<CameraId>("cam1");
  const [activeInstruction, setActiveInstruction] =
    useState<Instruction | null>(null);
  // Motor thrust — Phase 4+: will be driven by telemetry from the relay
  const [motors] = useState(INITIAL_MOTORS);

  // ── Instruction callbacks ────────────────────────────────────────────────────
  /**
   * Called when a control button is pressed or a key is held.
   * Updates the active instruction visually and forwards it to the relay.
   */
  const handleInstructionStart = useCallback(
    (instruction: Instruction) => {
      setActiveInstruction(instruction);
      wsSendInstruction(instruction);
    },
    [wsSendInstruction]
  );

  /**
   * Called when a control button is released or a key is lifted.
   * Sends a 'stop' command and clears the active instruction highlight.
   */
  const handleInstructionStop = useCallback(() => {
    setActiveInstruction(null);
    wsSendInstruction("stop");
  }, [wsSendInstruction]);

  // ── Phase 3: keyboard controls ──────────────────────────────────────────────
  useKeyboardControls({
    onInstruction: (instruction) => {
      if (instruction === "stop") {
        handleInstructionStop();
      } else {
        handleInstructionStart(instruction);
      }
    },
    enabled: true,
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
          dict={dict}
          onDisconnect={handleDisconnect}
        />

        {/* ── Middle content: feed fills everything, overlays on top ── */}
        <FeedArea
          activeCamera={activeCamera}
          onSelectCamera={setActiveCamera}
          dict={dict}
        />

        {/* ── Controls bar ── */}
        <ControlsSection
          activeInstruction={activeInstruction}
          onStart={handleInstructionStart}
          onStop={handleInstructionStop}
          motors={motors}
          dict={dict}
        />
      </div>
    </>
  );
}
