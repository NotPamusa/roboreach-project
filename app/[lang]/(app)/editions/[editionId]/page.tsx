/**
 * app/[lang]/(app)/editions/[editionId]/page.tsx
 *
 * Edition detail page. It adapts to the student's membership:
 *
 *   - Not a member, edition open:   edition info plus a join panel where
 *     the student enters the code shared by the teacher (join_edition RPC).
 *   - Not a member, edition closed: a notice instead of the join panel.
 *   - Not a member, but already in a DIFFERENT edition: a notice with a
 *     link to their current edition, since students belong to one edition
 *     at a time and must leave it before joining another.
 *   - Member: the interactive teams section, where students join an
 *     existing team or create their own. Each team links to its own page
 *     (teams/[teamId]) with members and the team's ROVs. Student members
 *     also get a "leave edition" action at the bottom.
 *
 * Edition metadata is public read under RLS, so non members can see the
 * header. The teams query is RLS scoped to edition members, so it is only
 * run once membership is confirmed.
 */

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getDictionary, hasLocale } from "../../../dictionaries";
import {
  getCachedUser,
  getCachedProfile,
  getServerClient,
} from "@/lib/supabase/queries";
import { SectionLabel } from "@/components/section-label";
import { Chip } from "@/components/chip";
import { JoinEditionForm } from "./join-edition-form";
import { TeamsSection } from "./teams-section";
import { LeaveEditionButton } from "./leave-edition-button";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// The team_members(count) aggregate embeds as a one element array.
interface TeamListRow {
  id: string;
  name: string;
  team_members: { count: number }[];
}

