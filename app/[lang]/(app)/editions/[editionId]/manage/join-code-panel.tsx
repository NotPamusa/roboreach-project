/**
 * app/[lang]/(app)/editions/[editionId]/manage/join-code-panel.tsx
 *
 * Join code management for an edition. The code is stored as plaintext
 * in the database (see migration 005) and teachers can read it back at
 * any time through the get_join_code RPC, so this panel always shows
 * the active code:
 *
 *   - The status box at the top is always visible: either the current
 *     code with copy and "project" buttons (the latter opens the
 *     fullscreen projection page in a new window), or a "no code yet"
 *     placeholder.
 *   - The status box also shows when the code expires, as a live
 *     countdown ("23h 58min") or "never" when no expiry is set.
 *   - The input is prefilled with a generated all-digit code, so it can
 *     be typed from a projected screen with zero ambiguity. Teachers
 *     can still edit it and type their own code before applying.
 */

"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

interface JoinCodePanelProps {
  editionId: string;
  /** Current locale, used to build the projection page link */
  lang: string;
  /** The currently active join code, or null when none is set */
  currentCode: string | null;
  /** ISO timestamp when the current code expires, or null for never */
  expiresAt: string | null;
  labels: {
    noCodeTitle: string;
    codeExpired: string;
    expiresInLabel: string;
    expiresNever: string;
    setCodeHint: string;
    rotateHint: string;
    newCodeLabel: string;
    editCodeHint: string;
    regenerateBtn: string;
    setCodeBtn: string;
    settingCode: string;
    shareCodeLabel: string;
    copyBtn: string;
    copiedBtn: string;
    projectBtn: string;
    clearBtn: string;
    clearingCode: string;
    errorNotAuthorized: string;
    errorEditionNotFound: string;
    errorGeneric: string;
  };
}

/**
 * Generated codes are digits only. Students type them from a projected
 * screen, and numbers are the easiest to read aloud and to type on any
 * keyboard layout, with no lookalike or case confusion at all.
 */
const CODE_LENGTH = 6;

/**
 * How long a freshly applied code stays valid, in milliseconds. Set to 24
 * hours so a code lasts a full workshop session and then expires on its own.
 */
const CODE_TTL_MS = 24 * 60 * 60 * 1000;

function generateCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += Math.floor(Math.random() * 10).toString();
  }
  return code;
}

/**
 * Human readable time until expiry, like "23h 58min" or "42min".
 * Returns null when the expiry moment is already in the past.
 */
function formatTimeLeft(expiresAt: string): string | null {
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (diffMs <= 0) return null;
  const hours = Math.floor(diffMs / 3_600_000);
  const minutes = Math.floor((diffMs % 3_600_000) / 60_000);
  return hours > 0 ? `${hours}h ${minutes}min` : `${minutes}min`;
}

