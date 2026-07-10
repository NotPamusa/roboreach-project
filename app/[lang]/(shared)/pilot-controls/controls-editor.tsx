/**
 * app/[lang]/(shared)/pilot-controls/controls-editor.tsx
 *
 * The interactive controls editor. One page, three ideas:
 *
 *   1. You never start from nothing: a new setup begins as a copy of Basic
 *      or Advanced, then you rename labels, rebind keys, change the command
 *      strings, or swap a zone's widget (buttons <-> joystick / lever).
 *   2. The live preview at the bottom is the real thing: the same widgets
 *      the pilot HUD renders, wired to a console that prints the exact
 *      command / axes JSON the ROV would receive. Students see the protocol
 *      they will read back in their firmware.
 *   3. Sharing is by copy: "Share" mints a short-lived code (Supabase RPC),
 *      a classmate types it into "Import" and gets their own copy. JSON
 *      download / import covers backups and offline exchange.
 *
 * STOP is intentionally absent from the editor: it always exists on the HUD
 * and always sends the literal "stop" (safety is not configurable).
 *
 * All persistence goes through the browser Supabase client; RLS keeps every
 * row owner-only (see supabase/migrations/008_control_configs.sql).
 */

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Dictionary } from "../../dictionaries";
import { Joystick } from "@/components/controls/joystick";
import { Lever } from "@/components/controls/lever";
import { ControlButton } from "@/components/controls/control-button";
import {
  ACTIVE_CONFIG_STORAGE_KEY,
  type Axes,
  bindingFor,
  commandForSlot,
  type ControlsConfig,
  type ControlSlot,
  dominantSlot,
  getBuiltinConfigs,
  HORIZONTAL_SLOTS,
  MAX_COMMAND_LENGTH,
  MAX_KEYS_PER_SLOT,
  MAX_LABEL_LENGTH,
  MAX_NAME_LENGTH,
  NEUTRAL_AXES,
  type SavedControlsConfig,
  slotAxes,
  validateControlsConfig,
  VERTICAL_SLOTS,
} from "@/lib/controls/config";

// ─── Small shared styles ──────────────────────────────────────────────────────

/** Tracked-uppercase section label, the instrument-readout style. */
const sectionLabel: React.CSSProperties = {
  fontSize: 10,
  fontWeight: 500,
  letterSpacing: "0.12em",
  textTransform: "uppercase",
  color: "var(--d-text-dim)",
};

/** Text input matching the deep-sea form styling. */
const inputStyle: React.CSSProperties = {
  background: "#090e1a",
  border: "0.5px solid var(--d-border)",
  borderRadius: 6,
  color: "var(--d-text-muted)",
  fontSize: 12,
  padding: "6px 9px",
  outline: "none",
  width: "100%",
};

/** Card container, one visual step above the page surface. */
const cardStyle: React.CSSProperties = {
  background: "var(--d-surface)",
  border: "0.5px solid var(--d-border)",
  borderRadius: 10,
  padding: 16,
  display: "flex",
  flexDirection: "column",
  gap: 12,
};

/** Human-friendly display for a KeyboardEvent.key value. */
function keyDisplayName(key: string): string {
  switch (key) {
    case " ":
      return "SPACE";
    case "ArrowUp":
      return "↑";
    case "ArrowDown":
      return "↓";
    case "ArrowLeft":
      return "←";
    case "ArrowRight":
      return "→";
    default:
      return key.toUpperCase();
  }
}

/** Compact action button (the editor's Save / Share / Delete row). */
function ActionButton({
  id,
  label,
  onClick,
  tone = "default",
  disabled,
}: {
  id: string;
  label: string;
  onClick: () => void;
  tone?: "default" | "primary" | "danger";
  disabled?: boolean;
}) {
  const colors =
    tone === "primary"
      ? {
          background: "rgba(26,110,181,0.35)",
          border: "var(--d-blue-bright)",
          color: "#e0f0ff",
        }
      : tone === "danger"
      ? {
          background: "rgba(139,32,32,0.25)",
          border: "var(--d-red-bright)",
          color: "#f87171",
        }
      : {
          background: "var(--d-card)",
          border: "var(--d-border-bright)",
          color: "var(--d-text-muted)",
        };
  return (
    <button
      id={id}
      onClick={onClick}
      disabled={disabled}
      style={{
        padding: "6px 12px",
        borderRadius: 6,
        fontSize: 10,
        fontWeight: 500,
        letterSpacing: "0.08em",
        textTransform: "uppercase",
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.45 : 1,
        background: colors.background,
        border: `0.5px solid ${colors.border}`,
        color: colors.color,
        transition: "opacity 0.15s, background 0.15s",
      }}
    >
      {label}
    </button>
  );
}

