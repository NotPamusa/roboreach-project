/**
 * app/[lang]/(app)/editions/[editionId]/manage/teams-panel.tsx
 *
 * Team oversight for an edition: rename a team, delete it, or pull a
 * single student out of a team. Removing a student from a team does not
 * kick them from the edition (the hint under the section says so), while
 * deleting a team cascades its memberships away in the database.
 *
 * Teachers do not create teams here: students form their own teams from
 * the edition page, so an empty state message is enough.
 */

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { SectionLabel } from "@/components/section-label";
import { ConfirmButton } from "@/components/confirm-button";

export interface TeamItem {
  id: string;
  name: string;
  members: {
    userId: string;
    username: string;
    fullName: string | null;
  }[];
}

interface TeamsPanelProps {
  teams: TeamItem[];
  labels: {
    teamsLabel: string;
    teamsEmpty: string;
    teamMembersEmpty: string;
    renameBtn: string;
    saveBtn: string;
    savingBtn: string;
    deleteTeamBtn: string;
    deletingTeam: string;
    removeFromTeamBtn: string;
    removingFromTeam: string;
    removeFromTeamHint: string;
    confirmLabel: string;
    cancelLabel: string;
    errorGeneric: string;
  };
}

export function TeamsPanel({ teams, labels }: TeamsPanelProps) {
  const router = useRouter();
  const supabase = createClient();

  // Which team is being renamed, and the draft name while editing.
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [savingRename, setSavingRename] = useState(false);

  // Busy markers for the destructive actions.
  const [deletingTeamId, setDeletingTeamId] = useState<string | null>(null);
  const [removingKey, setRemovingKey] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);

  const startRename = (team: TeamItem) => {
    setRenamingId(team.id);
    setDraftName(team.name);
    setError(null);
  };

  const handleRename = async (teamId: string) => {
    const name = draftName.trim();
    if (name.length === 0 || name.length > 128) return;

    setSavingRename(true);
    const { error: updateError } = await supabase
      .from("teams")
      .update({ name })
      .eq("id", teamId);

    if (updateError) {
      console.error("team rename failed:", updateError);
      setError(labels.errorGeneric);
      setSavingRename(false);
      return;
    }

    setSavingRename(false);
    setRenamingId(null);
    router.refresh();
  };

  const handleDeleteTeam = async (teamId: string) => {
    setError(null);
    setDeletingTeamId(teamId);

    const { error: deleteError } = await supabase
      .from("teams")
      .delete()
      .eq("id", teamId);

    if (deleteError) {
      console.error("team delete failed:", deleteError);
      setError(labels.errorGeneric);
      setDeletingTeamId(null);
      return;
    }

    setDeletingTeamId(null);
    router.refresh();
  };

  const handleRemoveMember = async (teamId: string, userId: string) => {
    setError(null);
    setRemovingKey(`${teamId}:${userId}`);

    const { error: deleteError } = await supabase
      .from("team_members")
      .delete()
      .eq("team_id", teamId)
      .eq("user_id", userId);

    if (deleteError) {
      console.error("remove from team failed:", deleteError);
      setError(labels.errorGeneric);
      setRemovingKey(null);
      return;
    }

    setRemovingKey(null);
    router.refresh();
  };

  return (
    <div>
      <SectionLabel className="mb-2">{labels.teamsLabel}</SectionLabel>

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

        {teams.length === 0 ? (
          <p className="text-[12px] text-d-text-muted">{labels.teamsEmpty}</p>
        ) : (
          <>
            {teams.map((team) => (
              <div
                key={team.id}
                className="rounded-md p-4"
                style={{
                  background: "#090e1a",
                  border: "0.5px solid var(--d-border)",
                }}
              >
                {/* Team name row with rename and delete actions */}
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  {renamingId === team.id ? (
                    <>
                      <input
                        type="text"
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                        maxLength={128}
                        autoFocus
                        className="flex-1 min-w-0 sm:max-w-xs bg-[#0d1a2e] border border-d-border rounded-md px-3 py-1.5 text-[13px] text-d-text focus:outline-none focus:border-d-blue-bright"
                      />
                      <button
                        type="button"
                        onClick={() => handleRename(team.id)}
                        disabled={savingRename || draftName.trim().length === 0}
                        className="text-[11px] font-medium px-3 py-1.5 rounded bg-d-blue border border-d-blue-bright text-[#e0f0ff] transition-colors disabled:opacity-50"
                      >
                        {savingRename ? labels.savingBtn : labels.saveBtn}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingId(null)}
                        disabled={savingRename}
                        className="text-[11px] font-medium px-3 py-1.5 rounded border border-d-border text-d-text-muted hover:text-d-text transition-colors disabled:opacity-50"
                      >
                        {labels.cancelLabel}
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="text-[13px] font-medium text-d-text truncate">
                        {team.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => startRename(team)}
                        className="text-[11px] font-medium px-2.5 py-1 rounded border border-d-border text-d-text-muted hover:text-d-text transition-colors"
                      >
                        {labels.renameBtn}
                      </button>
                      <div className="ml-auto">
                        <ConfirmButton
                          label={labels.deleteTeamBtn}
                          confirmLabel={labels.confirmLabel}
                          cancelLabel={labels.cancelLabel}
                          busyLabel={labels.deletingTeam}
                          busy={deletingTeamId === team.id}
                          onConfirm={() => handleDeleteTeam(team.id)}
                        />
                      </div>
                    </>
                  )}
                </div>

                {/* Team member rows */}
                {team.members.length === 0 ? (
                  <p className="text-[11px] text-d-text-dim">
                    {labels.teamMembersEmpty}
                  </p>
                ) : (
                  <div className="flex flex-col">
                    {team.members.map((member, i) => (
                      <div
                        key={member.userId}
                        className="flex items-center gap-3 py-2 first:pt-0 last:pb-0"
                        style={
                          i > 0
                            ? { borderTop: "0.5px solid var(--d-border)" }
                            : undefined
                        }
                      >
                        <div className="min-w-0 flex-1">
                          <span className="text-[12px] text-d-text truncate">
                            {member.username}
                          </span>
                          {member.fullName && (
                            <span className="text-[11px] text-d-text-muted truncate">
                              {" "}
                              · {member.fullName}
                            </span>
                          )}
                        </div>
                        <ConfirmButton
                          label={labels.removeFromTeamBtn}
                          confirmLabel={labels.confirmLabel}
                          cancelLabel={labels.cancelLabel}
                          busyLabel={labels.removingFromTeam}
                          busy={removingKey === `${team.id}:${member.userId}`}
                          onConfirm={() =>
                            handleRemoveMember(team.id, member.userId)
                          }
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}

            <p className="text-[10px] text-d-text-dim">
              {labels.removeFromTeamHint}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
