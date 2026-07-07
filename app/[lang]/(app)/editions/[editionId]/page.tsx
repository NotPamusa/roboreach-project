/**
 * app/[lang]/(app)/editions/[editionId]/page.tsx
 *
 * Edition detail page. It adapts to the student's membership:
 *
 *   - Not a member, edition open:   edition info plus a join panel where
 *     the student enters the code shared by the teacher (join_edition RPC).
 *   - Not a member, edition closed: a notice instead of the join panel.
 *   - Member: read only list of the edition's teams with member counts,
 *     plus a coming soon card for team join/create and team ROV setup.
 *
 * Edition metadata is public read under RLS, so non members can see the
 * header. The teams query is RLS scoped to edition members, so it is only
 * run once membership is confirmed.
 */

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getDictionary, hasLocale } from "../../../dictionaries";
import { createClient } from "@/lib/supabase/server";
import { SectionLabel } from "@/components/section-label";
import { Chip } from "@/components/chip";
import { JoinEditionForm } from "./join-edition-form";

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
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // The proxy already guards this route, this is just a safety net.
  if (!user) redirect(`/${lang}/login`);

  // Edition, membership of this edition, the user's team ids, and the
  // user's role (to offer the manage page to staff), fetched in parallel.
  const [editionRes, membershipRes, myTeamsRes, profileRes] =
    await Promise.all([
      supabase
        .from("editions")
        .select("id, name, year, location, finished, closed")
        .eq("id", editionId)
        .maybeSingle(),
      supabase
        .from("edition_members")
        .select("edition_id")
        .eq("user_id", user.id)
        .eq("edition_id", editionId)
        .maybeSingle(),
      supabase.from("team_members").select("team_id").eq("user_id", user.id),
      supabase
        .from("profiles")
        .select("role")
        .eq("user_id", user.id)
        .single(),
    ]);

  const edition = editionRes.data;
  if (!edition) notFound();

  const isMember = membershipRes.data !== null;
  const role = profileRes.data?.role;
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

  // First app string with interpolation: pick the singular or plural key
  // and substitute the count inline (no i18n helper exists yet).
  const memberCountLabel = (count: number) =>
    (count === 1
      ? dict.editions.memberCountOne
      : dict.editions.memberCountOther
    ).replace("{count}", String(count));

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
                    errorGeneric: dict.editions.errorGeneric,
                  }}
                />
              </div>
            )}
          </div>
        </section>
      ) : (
        /* ── Member: read only teams list plus coming soon ───────────── */
        <section className="flex flex-col gap-4">
          <div>
            <SectionLabel className="mb-2">
              {dict.editions.detailTeamsTitle}
            </SectionLabel>
            <div
              className="rounded-lg p-5"
              style={{
                background: "var(--d-card)",
                border: "0.5px solid var(--d-border)",
              }}
            >
              {teams.length === 0 ? (
                <p className="text-[12px] text-d-text-muted">
                  {dict.editions.teamsEmpty}
                </p>
              ) : (
                <div className="flex flex-col">
                  {teams.map((team, i) => (
                    <div
                      key={team.id}
                      className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0"
                      style={
                        i > 0
                          ? { borderTop: "0.5px solid var(--d-border)" }
                          : undefined
                      }
                    >
                      <span className="text-[13px] font-medium text-d-text truncate">
                        {team.name}
                      </span>
                      {myTeamIds.has(team.id) && (
                        <Chip variant="blue">
                          {dict.editions.yourTeamChip}
                        </Chip>
                      )}
                      <span className="ml-auto text-[11px] text-d-text-muted shrink-0">
                        {memberCountLabel(team.team_members?.[0]?.count ?? 0)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Team join/create and team ROV setup arrive in a later task */}
          <div
            className="rounded-lg p-5"
            style={{
              background: "var(--d-card)",
              border: "0.5px solid var(--d-border)",
            }}
          >
            <p className="text-[12px] text-d-text-muted leading-relaxed">
              {dict.editions.detailComingSoon}
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
