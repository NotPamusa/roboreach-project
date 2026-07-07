/**
 * app/[lang]/(app)/editions/[editionId]/manage/not-member-card.tsx
 *
 * Shown to a teacher who opens the manage page of an edition they are
 * not a member of. Managing an edition means being part of it (that is
 * how it appears on their Teaching dashboard), so instead of the full
 * management UI they get a one click way to add themselves.
 *
 * RLS allows teachers to insert edition_members rows directly, so this
 * is a plain insert followed by a refresh that reveals the full page.
 */

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

interface NotMemberCardProps {
  editionId: string;
  userId: string;
  labels: {
    notMemberTitle: string;
    notMemberBody: string;
    addMeBtn: string;
    addingMe: string;
    errorGeneric: string;
  };
}

export function NotMemberCard({
  editionId,
  userId,
  labels,
}: NotMemberCardProps) {
  const router = useRouter();
  const supabase = createClient();

  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleJoin = async () => {
    setError(null);
    setJoining(true);

    const { error: insertError } = await supabase
      .from("edition_members")
      .insert({ user_id: userId, edition_id: editionId });

    if (insertError) {
      console.error("add self to edition failed:", insertError);
      setError(labels.errorGeneric);
      setJoining(false);
      return;
    }

    // Keep the loading state while the refreshed server render replaces
    // this card with the full management UI.
    router.refresh();
  };

  return (
    <div
      className="rounded-lg p-5 flex flex-col gap-3"
      style={{
        background: "var(--d-card)",
        border: "0.5px solid var(--d-border)",
      }}
    >
      <div>
        <h2 className="text-[14px] font-medium text-d-text">
          {labels.notMemberTitle}
        </h2>
        <p className="text-[12px] text-d-text-muted leading-relaxed mt-1">
          {labels.notMemberBody}
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-[rgba(139,32,32,0.3)] border border-d-red-bright text-[#f87171] text-sm"
        >
          {error}
        </div>
      )}

      <button
        type="button"
        onClick={handleJoin}
        disabled={joining}
        className="self-start px-4 py-2 rounded-md bg-d-blue hover:bg-[#182a42] border border-d-blue-bright text-[#e0f0ff] hover:text-d-text text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {joining ? labels.addingMe : labels.addMeBtn}
      </button>
    </div>
  );
}
