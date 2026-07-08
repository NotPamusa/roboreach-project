/**
 * app/[lang]/(app)/my-team/page.tsx
 *
 * "My team" landing page. The navbar links here only when the user has no
 * team, but the page still redirects to the real team page when a team
 * exists (covers direct visits and stale tabs).
 *
 * Empty states, in order of what the student is missing:
 *   - In an edition, no team:  explain it and link to the edition page,
 *     where teams are joined and created.
 *   - Not in any edition:      explain that an edition comes first and
 *     link to the editions browse page.
 *
 * Full accounts only: the proxy redirects guests to /my-rovs and
 * unauthenticated visitors to /login.
 */

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { getCachedUser, getServerClient } from "@/lib/supabase/queries";
import { SectionLabel } from "@/components/section-label";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function MyTeamPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;

  if (!hasLocale(lang)) notFound();

  const dict = await getDictionary(lang);
  const supabase = await getServerClient();

  // Request-scoped cached lookup, shared with the navbar.
  const user = await getCachedUser();

  // The proxy already guards this route, this is just a safety net.
  if (!user) redirect(`/${lang}/login`);

  // The user's team (at most one for students) and edition, in parallel.
  const [teamRes, editionRes] = await Promise.all([
    supabase
      .from("team_members")
      .select("team_id, teams(edition_id)")
      .eq("user_id", user.id)
      .limit(1)
      .maybeSingle(),
    supabase
      .from("edition_members")
      .select("edition_id")
      .eq("user_id", user.id)
      .limit(1)
      .maybeSingle(),
  ]);

  // Already in a team: this page has nothing to show, go straight there.
  const teamRow = teamRes.data as
    | { team_id: string; teams: { edition_id: string } | null }
    | null;
  if (teamRow?.teams) {
    redirect(
      `/${lang}/editions/${teamRow.teams.edition_id}/teams/${teamRow.team_id}`
    );
  }

  const editionId = editionRes.data?.edition_id ?? null;

  // Pick the empty state: the call to action depends on whether the
  // student still needs to join an edition first.
  const text = editionId ? dict.myTeam.noTeamText : dict.myTeam.noEditionText;
  const ctaHref = editionId
    ? `/${lang}/editions/${editionId}`
    : `/${lang}/editions`;
  const ctaLabel = editionId
    ? dict.myTeam.joinTeamCta
    : dict.myTeam.joinEditionCta;

  return (
    <div className="flex flex-col flex-1 w-full max-w-5xl mx-auto px-6 py-10 gap-6">
      <header>
        <SectionLabel>{dict.myTeam.title}</SectionLabel>
        <h1 className="text-lg font-medium text-d-text mt-1">
          {dict.myTeam.noTeamTitle}
        </h1>
      </header>

      <section
        className="rounded-lg p-8 flex flex-col items-center text-center gap-4"
        style={{
          background: "var(--d-card)",
          border: "0.5px solid var(--d-border)",
        }}
      >
        <p className="text-[12px] text-d-text-muted leading-relaxed max-w-sm">
          {text}
        </p>
        <Link
          href={ctaHref}
          className="px-4 py-2 rounded-md bg-d-blue hover:bg-[#182a42] border border-d-blue-bright text-[#e0f0ff] hover:text-d-text text-sm font-medium transition-colors"
        >
          {ctaLabel}
        </Link>
      </section>
    </div>
  );
}