// ─── Main editor ──────────────────────────────────────────────────────────────

/** One line of the "what the ROV hears" console. */
interface ConsoleLine {
  seq: number;
  text: string;
}

/** How many console lines to keep. */
const MAX_CONSOLE_LINES = 8;

export function ControlsEditor({
  dict,
  initialConfigs,
}: {
  dict: Dictionary;
  /** The visitor's saved configs, fetched and validated by page.tsx. */
  initialConfigs: SavedControlsConfig[];
}) {
  const t = dict.controlsEditor;
  const supabase = useMemo(() => createClient(), []);
  const builtins = useMemo(() => getBuiltinConfigs(dict.pilot), [dict]);

  // ── State ───────────────────────────────────────────────────────────────────
  const [configs, setConfigs] = useState<SavedControlsConfig[]>(initialConfigs);
  // The working copy being edited, or null before anything is picked.
  const [draft, setDraft] = useState<ControlsConfig | null>(null);
  // The saved row the draft came from; null while the draft is brand new.
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  // Which action is running against Supabase, to disable double-clicks.
  const [busy, setBusy] = useState<string | null>(null);
  // One-line feedback under the action bar (save errors, import results).
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  // The share code minted for the current config, shown until deselected.
  const [shareCode, setShareCode] = useState<string | null>(null);
  // Slot currently waiting for a key press to bind, or null.
  const [capturing, setCapturing] = useState<ControlSlot | null>(null);
  // Share-code import field in the sidebar.
  const [importCode, setImportCode] = useState("");
  // "What the ROV hears" console lines, newest last.
  const [consoleLines, setConsoleLines] = useState<ConsoleLine[]>([]);
  const consoleSeqRef = useRef(0);

  // The active config on the pilot page (localStorage), to badge the list.
  const [activeId, setActiveId] = useState<string | null>(null);
  useEffect(() => {
    // localStorage is unavailable during SSR, so this must run post-mount,
    // which is exactly what an effect is; the lint rule dislikes the
    // setState but there is no render-time alternative here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setActiveId(window.localStorage.getItem(ACTIVE_CONFIG_STORAGE_KEY));
  }, []);

  // ── Draft helpers ───────────────────────────────────────────────────────────

  /** Replace the draft (deep copy so list rows are never mutated). */
  const openDraft = useCallback(
    (config: ControlsConfig, fromId: string | null) => {
      setDraft(structuredClone(config));
      setSourceId(fromId);
      setDirty(fromId === null);
      setShareCode(null);
      setNotice(null);
      setCapturing(null);
    },
    []
  );

  /** Apply a mutation to the draft and mark it dirty. */
  const updateDraft = useCallback((mutate: (d: ControlsConfig) => void) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = structuredClone(prev);
      mutate(next);
      return next;
    });
    setDirty(true);
    setNotice(null);
  }, []);

  /** Every key currently bound in the draft (for duplicate checks). */
  const takenKeys = useMemo(() => {
    const keys = new Set<string>();
    if (draft) {
      for (const slot of [...HORIZONTAL_SLOTS, ...VERTICAL_SLOTS]) {
        for (const k of bindingFor(draft, slot).keys) keys.add(k);
      }
    }
    return keys;
  }, [draft]);

  // ── Key capture ─────────────────────────────────────────────────────────────
  // While `capturing` names a slot, the next physical key press becomes one
  // of its bindings. Escape cancels; keys already used elsewhere are refused.
  useEffect(() => {
    if (capturing === null) return;
    const slot = capturing;

    const handler = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setCapturing(null);
      if (e.key === "Escape") return;
      // Canonical form, mirroring the keyboard hook: single characters
      // lowercased, named keys as-is.
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (takenKeys.has(key)) {
        setNotice({ ok: false, text: t.keyInUse });
        return;
      }
      updateDraft((d) => {
        const b = bindingFor(d, slot);
        if (b.keys.length < MAX_KEYS_PER_SLOT) b.keys.push(key);
      });
    };

    window.addEventListener("keydown", handler, { capture: true });
    return () => window.removeEventListener("keydown", handler, { capture: true });
  }, [capturing, takenKeys, updateDraft, t.keyInUse]);

  // ── Live preview wiring ─────────────────────────────────────────────────────
  // Mirrors the pilot HUD's unified emit model, but instead of a WebSocket
  // the output goes to the console card, so students can watch the exact
  // JSON their firmware will receive. Nothing here talks to a real ROV.
  const previewButtonSlotRef = useRef<ControlSlot | null>(null);
  const previewAnalogRef = useRef<Axes>({ ...NEUTRAL_AXES });
  const previewLastCommandRef = useRef("stop");
  const previewLastAxesLogRef = useRef(0);
  const [previewLever, setPreviewLever] = useState(0);
  const [previewActiveSlot, setPreviewActiveSlot] = useState<
    ControlSlot | "stop" | null
  >(null);
  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  });

  const logLine = useCallback((payload: object) => {
    setConsoleLines((prev) =>
      [
        ...prev,
        { seq: ++consoleSeqRef.current, text: JSON.stringify(payload) },
      ].slice(-MAX_CONSOLE_LINES)
    );
  }, []);

  const previewEmit = useCallback(
    (forceAxesLog = false) => {
      const config = draftRef.current;
      if (!config) return;
      const button = slotAxes(previewButtonSlotRef.current);
      const analog = previewAnalogRef.current;
      const clamp = (v: number) => Math.min(1, Math.max(-1, v));
      const merged: Axes = {
        x: clamp(button.x + analog.x),
        y: 0,
        z: clamp(button.z + analog.z),
        yaw: clamp(button.yaw + analog.yaw),
      };
      const round = (v: number) => Math.round(v * 100) / 100;

      const slot = previewButtonSlotRef.current ?? dominantSlot(merged);
      const command = commandForSlot(config, slot);
      const commandChanged = command !== previewLastCommandRef.current;

      // The wire streams axes on change up to ~10 Hz; the console does the
      // same so a joystick sweep reads as a handful of lines, not a flood.
      const now = performance.now();
      if (forceAxesLog || commandChanged || now - previewLastAxesLogRef.current > 120) {
        previewLastAxesLogRef.current = now;
        logLine({
          type: "axes",
          x: round(merged.x),
          y: 0,
          z: round(merged.z),
          yaw: round(merged.yaw),
        });
      }
      if (commandChanged) {
        previewLastCommandRef.current = command;
        logLine({ type: "command", action: command });
      }
      setPreviewActiveSlot(slot);
    },
    [logLine]
  );

  const previewSlotPress = useCallback(
    (slot: ControlSlot) => {
      previewButtonSlotRef.current = slot;
      previewEmit(true);
    },
    [previewEmit]
  );
  const previewSlotRelease = useCallback(() => {
    previewButtonSlotRef.current = null;
    previewEmit(true);
  }, [previewEmit]);
  const previewJoystickChange = useCallback(
    (x: number, yaw: number) => {
      previewAnalogRef.current = { ...previewAnalogRef.current, x, yaw };
      previewEmit();
    },
    [previewEmit]
  );
  const previewJoystickRelease = useCallback(() => {
    previewAnalogRef.current = { ...previewAnalogRef.current, x: 0, yaw: 0 };
    previewEmit(true);
  }, [previewEmit]);
  const previewLeverChange = useCallback(
    (z: number) => {
      setPreviewLever(z);
      previewAnalogRef.current = { ...previewAnalogRef.current, z };
      previewEmit();
    },
    [previewEmit]
  );
  const previewStop = useCallback(() => {
    previewButtonSlotRef.current = null;
    previewAnalogRef.current = { ...NEUTRAL_AXES };
    previewLastCommandRef.current = "stop";
    setPreviewLever(0);
    setPreviewActiveSlot("stop");
    logLine({ type: "command", action: "stop" });
    logLine({ type: "axes", x: 0, y: 0, z: 0, yaw: 0 });
  }, [logLine]);

  // ── Supabase actions ────────────────────────────────────────────────────────

  /** Validate and persist the draft (update the source row, or insert). */
  const handleSave = useCallback(async () => {
    if (!draft || busy) return;
    const valid = validateControlsConfig(draft);
    if (!valid) {
      setNotice({ ok: false, text: t.errorInvalid });
      return;
    }
    setBusy("save");
    try {
      if (sourceId) {
        const { error } = await supabase
          .from("control_configs")
          .update({ name: valid.name, config: valid })
          .eq("id", sourceId);
        if (error) throw error;
        setConfigs((prev) =>
          prev.map((c) =>
            c.id === sourceId ? { ...c, name: valid.name, config: valid } : c
          )
        );
      } else {
        const { data, error } = await supabase
          .from("control_configs")
          .insert({ name: valid.name, config: valid })
          .select("id")
          .single();
        if (error) throw error;
        setSourceId(data.id);
        setConfigs((prev) => [
          { id: data.id, name: valid.name, config: valid },
          ...prev,
        ]);
      }
      setDraft(valid);
      setDirty(false);
      setNotice({ ok: true, text: t.saved });
    } catch {
      setNotice({ ok: false, text: t.errorSave });
    } finally {
      setBusy(null);
    }
  }, [draft, busy, sourceId, supabase, t]);

  /** Delete the selected saved config. */
  const handleDelete = useCallback(async () => {
    if (!sourceId || busy) return;
    if (!window.confirm(t.confirmDelete)) return;
    setBusy("delete");
    try {
      const { error } = await supabase
        .from("control_configs")
        .delete()
        .eq("id", sourceId);
      if (error) throw error;
      setConfigs((prev) => prev.filter((c) => c.id !== sourceId));
      setDraft(null);
      setSourceId(null);
      setDirty(false);
      setShareCode(null);
    } catch {
      setNotice({ ok: false, text: t.errorSave });
    } finally {
      setBusy(null);
    }
  }, [sourceId, busy, supabase, t]);

  /** Mint (or refresh) a share code for the selected saved config. */
  const handleShare = useCallback(async () => {
    if (!sourceId || busy) return;
    setBusy("share");
    try {
      const { data, error } = await supabase.rpc("share_control_config", {
        p_config_id: sourceId,
      });
      if (error) throw error;
      setShareCode(data as string);
      setNotice(null);
    } catch {
      setNotice({ ok: false, text: t.errorSave });
    } finally {
      setBusy(null);
    }
  }, [sourceId, busy, supabase, t]);

  /** Import a classmate's config by share code (server makes a copy). */
  const handleImportCode = useCallback(async () => {
    const code = importCode.trim();
    if (!code || busy) return;
    setBusy("import");
    try {
      const { data: newId, error } = await supabase.rpc(
        "import_control_config",
        { p_code: code }
      );
      if (error) throw error;
      // Fetch the copy so the list and editor show it right away.
      const { data: row, error: fetchError } = await supabase
        .from("control_configs")
        .select("id, name, config")
        .eq("id", newId as string)
        .single();
      if (fetchError) throw fetchError;
      const config = validateControlsConfig(row.config);
      if (!config) throw new Error("invalid config blob");
      setConfigs((prev) => [{ id: row.id, name: row.name, config }, ...prev]);
      openDraft(config, row.id);
      setImportCode("");
      setNotice({ ok: true, text: t.imported });
    } catch {
      setNotice({ ok: false, text: t.errorImportCode });
    } finally {
      setBusy(null);
    }
  }, [importCode, busy, supabase, openDraft, t]);

  /** Remember this config as the active one on the pilot page. */
  const handleUse = useCallback(() => {
    if (!sourceId) return;
    try {
      window.localStorage.setItem(ACTIVE_CONFIG_STORAGE_KEY, sourceId);
      setActiveId(sourceId);
      setNotice({ ok: true, text: t.nowActive });
    } catch {
      setNotice({ ok: false, text: t.errorSave });
    }
  }, [sourceId, t]);

  /** Download the draft as a JSON file (backup / offline sharing). */
  const handleDownload = useCallback(() => {
    if (!draft) return;
    const blob = new Blob([JSON.stringify(draft, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${draft.name || "controls"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [draft]);

  /** Import a downloaded JSON file as a new (unsaved) draft. */
  const handleImportFile = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = ""; // allow picking the same file again later
      if (!file) return;
      file.text().then((text) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          setNotice({ ok: false, text: t.errorImportFile });
          return;
        }
        const config = validateControlsConfig(parsed);
        if (!config) {
          setNotice({ ok: false, text: t.errorImportFile });
          return;
        }
        openDraft(config, null);
      });
    },
    [openDraft, t.errorImportFile]
  );

  // ── Render pieces ───────────────────────────────────────────────────────────

  /** Slot rows for one zone: label, command, and key bindings. */
  const bindingRows = (slots: ControlSlot[], keysEditable: boolean) => {
    if (!draft) return null;
    const slotNames: Record<ControlSlot, string> = {
      forward: t.slotForward,
      backward: t.slotBackward,
      left: t.slotLeft,
      right: t.slotRight,
      up: t.slotUp,
      down: t.slotDown,
    };
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {/* Column headings */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "90px 1fr 1.3fr auto",
            gap: 8,
            alignItems: "center",
          }}
        >
          <span />
          <span style={{ ...sectionLabel, fontSize: 8 }}>{t.labelField}</span>
          <span style={{ ...sectionLabel, fontSize: 8 }}>{t.commandField}</span>
          {keysEditable ? (
            <span style={{ ...sectionLabel, fontSize: 8 }}>{t.keysField}</span>
          ) : (
            <span />
          )}
        </div>

        {slots.map((slot) => {
          const binding = bindingFor(draft, slot);
          return (
            <div
              key={slot}
              style={{
                display: "grid",
                gridTemplateColumns: "90px 1fr 1.3fr auto",
                gap: 8,
                alignItems: "center",
              }}
            >
              {/* Direction name (fixed physics, not editable) */}
              <span style={{ ...sectionLabel, fontSize: 9 }}>
                {slotNames[slot]}
              </span>

              {/* Button label (only meaningful for button widgets) */}
              <input
                aria-label={`${slotNames[slot]} ${t.labelField}`}
                value={binding.label}
                maxLength={MAX_LABEL_LENGTH}
                onChange={(e) =>
                  updateDraft((d) => {
                    bindingFor(d, slot).label = e.target.value;
                  })
                }
                style={inputStyle}
              />

              {/* Command string sent on the wire */}
              <input
                aria-label={`${slotNames[slot]} ${t.commandField}`}
                value={binding.command}
                maxLength={MAX_COMMAND_LENGTH}
                onChange={(e) =>
                  updateDraft((d) => {
                    bindingFor(d, slot).command = e.target.value;
                  })
                }
                style={{
                  ...inputStyle,
                  fontFamily: "var(--font-mono, monospace)",
                  // An empty command cannot be saved; make that visible.
                  borderColor:
                    binding.command.trim() === ""
                      ? "var(--d-red-bright)"
                      : "var(--d-border)",
                }}
              />

              {/* Key bindings: chips plus a capture button */}
              {keysEditable ? (
                <div
                  style={{
                    display: "flex",
                    gap: 4,
                    alignItems: "center",
                    flexWrap: "wrap",
                    minWidth: 150,
                  }}
                >
                  {binding.keys.map((key) => (
                    <button
                      key={key}
                      title={t.removeKey}
                      onClick={() =>
                        updateDraft((d) => {
                          const b = bindingFor(d, slot);
                          b.keys = b.keys.filter((k) => k !== key);
                        })
                      }
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        padding: "2px 7px",
                        borderRadius: 4,
                        fontSize: 10,
                        fontFamily: "var(--font-mono, monospace)",
                        background: "var(--d-card)",
                        border: "0.5px solid var(--d-border-bright)",
                        color: "var(--d-text-muted)",
                        cursor: "pointer",
                      }}
                    >
                      {keyDisplayName(key)}
                      <span aria-hidden="true" style={{ opacity: 0.5 }}>
                        ×
                      </span>
                    </button>
                  ))}
                  {binding.keys.length < MAX_KEYS_PER_SLOT && (
                    <button
                      onClick={() =>
                        setCapturing(capturing === slot ? null : slot)
                      }
                      style={{
                        padding: "2px 7px",
                        borderRadius: 4,
                        fontSize: 9,
                        letterSpacing: "0.06em",
                        textTransform: "uppercase",
                        background:
                          capturing === slot
                            ? "rgba(26,110,181,0.35)"
                            : "transparent",
                        border: `0.5px dashed ${
                          capturing === slot
                            ? "var(--d-blue-bright)"
                            : "var(--d-border-bright)"
                        }`,
                        color:
                          capturing === slot
                            ? "#e0f0ff"
                            : "var(--d-text-dim)",
                        cursor: "pointer",
                      }}
                    >
                      {capturing === slot ? t.pressAKey : t.addKey}
                    </button>
                  )}
                </div>
              ) : (
                <span style={{ fontSize: 9, color: "var(--d-text-dim)" }}>
                  —
                </span>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  /** Two-segment widget switch for one zone. */
  const widgetSwitch = (
    zone: "horizontal" | "vertical",
    options: [string, string],
    labels: [string, string]
  ) => {
    if (!draft) return null;
    const current = draft[zone].widget;
    return (
      <div
        role="group"
        style={{
          display: "inline-flex",
          padding: 2,
          gap: 2,
          borderRadius: 6,
          background: "var(--d-card)",
          border: "0.5px solid var(--d-border-bright)",
          alignSelf: "flex-start",
        }}
      >
        {options.map((widget, i) => {
          const selected = current === widget;
          return (
            <button
              key={widget}
              aria-pressed={selected}
              onClick={() =>
                updateDraft((d) => {
                  // The union type is per zone; options always match it.
                  (d[zone] as { widget: string }).widget = widget;
                })
              }
              style={{
                padding: "3px 10px",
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
                transition: "background 0.15s, color 0.15s",
              }}
            >
              {labels[i]}
            </button>
          );
        })}
      </div>
    );
  };

  const canSave =
    draft !== null &&
    dirty &&
    draft.name.trim() !== "" &&
    [...HORIZONTAL_SLOTS, ...VERTICAL_SLOTS].every(
      (slot) => bindingFor(draft, slot).command.trim() !== ""
    );

  // ── Page layout ─────────────────────────────────────────────────────────────
  return (
    <div className="w-full max-w-5xl mx-auto px-6 py-10 flex flex-col gap-6">
      {/* Title */}
      <div>
        <h1
          className="text-xl font-medium"
          style={{ color: "var(--d-text)", letterSpacing: "0.02em" }}
        >
          {t.title}
        </h1>
        <p style={{ fontSize: 12, color: "var(--d-text-muted)", marginTop: 4 }}>
          {t.intro}
        </p>
      </div>

      <div className="flex flex-col md:flex-row gap-6 items-start">
        {/* ── Sidebar: saved setups + import ──────────────────────────────── */}
        <div
          style={{ ...cardStyle, width: 230, flexShrink: 0 }}
          className="w-full md:w-[230px]"
        >
          <span style={sectionLabel}>{t.mySetups}</span>

          {configs.length === 0 ? (
            <span style={{ fontSize: 11, color: "var(--d-text-dim)" }}>
              {t.noSetups}
            </span>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              {configs.map((c) => {
                const selected = c.id === sourceId;
                return (
                  <button
                    key={c.id}
                    onClick={() => openDraft(c.config, c.id)}
                    style={{
                      textAlign: "left",
                      padding: "6px 9px",
                      borderRadius: 6,
                      fontSize: 12,
                      cursor: "pointer",
                      border: "0.5px solid",
                      borderColor: selected
                        ? "var(--d-blue-bright)"
                        : "transparent",
                      background: selected
                        ? "rgba(26,110,181,0.25)"
                        : "transparent",
                      color: selected ? "#e0f0ff" : "var(--d-text-muted)",
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <span
                      style={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        flex: 1,
                      }}
                    >
                      {c.name}
                    </span>
                    {c.id === activeId && (
                      <span
                        title={t.nowActive}
                        style={{
                          fontSize: 8,
                          letterSpacing: "0.08em",
                          color: "var(--d-green-bright)",
                          border: "0.5px solid var(--d-green-bright)",
                          borderRadius: 99,
                          padding: "1px 5px",
                          flexShrink: 0,
                        }}
                      >
                        {t.activeBadge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div style={{ height: 0.5, background: "var(--d-border)" }} />

          {/* New drafts always start from a working preset */}
          <span style={sectionLabel}>{t.newSetup}</span>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <ActionButton
              id="editor-new-basic"
              label={t.newFromBasic}
              onClick={() =>
                openDraft({ ...structuredClone(builtins.basic), name: t.defaultName }, null)
              }
            />
            <ActionButton
              id="editor-new-advanced"
              label={t.newFromAdvanced}
              onClick={() =>
                openDraft(
                  { ...structuredClone(builtins.advanced), name: t.defaultName },
                  null
                )
              }
            />
          </div>

          <div style={{ height: 0.5, background: "var(--d-border)" }} />

          {/* Import by share code */}
          <span style={sectionLabel}>{t.importTitle}</span>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              aria-label={t.importTitle}
              value={importCode}
              onChange={(e) => setImportCode(e.target.value.toUpperCase())}
              placeholder={t.importPlaceholder}
              maxLength={8}
              style={{
                ...inputStyle,
                fontFamily: "var(--font-mono, monospace)",
                letterSpacing: "0.15em",
                textTransform: "uppercase",
              }}
            />
            <ActionButton
              id="editor-import-code"
              label={t.importButton}
              onClick={handleImportCode}
              disabled={importCode.trim() === "" || busy !== null}
            />
          </div>

          {/* Import from a downloaded JSON file */}
          <label
            style={{
              fontSize: 10,
              letterSpacing: "0.06em",
              textTransform: "uppercase",
              color: "var(--d-text-dim)",
              cursor: "pointer",
              textDecoration: "underline",
              textUnderlineOffset: 3,
            }}
          >
            {t.importFile}
            <input
              type="file"
              accept="application/json,.json"
              onChange={handleImportFile}
              style={{ display: "none" }}
            />
          </label>
        </div>

        {/* ── Editor panel ────────────────────────────────────────────────── */}
        {draft === null ? (
          <div
            style={{
              ...cardStyle,
              flex: 1,
              alignItems: "center",
              justifyContent: "center",
              minHeight: 220,
            }}
          >
            <span style={{ fontSize: 12, color: "var(--d-text-dim)" }}>
              {t.pickSomething}
            </span>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 16, flex: 1, minWidth: 0 }}>
            {/* Name + actions */}
            <div style={cardStyle}>
              <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 180, display: "flex", flexDirection: "column", gap: 4 }}>
                  <span style={sectionLabel}>{t.nameField}</span>
                  <input
                    aria-label={t.nameField}
                    value={draft.name}
                    maxLength={MAX_NAME_LENGTH}
                    onChange={(e) =>
                      updateDraft((d) => {
                        d.name = e.target.value;
                      })
                    }
                    style={inputStyle}
                  />
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <ActionButton
                    id="editor-save"
                    label={busy === "save" ? "…" : t.save}
                    onClick={handleSave}
                    tone="primary"
                    disabled={!canSave || busy !== null}
                  />
                  <ActionButton
                    id="editor-use"
                    label={sourceId === activeId && sourceId !== null ? t.activeBadge : t.use}
                    onClick={handleUse}
                    disabled={sourceId === null || dirty || sourceId === activeId}
                  />
                  <ActionButton
                    id="editor-share"
                    label={busy === "share" ? "…" : t.share}
                    onClick={handleShare}
                    disabled={sourceId === null || dirty || busy !== null}
                  />
                  <ActionButton
                    id="editor-duplicate"
                    label={t.duplicate}
                    onClick={() => {
                      openDraft(
                        { ...structuredClone(draft), name: `${draft.name} ${t.copySuffix}`.slice(0, MAX_NAME_LENGTH) },
                        null
                      );
                      setDirty(true);
                    }}
                  />
                  <ActionButton
                    id="editor-download"
                    label={t.download}
                    onClick={handleDownload}
                  />
                  <ActionButton
                    id="editor-delete"
                    label={t.delete}
                    onClick={handleDelete}
                    tone="danger"
                    disabled={sourceId === null || busy !== null}
                  />
                </div>
              </div>

              {/* Status line: dirty marker, notices, share code */}
              <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                {dirty && (
                  <span style={{ fontSize: 10, color: "var(--d-amber-bright)" }}>
                    {t.unsaved}
                  </span>
                )}
                {notice && (
                  <span
                    role="status"
                    style={{
                      fontSize: 10,
                      color: notice.ok
                        ? "var(--d-green-bright)"
                        : "var(--d-red-bright)",
                    }}
                  >
                    {notice.text}
                  </span>
                )}
                {shareCode && (
                  <span style={{ fontSize: 11, color: "var(--d-text-muted)", display: "inline-flex", gap: 8, alignItems: "center" }}>
                    {t.shareExplain}
                    <span
                      style={{
                        fontFamily: "var(--font-mono, monospace)",
                        fontSize: 14,
                        letterSpacing: "0.2em",
                        color: "var(--d-green-bright)",
                        background: "var(--d-card)",
                        border: "0.5px solid var(--d-border-bright)",
                        borderRadius: 4,
                        padding: "2px 8px",
                      }}
                    >
                      {shareCode}
                    </span>
                  </span>
                )}
              </div>
            </div>

            {/* Horizontal drive zone */}
            <div style={cardStyle}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={sectionLabel}>{t.horizontalZone}</span>
                {widgetSwitch(
                  "horizontal",
                  ["pad", "joystick"],
                  [t.widgetButtons, dict.pilot.joystickLabel]
                )}
              </div>
              {bindingRows(HORIZONTAL_SLOTS, draft.horizontal.widget === "pad")}
              {draft.horizontal.widget === "joystick" && (
                <span style={{ fontSize: 10, color: "var(--d-text-dim)" }}>
                  {t.analogNote}
                </span>
              )}
            </div>

            {/* Vertical drive zone */}
            <div style={cardStyle}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={sectionLabel}>{t.verticalZone}</span>
                {widgetSwitch(
                  "vertical",
                  ["buttons", "lever"],
                  [t.widgetButtons, t.widgetLever]
                )}
              </div>
              {bindingRows(VERTICAL_SLOTS, draft.vertical.widget === "buttons")}
              {draft.vertical.widget === "lever" && (
                <span style={{ fontSize: 10, color: "var(--d-text-dim)" }}>
                  {t.analogNote}
                </span>
              )}
            </div>

            {/* Live preview + wire console */}
            <div style={cardStyle}>
              <span style={sectionLabel}>{t.previewTitle}</span>
              <span style={{ fontSize: 10, color: "var(--d-text-dim)", marginTop: -6 }}>
                {t.previewHint}
              </span>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 20,
                  flexWrap: "wrap",
                  padding: "10px 0",
                }}
              >
                {/* Horizontal zone preview */}
                {draft.horizontal.widget === "joystick" ? (
                  <Joystick
                    label={dict.pilot.joystickLabel}
                    onChange={previewJoystickChange}
                    onRelease={previewJoystickRelease}
                    disabled={false}
                  />
                ) : (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(3, 44px)",
                      gridTemplateRows: "repeat(2, 36px)",
                      gap: 4,
                    }}
                  >
                    <div />
                    <ControlButton
                      id="editor-preview-fwd"
                      label={bindingFor(draft, "forward").label}
                      onPress={() => previewSlotPress("forward")}
                      onRelease={previewSlotRelease}
                      isActive={previewActiveSlot === "forward"}
                    />
                    <div />
                    <ControlButton
                      id="editor-preview-left"
                      label={bindingFor(draft, "left").label}
                      onPress={() => previewSlotPress("left")}
                      onRelease={previewSlotRelease}
                      isActive={previewActiveSlot === "left"}
                    />
                    <ControlButton
                      id="editor-preview-back"
                      label={bindingFor(draft, "backward").label}
                      onPress={() => previewSlotPress("backward")}
                      onRelease={previewSlotRelease}
                      isActive={previewActiveSlot === "backward"}
                    />
                    <ControlButton
                      id="editor-preview-right"
                      label={bindingFor(draft, "right").label}
                      onPress={() => previewSlotPress("right")}
                      onRelease={previewSlotRelease}
                      isActive={previewActiveSlot === "right"}
                    />
                  </div>
                )}

                {/* STOP: always present, never editable */}
                <ControlButton
                  id="editor-preview-stop"
                  label={dict.pilot.stop}
                  onPress={previewStop}
                  onRelease={() => {}}
                  isActive={previewActiveSlot === "stop"}
                  variant="stop"
                  style={{ minWidth: 72, minHeight: 52 }}
                />

                {/* Vertical zone preview */}
                {draft.vertical.widget === "lever" ? (
                  <Lever
                    label={dict.pilot.leverLabel}
                    value={previewLever}
                    onChange={previewLeverChange}
                    disabled={false}
                  />
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <ControlButton
                      id="editor-preview-up"
                      label={bindingFor(draft, "up").label}
                      onPress={() => previewSlotPress("up")}
                      onRelease={previewSlotRelease}
                      isActive={previewActiveSlot === "up"}
                      style={{ minWidth: 44, minHeight: 36 }}
                    />
                    <ControlButton
                      id="editor-preview-down"
                      label={bindingFor(draft, "down").label}
                      onPress={() => previewSlotPress("down")}
                      onRelease={previewSlotRelease}
                      isActive={previewActiveSlot === "down"}
                      style={{ minWidth: 44, minHeight: 36 }}
                    />
                  </div>
                )}

                {/* Wire console: the exact JSON the ROV would receive */}
                <div
                  style={{
                    flex: 1,
                    minWidth: 240,
                    alignSelf: "stretch",
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                    background: "#040d18",
                    border: "0.5px solid var(--d-border)",
                    borderRadius: 8,
                    padding: "8px 10px",
                  }}
                >
                  <span style={{ ...sectionLabel, fontSize: 8 }}>
                    {t.consoleTitle}
                  </span>
                  <div
                    style={{
                      fontFamily: "var(--font-mono, monospace)",
                      fontSize: 10,
                      color: "var(--d-text-muted)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 2,
                      overflow: "hidden",
                    }}
                  >
                    {consoleLines.length === 0 ? (
                      <span style={{ color: "var(--d-text-dim)" }}>
                        {t.consoleEmpty}
                      </span>
                    ) : (
                      consoleLines.map((line) => (
                        <span
                          key={line.seq}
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
              </div>

              {/* Fixed safety note */}
              <span style={{ fontSize: 9, color: "var(--d-text-dim)" }}>
                {t.stopNote}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
