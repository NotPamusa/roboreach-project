/**
 * app/[lang]/(app)/editions/[editionId]/teams/[teamId]/team-members-panel.tsx
 *
 * Members card of the team page. Lists everyone in the team, and gives
 * the current user a leave button on their own row (two stage confirm,
 * matching every other destructive action in the app).
 *
 * Leaving deletes the caller's own team_members row, which RLS allows
 * for anyone on themselves. Afterwards the student is sent back to the
 * edition page, where they can join another team or create one.
 */

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { SectionLabel } from "@/components/section-label";
import { Chip } from "@/components/chip";
import { ConfirmButton } from "@/components/confirm-button";

interface MemberItem {
  userId: string;
  username: string;
  fullName: string | null;
}

interface TeamMembersPanelProps {
  teamId: string;
  editionId: string;
  lang: string;
  currentUserId: string;
  isTeamMember: boolean;
  members: MemberItem[];
  labels: {
    membersLabel: string;
    membersEmpty: string;
    youChip: string;
    leaveBtn: string;
    leaving: string;
    leaveHint: string;
    confirmBtn: string;
    cancelBtn: string;
    errorGeneric: string;
  };
}

export function TeamMembersPanel({
  teamId,
  editionId,
  lang,
  currentUserId,
  isTeamMember,
  members,
  labels,
}: TeamMembersPanelProps) {
  const router = useRouter();
  const supabase = createClient();

  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLeave = async () => {
    setError(null);
    setLeaving(true);

    const { error: deleteError } = await supabase
      .from("team_members")
      .delete()
      .eq("team_id", teamId)
      .eq("user_id", currentUserId);

    if (deleteError) {
      console.error("leave team failed:", deleteError);
      setError(labels.errorGeneric);
      setLeaving(false);
      return;
    }

    // Back to the edition page to pick or create another team.
    router.push(`/${lang}/editions/${editionId}`);
  };

  return (
    <div>
      <SectionLabel className="mb-2">{labels.membersLabel}</SectionLabel>

      <div
        className="rounded-lg p-5 flex flex-col gap-3"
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

        {members.length === 0 ? (
          <p className="text-[12px] text-d-text-muted">
            {labels.membersEmpty}
          </p>
        ) : (
          <div className="flex flex-col">
            {members.map((member, i) => (
              <div
                key={member.userId}
                className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0"
                style={
                  i > 0
                    ? { borderTop: "0.5px solid var(--d-border)" }
                    : undefined
                }
              >
                <div className="min-w-0 flex-1">
                  <span className="text-[13px] font-medium text-d-text truncate">
                    {member.username}
                  </span>
                  {member.fullName && (
                    <span className="text-[11px] text-d-text-muted truncate">
                      {" "}
                      · {member.fullName}
                    </span>
                  )}
                </div>
                {member.userId === currentUserId && (
                  <>
                    <Chip variant="blue">{labels.youChip}</Chip>
                    <ConfirmButton
                      label={labels.leaveBtn}
                      confirmLabel={labels.confirmBtn}
                      cancelLabel={labels.cancelBtn}
                      busyLabel={labels.leaving}
                      busy={leaving}
                      onConfirm={handleLeave}
                    />
                  </>
                )}
              </div>
            ))}
          </div>
        )}

        {isTeamMember && (
          <p className="text-[10px] text-d-text-dim">{labels.leaveHint}</p>
        )}
      </div>
    </div>
  );
}
