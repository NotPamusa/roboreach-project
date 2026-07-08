/**
 * app/[lang]/(app)/editions/[editionId]/teams-section.tsx
 *
 * Interactive teams area of the edition detail page, for edition members.
 * Students can join an existing team, open their team's page, or create
 * a new team (which also joins them to it right away).
 *
 * Students belong to at most one team: once the user is in a team here,
 * the join and create controls disappear and a hint explains they must
 * leave their team (from the team page) to switch. Since migration 007
 * the database enforces this too, with a trigger that rejects a second
 * team membership (SQLSTATE P0009).
 */

"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { SectionLabel } from "@/components/section-label";
import { Chip } from "@/components/chip";

export interface TeamListItem {
  id: string;
  name: string;
  memberCount: number;
}

interface TeamsSectionProps {
  editionId: string;
  lang: string;
  /** Current user's id, needed for the team_members insert */
  userId: string;
  teams: TeamListItem[];
  /** Id of the user's team in this edition, or null if they have none */
  myTeamId: string | null;
  labels: {
    teamsTitle: string;
    teamsEmpty: string;
    yourTeamChip: string;
    memberCountOne: string;
    memberCountOther: string;
    joinTeamBtn: string;
    joiningTeam: string;
    viewTeamBtn: string;
    noTeamHint: string;
    inTeamHint: string;
    createTeamTitle: string;
    teamNamePlaceholder: string;
    createTeamBtn: string;
    creatingTeam: string;
    errorAlreadyInTeam: string;
    errorGeneric: string;
  };
}

export function TeamsSection({
  editionId,
  lang,
  userId,
  teams,
  myTeamId,
  labels,
}: TeamsSectionProps) {
  const router = useRouter();
  const supabase = createClient();

  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The single-team trigger raises SQLSTATE P0009; anything else is
  // unexpected and gets the generic message.
  const insertErrorMessage = (code: string | undefined) =>
    code === "P0009" ? labels.errorAlreadyInTeam : labels.errorGeneric;

  const memberCountLabel = (count: number) =>
    (count === 1
      ? labels.memberCountOne
      : labels.memberCountOther
    ).replace("{count}", String(count));

  const teamHref = (teamId: string) =>
    `/${lang}/editions/${editionId}/teams/${teamId}`;

  const handleJoin = async (teamId: string) => {
    setError(null);
    setJoiningId(teamId);

    const { error: insertError } = await supabase
      .from("team_members")
      .insert({ user_id: userId, team_id: teamId });

    if (insertError) {
      console.error("join team failed:", insertError);
      setError(insertErrorMessage(insertError.code));
      setJoiningId(null);
      return;
    }

    // Land the student on their new team's page.
    router.push(teamHref(teamId));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    if (name.length === 0 || name.length > 128) return;

    setError(null);
    setCreating(true);

    // Two steps: create the team, then join it. If the membership insert
    // fails the empty team stays visible, so the student can still join
    // it from the list (and teachers can delete strays).
    const { data: team, error: teamError } = await supabase
      .from("teams")
      .insert({ name, edition_id: editionId })
      .select("id")
      .single();

    if (teamError || !team) {
      console.error("create team failed:", teamError);
      setError(labels.errorGeneric);
      setCreating(false);
      return;
    }

    const { error: memberError } = await supabase
      .from("team_members")
      .insert({ user_id: userId, team_id: team.id });

    if (memberError) {
      console.error("join created team failed:", memberError);
      setError(insertErrorMessage(memberError.code));
      setCreating(false);
      router.refresh();
      return;
    }

    router.push(teamHref(team.id));
  };

  const cardStyle: React.CSSProperties = {
    background: "var(--d-card)",
    border: "0.5px solid var(--d-border)",
  };

  return (
    <section className="flex flex-col gap-4">
      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-[rgba(139,32,32,0.3)] border border-d-red-bright text-[#f87171] text-sm"
        >
          {error}
        </div>
      )}

      {/* ── Teams list ─────────────────────────────────────────────── */}
      <div>
        <SectionLabel className="mb-2">{labels.teamsTitle}</SectionLabel>
        <div className="rounded-lg p-5" style={cardStyle}>
          {teams.length === 0 ? (
            <p className="text-[12px] text-d-text-muted">
              {labels.teamsEmpty}
            </p>
          ) : (
            <div className="flex flex-col">
              {teams.map((team, i) => (
                <div
                  key={team.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 first:pt-0 last:pb-0"
                  style={
                    i > 0
                      ? { borderTop: "0.5px solid var(--d-border)" }
                      : undefined
                  }
                >
                  <Link
                    href={teamHref(team.id)}
                    className="text-[13px] font-medium text-d-text truncate hover:text-d-blue-bright transition-colors"
                  >
                    {team.name}
                  </Link>
                  {team.id === myTeamId && (
                    <Chip variant="blue">{labels.yourTeamChip}</Chip>
                  )}
                  <span className="ml-auto text-[11px] text-d-text-muted shrink-0">
                    {memberCountLabel(team.memberCount)}
                  </span>
                  {myTeamId === null ? (
                    <button
                      type="button"
                      onClick={() => handleJoin(team.id)}
                      disabled={joiningId !== null}
                      className="text-[11px] font-medium px-3 py-1.5 rounded bg-d-blue border border-d-blue-bright text-[#e0f0ff] transition-colors hover:bg-[#182a42] hover:text-d-text disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {joiningId === team.id
                        ? labels.joiningTeam
                        : labels.joinTeamBtn}
                    </button>
                  ) : (
                    <Link
                      href={teamHref(team.id)}
                      className="text-[11px] font-medium px-3 py-1.5 rounded border border-d-border text-d-text-muted hover:text-d-text hover:border-d-border-bright transition-colors"
                    >
                      {labels.viewTeamBtn}
                    </Link>
                  )}
                </div>
              ))}
            </div>
          )}

          <p className="text-[10px] text-d-text-dim mt-3">
            {myTeamId === null ? labels.noTeamHint : labels.inTeamHint}
          </p>
        </div>
      </div>

      {/* ── Create a team, hidden once the student has one ─────────── */}
      {myTeamId === null && (
        <div>
          <SectionLabel className="mb-2">
            {labels.createTeamTitle}
          </SectionLabel>
          <div className="rounded-lg p-5" style={cardStyle}>
            <form onSubmit={handleCreate} className="flex gap-2">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={labels.teamNamePlaceholder}
                maxLength={128}
                className="flex-1 sm:max-w-xs bg-[#090e1a] border border-d-border rounded-md px-3 py-2 text-sm text-d-text placeholder:text-d-text-dim focus:outline-none focus:border-d-blue-bright"
              />
              <button
                type="submit"
                disabled={creating || newName.trim().length === 0}
                className="px-4 py-2 rounded-md bg-d-blue hover:bg-[#182a42] border border-d-blue-bright text-[#e0f0ff] hover:text-d-text text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {creating ? labels.creatingTeam : labels.createTeamBtn}
              </button>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
