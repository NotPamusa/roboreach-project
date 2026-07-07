/**
 * components/confirm-button.tsx
 *
 * Two-stage inline confirmation button for destructive actions
 * (kick a member, delete a team, delete an edition). The app has no
 * modal component, and a dialog would be heavy for these quick actions,
 * so the button itself swaps in place to a Confirm / Cancel pair.
 *
 * If the user does nothing for a few seconds after arming, the button
 * reverts to its resting state so a stray click never lingers armed.
 */

"use client";

import { useEffect, useRef, useState } from "react";

interface ConfirmButtonProps {
  /** Resting label, e.g. "Kick" */
  label: string;
  /** Label of the armed confirm button, e.g. "Confirm" */
  confirmLabel: string;
  /** Label of the armed cancel button */
  cancelLabel: string;
  /** Label shown while the action is running, e.g. "Kicking..." */
  busyLabel: string;
  /** True while the caller's mutation is in flight */
  busy: boolean;
  /** Runs when the user confirms */
  onConfirm: () => void;
}

/** Milliseconds before an armed button reverts on its own */
const ARM_TIMEOUT_MS = 4000;

/* Red tint shared with the navbar logout button, matching the
 * "Emergency red" role of the design system. */
const dangerStyle: React.CSSProperties = {
  background: "rgba(139,32,32,0.15)",
  color: "var(--d-red-bright)",
  border: "0.5px solid rgba(239,68,68,0.25)",
};

const buttonClass =
  "text-[11px] font-medium px-3 py-1.5 rounded transition-colors hover:opacity-80 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap";

export function ConfirmButton({
  label,
  confirmLabel,
  cancelLabel,
  busyLabel,
  busy,
  onConfirm,
}: ConfirmButtonProps) {
  const [armed, setArmed] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Auto-revert a few seconds after arming.
  useEffect(() => {
    if (!armed) return;
    timeoutRef.current = setTimeout(() => setArmed(false), ARM_TIMEOUT_MS);
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [armed]);

  if (busy) {
    return (
      <button type="button" disabled className={buttonClass} style={dangerStyle}>
        {busyLabel}
      </button>
    );
  }

  if (armed) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            setArmed(false);
            onConfirm();
          }}
          className={buttonClass}
          style={{
            background: "rgba(139,32,32,0.4)",
            color: "#f87171",
            border: "0.5px solid var(--d-red-bright)",
          }}
        >
          {confirmLabel}
        </button>
        <button
          type="button"
          onClick={() => setArmed(false)}
          className={buttonClass}
          style={{
            background: "transparent",
            color: "var(--d-text-muted)",
            border: "0.5px solid var(--d-border)",
          }}
        >
          {cancelLabel}
        </button>
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setArmed(true)}
      className={buttonClass}
      style={dangerStyle}
    >
      {label}
    </button>
  );
}
