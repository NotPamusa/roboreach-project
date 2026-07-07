/**
 * app/[lang]/(app)/editions/[editionId]/manage/members-list.tsx
 *
 * Member roster of an edition with a kick action per row. Kicking
 * deletes the edition_members row; a database trigger then removes the
 * student from any team of this edition, so no extra cleanup is needed
 * here.
 *
 * The header has a refresh button for the live moment when students are
 * joining: the teacher projects the code and taps refresh to watch the
 * roster grow. The teacher's own row shows a "you" chip instead of a
 * kick button to avoid self removal by accident.
 */

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { SectionLabel } from "@/components/section-label";
import { Chip } from "@/components/chip";
import { ConfirmButton } from "@/components/confirm-button";

export interface MemberItem {
  userId: string;
  username: string;
  fullName: string | null;
  joinedAt: string;
  teamName: string | null;
}

interface MembersListProps {
  editionId: string;
  currentUserId: string;
  members: MemberItem[];
  lang: string;
  labels: {
    membersLabel: string;
    membersEmpty: string;
    refreshBtn: string;
    refreshing: string;
    youChip: string;
    kickBtn: string;
    kicking: string;
    confirmLabel: string;
    cancelLabel: string;
    joinedOn: string;
    errorGeneric: string;
  };
}

export function MembersList({
  editionId,
  currentUserId,
  members,
  lang,
  labels,
}: MembersListProps) {
  const router = useRouter();
  const supabase = createClient();

  const [kickingId, setKickingId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRefresh = () => {
    setRefreshing(true);
    router.refresh();
    // router.refresh() gives no completion signal, so the spinner state
    // is cleared on a short timer once the new server render has landed.
    setTimeout(() => setRefreshing(false), 1000);
  };

  const handleKick = async (userId: string) => {
    setError(null);
    setKickingId(userId);

    const { error: deleteError } = await supabase
      .from("edition_members")
      .delete()
      .eq("edition_id", editionId)
      .eq("user_id", userId);

    if (deleteError) {
      console.error("kick member failed:", deleteError);
      setError(labels.errorGeneric);
      setKickingId(null);
      return;
    }

    setKickingId(null);
    router.refresh();
  };

  const joinedLabel = (joinedAt: string) =>
    labels.joinedOn.replace(
      "{date}",
      new Date(joinedAt).toLocaleDateString(lang)
    );

  return (
    <div>
      {/* Section label with the count, plus the refresh action */}
      <div className="flex items-center justify-between mb-2">
        <SectionLabel>
          {labels.membersLabel} · {members.length}
        </SectionLabel>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="text-[11px] font-medium px-3 py-1 rounded border border-d-border text-d-text-muted hover:text-d-text transition-colors disabled:opacity-50"
        >
          {refreshing ? labels.refreshing : labels.refreshBtn}
        </button>
      </div>

      <div
        className="rounded-lg p-5"
        style={{
          background: "var(--d-card)",
          border: "0.5px solid var(--d-border)",
        }}
      >
        {error && (
          <div
            role="alert"
            className="mb-3 px-4 py-3 rounded-lg bg-[rgba(139,32,32,0.3)] border border-d-red-bright text-[#f87171] text-sm"
          >
            {error}
          </div>
        )}

        {members.length === 0 ? (
          <p className="text-[12px] text-d-text-muted">
            {labels.membersEmpty}
          </p>
        ) : (
          <div className="flex flex-col">
            {members.map((member, i) => (
              <div
                key={member.userId}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 first:pt-0 last:pb-0"
                style={
                  i > 0
                    ? { borderTop: "0.5px solid var(--d-border)" }
                    : undefined
                }
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-medium text-d-text truncate">
                      {member.username}
                    </span>
                    {member.teamName && (
                      <Chip variant="blue">{member.teamName}</Chip>
                    )}
                  </div>
                  <div className="text-[11px] text-d-text-muted truncate">
                    {member.fullName ? `${member.fullName} · ` : ""}
                    {joinedLabel(member.joinedAt)}
                  </div>
                </div>

                <div className="shrink-0">
                  {member.userId === currentUserId ? (
                    <Chip variant="green">{labels.youChip}</Chip>
                  ) : (
                    <ConfirmButton
                      label={labels.kickBtn}
                      confirmLabel={labels.confirmLabel}
                      cancelLabel={labels.cancelLabel}
                      busyLabel={labels.kicking}
                      busy={kickingId === member.userId}
                      onConfirm={() => handleKick(member.userId)}
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
