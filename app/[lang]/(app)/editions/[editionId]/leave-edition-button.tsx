/**
 * app/[lang]/(app)/editions/[editionId]/leave-edition-button.tsx
 *
 * Client action for a student to leave the edition they belong to.
 * Deletes their own edition_members row, which the "self leave" RLS
 * policy allows, and a database trigger then removes them from any team
 * of that edition too.
 *
 * On success it navigates to the editions browse page: leaving only
 * makes sense when the student wants to switch, so landing them on the
 * list of editions is the natural next step.
 */

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ConfirmButton } from "@/components/confirm-button";

interface LeaveEditionButtonProps {
  editionId: string;
  lang: string;
  /** Current user's id, needed for the edition_members delete */
  userId: string;
  labels: {
    leaveBtn: string;
    leaving: string;
    confirmBtn: string;
    cancelBtn: string;
    errorGeneric: string;
  };
}

export function LeaveEditionButton({
  editionId,
  lang,
  userId,
  labels,
}: LeaveEditionButtonProps) {
  const router = useRouter();
  const supabase = createClient();

  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLeave = async () => {
    setError(null);
    setLeaving(true);

    const { error: deleteError } = await supabase
      .from("edition_members")
      .delete()
      .eq("user_id", userId)
      .eq("edition_id", editionId);

    if (deleteError) {
      console.error("leave edition failed:", deleteError);
      setError(labels.errorGeneric);
      setLeaving(false);
      return;
    }

    router.push(`/${lang}/editions`);
  };

  return (
    <div className="flex flex-col gap-2">
      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-[rgba(139,32,32,0.3)] border border-d-red-bright text-[#f87171] text-sm"
        >
          {error}
        </div>
      )}
      <div>
        <ConfirmButton
          label={labels.leaveBtn}
          confirmLabel={labels.confirmBtn}
          cancelLabel={labels.cancelBtn}
          busyLabel={labels.leaving}
          busy={leaving}
          onConfirm={handleLeave}
        />
      </div>
    </div>
  );
}
