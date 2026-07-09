/**
 * app/[lang]/(app)/editions/[editionId]/manage/page.tsx
 *
 * Edition management page for teachers and admins. Everything a teacher
 * needs while running a workshop lives here, ordered by how often it is
 * used during a session:
 *
 *   1. Join code panel: generate and project the code students type in.
 *   2. Members: watch students join, kick mistaken joins.
 *   3. Teams: rename, delete, or pull a student out of a team.
 *   4. Edition settings: fix the name, year or location.
 *   5. Lifecycle: close/reopen joins, mark finished, admin only delete.
 *
 * Access rules (the proxy does not role-gate, so the page decides):
 *   - Students are sent to the student facing edition detail page.
 *   - Teachers who are not members of this edition only see a card
 *     offering to add themselves. This keeps the Teaching dashboard
 *     consistent: managing an edition means being part of it.
 *   - Admins skip the membership gate entirely.
 */

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getDictionary, hasLocale } from "../../../../dictionaries";
import {
  getCachedUser,
  getCachedProfile,
  getServerClient,
} from "@/lib/supabase/queries";
import { SectionLabel } from "@/components/section-label";
import { Chip } from "@/components/chip";
import { JoinCodePanel } from "./join-code-panel";
import { MembersList } from "./members-list";
import { TeamsPanel } from "./teams-panel";
import { EditionSettingsForm } from "./edition-settings-form";
import { LifecyclePanel } from "./lifecycle-panel";
import { NotMemberCard } from "./not-member-card";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Shape of a profiles embed through the user_id foreign key.
interface ProfileEmbed {
  username: string;
  name: string | null;
  surname: string | null;
}

interface MemberRow {
  user_id: string;
  joined_at: string;
  profiles: ProfileEmbed | null;
}

interface TeamRow {
  id: string;
  name: string;
  team_members: { user_id: string; profiles: ProfileEmbed | null }[];
}

/** Joins first name and surname into a display name, if either exists */
function fullName(profile: ProfileEmbed | null): string | null {
  if (!profile) return null;
  const joined = [profile.name, profile.surname].filter(Boolean).join(" ");
  return joined.length > 0 ? joined : null;
}