export function JoinCodePanel({
  editionId,
  lang,
  currentCode,
  expiresAt,
  labels,
}: JoinCodePanelProps) {
  const router = useRouter();
  const supabase = createClient();

  const [draft, setDraft] = useState(generateCode);
  // Optimistic copy of a freshly applied code, shown while the server
  // refresh that updates the currentCode prop is still in flight.
  const [justApplied, setJustApplied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [copied, setCopied] = useState(false);

  const shownCode = justApplied ?? currentCode;

  // Re-render every 30 seconds while a code has an expiry, so the
  // countdown in the status box stays current without a reload.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!expiresAt) return;
    const id = setInterval(() => setTick((t) => t + 1), 30_000);
    return () => clearInterval(id);
  }, [expiresAt]);

  // SQLSTATE codes raised by rotate_join_code in the database.
  const errorByCode: Record<string, string> = {
    P0004: labels.errorNotAuthorized,
    P0005: labels.errorEditionNotFound,
  };

  const handleSetCode = async () => {
    const code = draft.trim();
    if (code.length === 0) return;

    setError(null);
    setSaving(true);

    // Codes expire 24 hours after they are applied. This is set here in the
    // call rather than forced by the database, so a workshop code stays valid
    // for a full session and then stops working on its own the next day.
    const expiresAt = new Date(Date.now() + CODE_TTL_MS).toISOString();

    const { error: rpcError } = await supabase.rpc("rotate_join_code", {
      p_edition_id: editionId,
      p_plaintext_code: code,
      p_expires_at: expiresAt,
    });

    if (rpcError) {
      console.error("rotate_join_code failed:", rpcError);
      setError(errorByCode[rpcError.code] ?? labels.errorGeneric);
      setSaving(false);
      return;
    }

    // Show the new code immediately and prepare a fresh draft for the
    // next rotation. The server refresh then updates the currentCode
    // and expiresAt props with the stored values.
    setJustApplied(code);
    setDraft(generateCode());
    setCopied(false);
    setSaving(false);
    router.refresh();
  };

  // Clear the code entirely so nobody can join. Passing a null code to
  // rotate_join_code sets join_code to NULL in the database, which makes
  // join_edition reject every attempt (its NULL check raises "Invalid
  // join code"). The expiry is cleared alongside it.
  const handleClearCode = async () => {
    setError(null);
    setClearing(true);

    const { error: rpcError } = await supabase.rpc("rotate_join_code", {
      p_edition_id: editionId,
      p_plaintext_code: null,
    });

    if (rpcError) {
      console.error("rotate_join_code (clear) failed:", rpcError);
      setError(errorByCode[rpcError.code] ?? labels.errorGeneric);
      setClearing(false);
      return;
    }

    // Drop the optimistic code so the status box falls back to the
    // "no code yet" placeholder, then let the server refresh confirm.
    setJustApplied(null);
    setCopied(false);
    setClearing(false);
    router.refresh();
  };

  const handleCopy = async () => {
    if (!shownCode) return;
    try {
      await navigator.clipboard.writeText(shownCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (copyError) {
      console.error("clipboard copy failed:", copyError);
    }
  };

  // Expiry readout for the status box. timeLeft is null when the code
  // never expires or when it has already expired.
  const timeLeft = expiresAt ? formatTimeLeft(expiresAt) : null;
  const expired = expiresAt !== null && timeLeft === null;

  return (
    <div
      className="rounded-lg p-5 flex flex-col gap-4"
      style={{
        background: "var(--d-card)",
        border: "0.5px solid var(--d-border)",
      }}
    >
      {/* Status box: always visible, projectable on a classroom screen */}
      <div
        className="rounded-lg py-6 px-4 flex flex-col items-center gap-3"
        style={{
          background: "#090e1a",
          border: "0.5px solid var(--d-border-bright)",
        }}
      >
        {shownCode ? (
          <>
            <div className="text-[10px] font-medium tracking-[0.1em] uppercase text-d-text-dim">
              {labels.shareCodeLabel}
            </div>
            <div className="font-mono text-5xl tracking-[0.35em] text-d-text text-center break-all pl-[0.35em]">
              {shownCode}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="px-3 py-1.5 rounded-md border border-d-border-bright text-[11px] font-medium text-d-text-muted hover:text-d-text transition-colors"
              >
                {copied ? labels.copiedBtn : labels.copyBtn}
              </button>
              {/* Opens the projectable fullscreen page in a new window,
                  with the code in big text and the student join tutorial */}
              <a
                href={`/${lang}/editions/${editionId}/project`}
                target="_blank"
                rel="noopener"
                className="px-3 py-1.5 rounded-md border border-d-border-bright text-[11px] font-medium text-d-text-muted hover:text-d-text transition-colors"
              >
                {labels.projectBtn}
              </a>
              {/* Clears the code so nobody can join until a new one is set */}
              <button
                type="button"
                onClick={handleClearCode}
                disabled={clearing}
                className="px-3 py-1.5 rounded-md border border-d-red-bright text-[11px] font-medium text-[#f87171] hover:text-[#fca5a5] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {clearing ? labels.clearingCode : labels.clearBtn}
              </button>
            </div>
          </>
        ) : (
          /* No code configured yet */
          <div className="text-[15px] text-d-text-dim text-center py-4">
            {labels.noCodeTitle}
          </div>
        )}

        {/* Expiry readout, only meaningful while a code exists */}
        {shownCode &&
          (expired ? (
            <div
              className="text-[11px] font-medium"
              style={{ color: "var(--d-red-bright)" }}
            >
              {labels.codeExpired}
            </div>
          ) : (
            <div
              className="text-[10px] font-medium tracking-[0.1em] uppercase text-d-text-dim"
              suppressHydrationWarning
            >
              {labels.expiresInLabel}: {timeLeft ?? labels.expiresNever}
            </div>
          ))}
      </div>

      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-[rgba(139,32,32,0.3)] border border-d-red-bright text-[#f87171] text-sm"
        >
          {error}
        </div>
      )}

      {/* Code entry: generated draft the teacher can edit before applying */}
      <div className="flex flex-col gap-2">
        <p className="text-[12px] text-d-text-muted leading-relaxed">
          {shownCode ? labels.rotateHint : labels.setCodeHint}
        </p>
        <div className="flex flex-wrap items-start gap-2">
          <div className="flex flex-col">
            <div className="text-[10px] text-d-text-dim mb-1">
              {labels.newCodeLabel}
            </div>
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value.toUpperCase())}
              maxLength={32}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              className="w-40 bg-[#090e1a] border border-d-border rounded-md px-3 py-2 font-mono text-sm tracking-widest text-d-text focus:outline-none focus:border-d-blue-bright"
            />
            <p className="text-[10px] text-d-text-dim mt-1 max-w-[220px]">
              {labels.editCodeHint}
            </p>
          </div>
          <div className="flex gap-2 mt-[19px]">
            <button
              type="button"
              onClick={() => setDraft(generateCode())}
              disabled={saving}
              className="px-3 py-2 rounded-md border border-d-border text-[12px] font-medium text-d-text-muted hover:text-d-text transition-colors disabled:opacity-50"
            >
              {labels.regenerateBtn}
            </button>
            <button
              type="button"
              onClick={handleSetCode}
              disabled={saving || draft.trim().length === 0}
              className="px-4 py-2 rounded-md bg-d-blue hover:bg-[#182a42] border border-d-blue-bright text-[#e0f0ff] hover:text-d-text text-[12px] font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? labels.settingCode : labels.setCodeBtn}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
