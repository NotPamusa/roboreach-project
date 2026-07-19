/**
 * app/[lang]/(app)/editions/[editionId]/teams/[teamId]/page.tsx
 *
 * Team detail page. Shows the team's members and its ROVs, and lets
 * team members rename the team, leave it, and create or open team ROVs.
 *
 * Visibility is enforced by RLS: the teams select only returns a row to
 * members of the same edition (or staff), so outsiders get a 404 without
 * any extra checks here. The ROVs query is stricter still, it returns
 * rows only to members of THIS team (or staff), which is why the ROVs
 * section is rendered for those viewers only.
 */

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getDictionary, hasLocale } from "../../../../../dictionaries";
import {
  getCachedUser,
  getCachedProfile,
  getServerClient,
} from "@/lib/supabase/queries";
import { SectionLabel } from "@/components/section-label";
import { TeamNameEditor } from "./team-name-editor";
import { TeamMembersPanel } from "./team-members-panel";
import { TeamRovsPanel } from "./team-rovs-panel";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Shape of a profiles embed through the user_id foreign key.
interface ProfileEmbed {
  username: string;
  name: string | null;
  surname: string | null;
}

interface TeamRow {
  id: string;
  name: string;
  edition_id: string;
  editions: { name: string } | null;
  team_members: {
    user_id: string;
    joined_at: string;
    profiles: ProfileEmbed | null;
  }[];
}

/** Joins first name and surname into a display name, if either exists */
function fullName(profile: ProfileEmbed | null): string | null {
  if (!profile) return null;
  const joined = [profile.name, profile.surname].filter(Boolean).join(" ");
  return joined.length > 0 ? joined : null;
}

export default async function TeamDetailPage({
  params,
}: {
  params: Promise<{ lang: string; editionId: string; teamId: string }>;
}) {
  const { lang, editionId, teamId } = await params;

  if (!hasLocale(lang)) notFound();

  const dict = await getDictionary(lang);
  const supabase = await getServerClient();

  // Request-scoped cached lookup, shared with the navbar.
  const user = await getCachedUser();

  // The proxy already guards this route, this is just a safety net.
  if (!user) redirect(`/${lang}/login`);

  // Team (with edition name and members), the team's ROVs, and the
  // caller's role, fetched in parallel. The ROVs query simply comes back
  // empty for viewers who are not in the team. The profile comes from
  // the shared cache (also used by the navbar).
  const [teamRes, rovsRes, profile] = await Promise.all([
    supabase
      .from("teams")
      .select(
        "id, name, edition_id, editions(name), team_members(user_id, joined_at, profiles(username, name, surname))"
      )
      .eq("id", teamId)
      .maybeSingle(),
    supabase
      .from("rovs")
      .select("id, name, online")
      .eq("owner_team_id", teamId)
      .order("created_at", { ascending: true }),
    getCachedProfile(),
  ]);

  const team = teamRes.data as unknown as TeamRow | null;

  // Unknown team, no read access, or a URL pointing at the wrong edition.
  if (!team || team.edition_id !== editionId) notFound();

  const role = profile?.role;
  const isStaff = role === "teacher" || role === "admin";

  const members = [...team.team_members]
    .sort((a, b) => a.joined_at.localeCompare(b.joined_at))
    .map((member) => ({
      userId: member.user_id,
      username: member.profiles?.username ?? "?",
      fullName: fullName(member.profiles),
    }));

  const isTeamMember = members.some((member) => member.userId === user.id);

  const rovs = (rovsRes.data ?? []).map((rov) => ({
    id: rov.id as string,
    name: rov.name as string,
    online: rov.online as boolean,
  }));

  return (
    <div className="flex flex-col flex-1 w-full max-w-5xl mx-auto px-6 py-10 gap-6">
      {/* ── Team header with back link and rename ───────────────────── */}
      <header>
        <SectionLabel>{dict.team.titleLabel}</SectionLabel>
        <TeamNameEditor
          teamId={team.id}
          name={team.name}
          canRename={isTeamMember || isStaff}
          labels={{
            renameBtn: dict.teaching.renameBtn,
            saveBtn: dict.teaching.saveBtn,
            savingBtn: dict.teaching.savingBtn,
            cancelBtn: dict.teaching.cancelBtn,
            errorGeneric: dict.team.errorGeneric,
          }}
        />
        <p className="text-[11px] text-d-text-muted mt-0.5">
          {team.editions?.name ?? ""}
          {" · "}
          <Link
            href={`/${lang}/editions/${editionId}`}
            className="text-d-blue-bright hover:underline"
          >
            {dict.team.backToEdition}
          </Link>
        </p>
      </header>

      {/* ── Members, with the leave action for the current user ─────── */}
      <section>
        <TeamMembersPanel
          teamId={team.id}
          editionId={editionId}
          lang={lang}
          currentUserId={user.id}
          isTeamMember={isTeamMember}
          members={members}
          labels={{
            membersLabel: dict.team.membersLabel,
            membersEmpty: dict.team.membersEmpty,
            youChip: dict.team.youChip,
            leaveBtn: dict.team.leaveBtn,
            leaving: dict.team.leaving,
            leaveHint: dict.team.leaveHint,
            confirmBtn: dict.teaching.confirmBtn,
            cancelBtn: dict.teaching.cancelBtn,
            errorGeneric: dict.team.errorGeneric,
          }}
        />
      </section>

      {/* ── Team ROVs. RLS hides these rows from non team members, so
             the section would always be empty for them, better hide it. ── */}
      {(isTeamMember || isStaff) && (
        <section>
          <TeamRovsPanel
            teamId={team.id}
            editionId={editionId}
            lang={lang}
            rovs={rovs}
            canCreate={isTeamMember}
            labels={{
              rovsLabel: dict.team.rovsLabel,
              rovsEmpty: dict.team.rovsEmpty,
              rovsHint: dict.team.rovsHint,
              createRovBtn: dict.team.createRovBtn,
              creatingRov: dict.team.creatingRov,
              pilotBtn: dict.myRovs.pilot,
              settingsBtn: dict.myRovs.settings,
              errorGeneric: dict.team.errorGeneric,
            }}
          />
        </section>
      )}
    </div>
  );
}
