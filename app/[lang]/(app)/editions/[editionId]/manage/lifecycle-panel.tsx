/**
 * app/[lang]/(app)/editions/[editionId]/manage/lifecycle-panel.tsx
 *
 * Lifecycle controls for an edition:
 *
 *   - closed: blocks new joins even with a valid code. Toggled freely,
 *     no confirmation needed since it is fully reversible.
 *   - finished: purely informational flag shown as a chip around the
 *     app. Also freely toggled.
 *   - delete: admin only (RLS enforces it too). Cascades members and
 *     teams away, so it sits behind a ConfirmButton with a warning.
 */

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ConfirmButton } from "@/components/confirm-button";

interface LifecyclePanelProps {
  editionId: string;
  closed: boolean;
  finished: boolean;
  isAdmin: boolean;
  lang: string;
  labels: {
    closeBtn: string;
    reopenBtn: string;
    closedHint: string;
    openHint: string;
    finishBtn: string;
    unfinishBtn: string;
    finishedHint: string;
    dangerLabel: string;
    deleteEditionBtn: string;
    deleteEditionWarning: string;
    deletingEdition: string;
    confirmLabel: string;
    cancelLabel: string;
    errorGeneric: string;
  };
}

const toggleButtonClass =
  "self-start px-4 py-2 rounded-md border border-d-border-bright text-[12px] font-medium text-d-text-muted hover:text-d-text hover:bg-[#182a42] transition-colors disabled:opacity-50";

export function LifecyclePanel({
  editionId,
  closed,
  finished,
  isAdmin,
  lang,
  labels,
}: LifecyclePanelProps) {
  const router = useRouter();
  const supabase = createClient();

  const [togglingClosed, setTogglingClosed] = useState(false);
  const [togglingFinished, setTogglingFinished] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Flips one of the two boolean flags and refreshes the server render.
  const toggleFlag = async (
    flag: "closed" | "finished",
    value: boolean,
    setBusy: (busy: boolean) => void
  ) => {
    setError(null);
    setBusy(true);

    const { error: updateError } = await supabase
      .from("editions")
      .update({ [flag]: value })
      .eq("id", editionId);

    if (updateError) {
      console.error(`toggle ${flag} failed:`, updateError);
      setError(labels.errorGeneric);
      setBusy(false);
      return;
    }

    setBusy(false);
    router.refresh();
  };

  const handleDelete = async () => {
    setError(null);
    setDeleting(true);

    const { error: deleteError } = await supabase
      .from("editions")
      .delete()
      .eq("id", editionId);

    if (deleteError) {
      console.error("edition delete failed:", deleteError);
      setError(labels.errorGeneric);
      setDeleting(false);
      return;
    }

    // The edition is gone, so leave the page for the dashboard.
    router.push(`/${lang}/teaching`);
  };

  return (
    <div
      className="rounded-lg p-5 flex flex-col gap-4"
      style={{
        background: "var(--d-card)",
        border: "0.5px solid var(--d-border)",
      }}
    >
      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-[rgba(139,32,32,0.3)] border border-d-red-bright text-[#f87171] text-sm"
        >
          {error}
        </div>
      )}

      {/* Open or closed for new joins */}
      <div className="flex flex-col gap-1.5">
        <p className="text-[12px] text-d-text-muted leading-relaxed">
          {closed ? labels.closedHint : labels.openHint}
        </p>
        <button
          type="button"
          onClick={() => toggleFlag("closed", !closed, setTogglingClosed)}
          disabled={togglingClosed}
          className={toggleButtonClass}
        >
          {closed ? labels.reopenBtn : labels.closeBtn}
        </button>
      </div>

      <div style={{ height: "0.5px", background: "var(--d-border)" }} />

      {/* Finished flag */}
      <div className="flex flex-col gap-1.5">
        <p className="text-[12px] text-d-text-muted leading-relaxed">
          {labels.finishedHint}
        </p>
        <button
          type="button"
          onClick={() => toggleFlag("finished", !finished, setTogglingFinished)}
          disabled={togglingFinished}
          className={toggleButtonClass}
        >
          {finished ? labels.unfinishBtn : labels.finishBtn}
        </button>
      </div>

      {/* Danger zone, admins only (RLS blocks teachers regardless) */}
      {isAdmin && (
        <>
          <div style={{ height: "0.5px", background: "var(--d-border)" }} />
          <div className="flex flex-col gap-1.5">
            <div
              className="text-[10px] font-medium tracking-[0.1em] uppercase"
              style={{ color: "var(--d-red-bright)" }}
            >
              {labels.dangerLabel}
            </div>
            <p className="text-[12px] text-d-text-muted leading-relaxed">
              {labels.deleteEditionWarning}
            </p>
            <div className="self-start">
              <ConfirmButton
                label={labels.deleteEditionBtn}
                confirmLabel={labels.confirmLabel}
                cancelLabel={labels.cancelLabel}
                busyLabel={labels.deletingEdition}
                busy={deleting}
                onConfirm={handleDelete}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