export default async function ManageEditionPage({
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

  // Role, edition, join code, own membership, member list and teams in
  // parallel. The member and team queries are staff readable under RLS,
  // and get_join_code checks the caller's role inside the function (it
  // errors for students, who are redirected below anyway). The profile
  // comes from the shared cache (also used by the navbar).
  const [
    profile,
    editionRes,
    joinCodeRes,
    membershipRes,
    membersRes,
    teamsRes,
  ] = await Promise.all([
      getCachedProfile(),
      supabase
        .from("editions")
        .select(
          "id, name, year, location, finished, closed, join_code_expires_at"
        )
        .eq("id", editionId)
        .maybeSingle(),
      supabase.rpc("get_join_code", { p_edition_id: editionId }),
      supabase
        .from("edition_members")
        .select("edition_id")
        .eq("user_id", user.id)
        .eq("edition_id", editionId)
        .maybeSingle(),
      supabase
        .from("edition_members")
        .select("user_id, joined_at, profiles(username, name, surname)")
        .eq("edition_id", editionId)
        .order("joined_at", { ascending: true }),
      supabase
        .from("teams")
        .select("id, name, team_members(user_id, profiles(username, name, surname))")
        .eq("edition_id", editionId)
        .order("created_at", { ascending: true }),
    ]);

  const role = profile?.role;

  // Students land on the regular edition detail page instead.
  if (role !== "teacher" && role !== "admin") {
    redirect(`/${lang}/editions/${editionId}`);
  }

  const edition = editionRes.data;
  if (!edition) notFound();

  const isAdmin = role === "admin";
  const isMember = membershipRes.data !== null;

  const members = (membersRes.data ?? []) as unknown as MemberRow[];
  const teams = (teamsRes.data ?? []) as unknown as TeamRow[];

  // Map each member to their team name for the members list annotation.
  // Students belong to at most one team per edition in practice.
  const teamNameByUser = new Map<string, string>();
  for (const team of teams) {
    for (const teamMember of team.team_members) {
      teamNameByUser.set(teamMember.user_id, team.name);
    }
  }

  // Serializable member rows for the client component.
  const memberItems = members.map((member) => ({
    userId: member.user_id,
    username: member.profiles?.username ?? "?",
    fullName: fullName(member.profiles),
    joinedAt: member.joined_at,
    teamName: teamNameByUser.get(member.user_id) ?? null,
  }));

  const teamItems = teams.map((team) => ({
    id: team.id,
    name: team.name,
    members: team.team_members.map((teamMember) => ({
      userId: teamMember.user_id,
      username: teamMember.profiles?.username ?? "?",
      fullName: fullName(teamMember.profiles),
    })),
  }));

  // Labels reused by every destructive ConfirmButton on the page.
  const confirmLabels = {
    confirmLabel: dict.teaching.confirmBtn,
    cancelLabel: dict.teaching.cancelBtn,
  };

  return (
    <div className="flex flex-col flex-1 w-full max-w-5xl mx-auto px-6 py-10 gap-6">
      {/* ── Edition header ──────────────────────────────────────────── */}
      <header>
        <SectionLabel>{dict.teaching.manageTitle}</SectionLabel>
        <div className="flex flex-wrap items-center gap-2 mt-1">
          <h1 className="text-lg font-medium text-d-text">{edition.name}</h1>
          {edition.closed && (
            <Chip variant="muted">{dict.editions.chipClosed}</Chip>
          )}
          {edition.finished && (
            <Chip variant="dim">{dict.editions.chipFinished}</Chip>
          )}
        </div>
        <p className="text-[11px] text-d-text-muted mt-0.5">
          {edition.year}
          {edition.location ? ` · ${edition.location}` : ""}
          {" · "}
          <Link
            href={`/${lang}/editions/${editionId}`}
            className="text-d-blue-bright hover:underline"
          >
            {dict.teaching.viewAsStudent}
          </Link>
        </p>
      </header>

      {!isMember && !isAdmin ? (
        /* ── Teacher not in this edition: offer to join it ──────────── */
        <NotMemberCard
          editionId={editionId}
          userId={user.id}
          labels={{
            notMemberTitle: dict.teaching.notMemberTitle,
            notMemberBody: dict.teaching.notMemberBody,
            addMeBtn: dict.teaching.addMeBtn,
            addingMe: dict.teaching.addingMe,
            errorGeneric: dict.teaching.errorGeneric,
          }}
        />
      ) : (
        <>
          {/* ── Join code ───────────────────────────────────────────── */}
          <section>
            <SectionLabel className="mb-2">
              {dict.teaching.joinCodeLabel}
            </SectionLabel>
            <JoinCodePanel
              editionId={editionId}
              lang={lang}
              currentCode={joinCodeRes.data ?? null}
              expiresAt={edition.join_code_expires_at}
              labels={{
                noCodeTitle: dict.teaching.noCodeTitle,
                codeExpired: dict.teaching.codeExpired,
                expiresInLabel: dict.teaching.expiresInLabel,
                expiresNever: dict.teaching.expiresNever,
                setCodeHint: dict.teaching.setCodeHint,
                rotateHint: dict.teaching.rotateHint,
                newCodeLabel: dict.teaching.newCodeLabel,
                editCodeHint: dict.teaching.editCodeHint,
                regenerateBtn: dict.teaching.regenerateBtn,
                setCodeBtn: dict.teaching.setCodeBtn,
                settingCode: dict.teaching.settingCode,
                shareCodeLabel: dict.teaching.shareCodeLabel,
                copyBtn: dict.teaching.copyBtn,
                copiedBtn: dict.teaching.copiedBtn,
                projectBtn: dict.teaching.projectBtn,
                clearBtn: dict.teaching.clearBtn,
                clearingCode: dict.teaching.clearingCode,
                errorNotAuthorized: dict.teaching.errorNotAuthorized,
                errorEditionNotFound: dict.teaching.errorEditionNotFound,
                errorGeneric: dict.teaching.errorGeneric,
              }}
            />
          </section>

          {/* ── Members ─────────────────────────────────────────────── */}
          <section>
            <MembersList
              editionId={editionId}
              currentUserId={user.id}
              members={memberItems}
              labels={{
                membersLabel: dict.teaching.membersLabel,
                membersEmpty: dict.teaching.membersEmpty,
                refreshBtn: dict.teaching.refreshBtn,
                refreshing: dict.teaching.refreshing,
                youChip: dict.teaching.youChip,
                kickBtn: dict.teaching.kickBtn,
                kicking: dict.teaching.kicking,
                joinedOn: dict.teaching.joinedOn,
                errorGeneric: dict.teaching.errorGeneric,
                ...confirmLabels,
              }}
              lang={lang}
            />
          </section>

          {/* ── Teams ───────────────────────────────────────────────── */}
          <section>
            <TeamsPanel
              teams={teamItems}
              labels={{
                teamsLabel: dict.teaching.teamsLabel,
                teamsEmpty: dict.teaching.teamsEmpty,
                teamMembersEmpty: dict.teaching.teamMembersEmpty,
                renameBtn: dict.teaching.renameBtn,
                saveBtn: dict.teaching.saveBtn,
                savingBtn: dict.teaching.savingBtn,
                deleteTeamBtn: dict.teaching.deleteTeamBtn,
                deletingTeam: dict.teaching.deletingTeam,
                removeFromTeamBtn: dict.teaching.removeFromTeamBtn,
                removingFromTeam: dict.teaching.removingFromTeam,
                removeFromTeamHint: dict.teaching.removeFromTeamHint,
                errorGeneric: dict.teaching.errorGeneric,
                ...confirmLabels,
              }}
            />
          </section>

          {/* ── Edition settings ────────────────────────────────────── */}
          <section>
            <SectionLabel className="mb-2">
              {dict.teaching.settingsLabel}
            </SectionLabel>
            <EditionSettingsForm
              editionId={editionId}
              initial={{
                name: edition.name,
                year: edition.year,
                location: edition.location,
              }}
              labels={{
                nameLabel: dict.teaching.nameLabel,
                yearLabel: dict.teaching.yearLabel,
                locationLabel: dict.teaching.locationLabel,
                saveBtn: dict.teaching.saveBtn,
                savingBtn: dict.teaching.savingBtn,
                savedNotice: dict.teaching.savedNotice,
                errorInvalidFields: dict.teaching.errorInvalidFields,
                errorGeneric: dict.teaching.errorGeneric,
              }}
            />
          </section>

          {/* ── Lifecycle and danger zone ───────────────────────────── */}
          <section>
            <SectionLabel className="mb-2">
              {dict.teaching.lifecycleLabel}
            </SectionLabel>
            <LifecyclePanel
              editionId={editionId}
              closed={edition.closed}
              finished={edition.finished}
              isAdmin={isAdmin}
              lang={lang}
              labels={{
                closeBtn: dict.teaching.closeBtn,
                reopenBtn: dict.teaching.reopenBtn,
                closedHint: dict.teaching.closedHint,
                openHint: dict.teaching.openHint,
                finishBtn: dict.teaching.finishBtn,
                unfinishBtn: dict.teaching.unfinishBtn,
                finishedHint: dict.teaching.finishedHint,
                dangerLabel: dict.teaching.dangerLabel,
                deleteEditionBtn: dict.teaching.deleteEditionBtn,
                deleteEditionWarning: dict.teaching.deleteEditionWarning,
                deletingEdition: dict.teaching.deletingEdition,
                errorGeneric: dict.teaching.errorGeneric,
                ...confirmLabels,
              }}
            />
          </section>
        </>
      )}
    </div>
  );
}