export default async function EditionDetailPage({
  params,
}: {
  params: Promise<{ lang: string; editionId: string }>;
}) {
  const { lang, editionId } = await params;

  if (!hasLocale(lang)) notFound();

  const dict = await getDictionary(lang);
  const supabase = await getServerClient();

  // Request-scoped cached lookup, shared with the navbar.
  const user = await getCachedUser();

  // The proxy already guards this route, this is just a safety net.
  if (!user) redirect(`/${lang}/login`);

  // Edition, ALL the user's edition memberships (with names, to point at
  // their current edition when it is a different one), the user's team
  // ids, and the user's role, fetched in parallel. The profile comes
  // from the shared cache (also used by the navbar).
  const [editionRes, membershipRes, myTeamsRes, profile] =
    await Promise.all([
      supabase
        .from("editions")
        .select("id, name, year, location, finished, closed")
        .eq("id", editionId)
        .maybeSingle(),
      supabase
        .from("edition_members")
        .select("edition_id, editions(name)")
        .eq("user_id", user.id),
      supabase.from("team_members").select("team_id").eq("user_id", user.id),
      getCachedProfile(),
    ]);

  const edition = editionRes.data;
  if (!edition) notFound();

  // PostgREST returns the to-one editions embed as an object.
  const memberships = (membershipRes.data ?? []) as unknown as {
    edition_id: string;
    editions: { name: string } | null;
  }[];

  const isMember = memberships.some((row) => row.edition_id === editionId);
  // Students hold one edition at most, so the first other row is theirs.
  const otherEdition =
    memberships.find((row) => row.edition_id !== editionId) ?? null;

  const role = profile?.role;
  const isStaff = role === "teacher" || role === "admin";
  const myTeamIds = new Set(
    (myTeamsRes.data ?? []).map((row) => row.team_id)
  );

  // Teams are only visible to edition members under RLS, so the query is
  // skipped entirely for non members.
  let teams: TeamListRow[] = [];
  if (isMember) {
    const { data } = await supabase
      .from("teams")
      .select("id, name, team_members(count)")
      .eq("edition_id", editionId)
      .order("created_at", { ascending: true });
    teams = (data ?? []) as TeamListRow[];
  }

  // The user's team within THIS edition. Students hold a single team
  // (database enforced since migration 007), so the first match wins.
  const myTeamId = teams.find((team) => myTeamIds.has(team.id))?.id ?? null;

  return (
    <div className="flex flex-col flex-1 w-full max-w-5xl mx-auto px-6 py-10 gap-6">
      {/* ── Edition header ──────────────────────────────────────────── */}
      <header>
        <SectionLabel>{dict.editions.title}</SectionLabel>
        <div className="flex flex-wrap items-center gap-2 mt-1">
          <h1 className="text-lg font-medium text-d-text">{edition.name}</h1>
          {isMember && (
            <Chip variant="green">{dict.editions.chipJoined}</Chip>
          )}
          {edition.closed && (
            <Chip variant="muted">{dict.editions.chipClosed}</Chip>
          )}
          {edition.finished && (
            <Chip variant="dim">{dict.editions.chipFinished}</Chip>
          )}
          {/* Teachers and admins get a shortcut to the management page */}
          {isStaff && (
            <Link
              href={`/${lang}/editions/${editionId}/manage`}
              className="ml-auto text-[11px] font-medium px-3 py-1 rounded border border-d-blue-bright text-d-blue-bright hover:bg-[rgba(26,110,181,0.15)] transition-colors whitespace-nowrap"
            >
              {dict.teaching.manageBtn}
            </Link>
          )}
        </div>
        <p className="text-[11px] text-d-text-muted mt-0.5">
          {edition.year}
          {edition.location ? ` · ${edition.location}` : ""}
        </p>
      </header>

      {!isMember ? (
        /* ── Non member: join panel or closed notice ─────────────────── */
        <section>
          <SectionLabel className="mb-2">
            {dict.editions.joinTitle}
          </SectionLabel>
          <div
            className="rounded-lg p-5"
            style={{
              background: "var(--d-card)",
              border: "0.5px solid var(--d-border)",
            }}
          >
            {edition.closed ? (
              <p className="text-[12px] text-d-text-muted leading-relaxed">
                {dict.editions.closedNotice}
              </p>
            ) : !isStaff && otherEdition ? (
              /* Student already in a different edition: no join form.
                 They must leave their current edition first. */
              <div className="flex flex-col items-start gap-3">
                <p className="text-[12px] text-d-text-muted leading-relaxed">
                  {dict.editions.alreadyInOtherNotice.replace(
                    "{name}",
                    otherEdition.editions?.name ?? "?"
                  )}
                </p>
                <Link
                  href={`/${lang}/editions/${otherEdition.edition_id}`}
                  className="text-[11px] font-medium px-3 py-1.5 rounded border border-d-blue-bright text-d-blue-bright hover:bg-[rgba(26,110,181,0.15)] transition-colors"
                >
                  {dict.editions.goToMyEditionBtn}
                </Link>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                <p className="text-[12px] text-d-text-muted leading-relaxed">
                  {dict.editions.joinHint}
                </p>
                <JoinEditionForm
                  editionId={edition.id}
                  labels={{
                    codePlaceholder: dict.editions.codePlaceholder,
                    joinBtn: dict.editions.joinBtn,
                    joining: dict.editions.joining,
                    errorInvalidCode: dict.editions.errorInvalidCode,
                    errorClosed: dict.editions.errorClosed,
                    errorExpired: dict.editions.errorExpired,
                    errorNotFound: dict.editions.errorNotFound,
                    errorAlreadyInEdition: dict.editions.errorAlreadyInEdition,
                    errorGeneric: dict.editions.errorGeneric,
                  }}
                />
              </div>
            )}
          </div>
        </section>
      ) : (
        /* ── Member: interactive teams section ───────────────────────── */
        <>
          <TeamsSection
            editionId={edition.id}
            lang={lang}
            userId={user.id}
            teams={teams.map((team) => ({
              id: team.id,
              name: team.name,
              memberCount: team.team_members?.[0]?.count ?? 0,
            }))}
            myTeamId={myTeamId}
            labels={{
              teamsTitle: dict.editions.detailTeamsTitle,
              teamsEmpty: dict.editions.teamsEmpty,
              yourTeamChip: dict.editions.yourTeamChip,
              memberCountOne: dict.editions.memberCountOne,
              memberCountOther: dict.editions.memberCountOther,
              joinTeamBtn: dict.editions.joinTeamBtn,
              joiningTeam: dict.editions.joiningTeam,
              viewTeamBtn: dict.editions.viewTeamBtn,
              noTeamHint: dict.editions.noTeamHint,
              inTeamHint: dict.editions.inTeamHint,
              createTeamTitle: dict.editions.createTeamTitle,
              teamNamePlaceholder: dict.editions.teamNamePlaceholder,
              createTeamBtn: dict.editions.createTeamBtn,
              creatingTeam: dict.editions.creatingTeam,
              errorAlreadyInTeam: dict.editions.errorAlreadyInTeam,
              errorGeneric: dict.editions.errorGeneric,
            }}
          />

          {/* ── Leave edition, students only ─────────────────────────────
                 Staff are rarely members and manage editions elsewhere.
                 A database trigger removes the student from their team in
                 this edition when the membership row is deleted. */}
          {!isStaff && (
            <section>
              <SectionLabel className="mb-2">
                {dict.editions.leaveTitle}
              </SectionLabel>
              <div
                className="rounded-lg p-5 flex flex-col gap-3"
                style={{
                  background: "var(--d-card)",
                  border: "0.5px solid var(--d-border)",
                }}
              >
                <p className="text-[12px] text-d-text-muted leading-relaxed">
                  {dict.editions.leaveHint}
                </p>
                <LeaveEditionButton
                  editionId={edition.id}
                  lang={lang}
                  userId={user.id}
                  labels={{
                    leaveBtn: dict.editions.leaveBtn,
                    leaving: dict.editions.leaving,
                    confirmBtn: dict.teaching.confirmBtn,
                    cancelBtn: dict.teaching.cancelBtn,
                    errorGeneric: dict.editions.errorGeneric,
                  }}
                />
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
