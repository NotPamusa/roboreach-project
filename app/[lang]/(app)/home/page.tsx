/**
 * app/[lang]/(app)/home/page.tsx
 *
 * Home hub for full-account students. This is where the proxy lands them
 * after logging in (anonymous guests are redirected to /my-rovs instead,
 * so this page never needs to handle guests).
 *
 * Layout, top to bottom:
 *   1. Greeting header (tracked label + username).
 *   2. "Mission status" hero card. It adapts to the student's progression:
 *        - team ROV exists   -> quick "Launch pilot view" rows (fast path)
 *        - in team, no ROV   -> 3-step indicator, step 3 active
 *        - in edition, no team -> step 2 active
 *        - no edition yet    -> step 1 active (first-time orientation)
 *   3. Three navigation cards: Editions, Teams, My ROVs, each with a live
 *      summary of the user's data and a link to the relevant page.
 *
 * Server component: all data is fetched here with the Supabase server
 * client, protected by the existing RLS policies.
 */

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { createClient } from "@/lib/supabase/server";
import { SectionLabel } from "@/components/section-label";
import { StatusChip } from "@/components/status-chip";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// ── Query result types ───────────────────────────────────────────────────────
// PostgREST returns to-one embeds (editions under edition_members) as objects
// and to-many embeds (rovs under teams) as arrays.

interface EditionRow {
  id: string;
  name: string;
  year: number;
  finished: boolean;
}

interface TeamRovRow {
  id: string;
  name: string;
  online: boolean;
}

interface TeamRow {
  id: string;
  name: string;
  edition_id: string;
  editions: { name: string } | null;
  rovs: TeamRovRow[];
}

interface PersonalRovRow {
  id: string;
  name: string;
  online: boolean;
}

// The hero card picks one of these states, first match wins.
type HeroState = "ready" | "noTeamRov" | "noTeam" | "noEdition";

// ── Page ─────────────────────────────────────────────────────────────────────

export default async function HomePage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;

  if (!hasLocale(lang)) notFound();

  const dict = await getDictionary(lang);
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // The proxy already guards this route, this is just a safety net.
  if (!user) redirect(`/${lang}/login`);

  // Fetch everything the hub needs in parallel. RLS scopes each query to
  // the current user (own memberships, teams of own editions, own rovs).
  const [profileRes, editionRes, teamRes, personalRovRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("username")
      .eq("user_id", user.id)
      .single(),
    supabase
      .from("edition_members")
      .select("joined_at, editions(id, name, year, finished)")
      .eq("user_id", user.id)
      .order("joined_at", { ascending: false }),
    supabase
      .from("team_members")
      .select("joined_at, teams(id, name, edition_id, editions(name), rovs(id, name, online))")
      .eq("user_id", user.id)
      .order("joined_at", { ascending: false }),
    supabase
      .from("rovs")
      .select("id, name, online")
      .eq("owner_user_id", user.id),
  ]);

  const username = profileRes.data?.username ?? "";

  // Flatten the membership rows into plain lists, most recent first.
  const editions = (editionRes.data ?? [])
    .map((row) => row.editions as unknown as EditionRow | null)
    .filter((e): e is EditionRow => e !== null);

  const teams = (teamRes.data ?? [])
    .map((row) => row.teams as unknown as TeamRow | null)
    .filter((t): t is TeamRow => t !== null);

  const personalRovs: PersonalRovRow[] = personalRovRes.data ?? [];

  // Every ROV owned by one of the user's teams, paired with its team.
  const teamRovs = teams.flatMap((team) =>
    (team.rovs ?? []).map((rov) => ({ team, rov }))
  );

  // Progression state for the hero card.
  const heroState: HeroState =
    teamRovs.length > 0
      ? "ready"
      : teams.length > 0
        ? "noTeamRov"
        : editions.length > 0
          ? "noTeam"
          : "noEdition";

  // The CTA of the non-ready hero states points to the next step's page.
  const heroCta = {
    noEdition: { href: `/${lang}/editions`, label: dict.home.joinEditionCta },
    noTeam: {
      href: `/${lang}/editions/${editions[0]?.id}`,
      label: dict.home.findTeamCta,
    },
    noTeamRov: {
      href: `/${lang}/editions/${teams[0]?.edition_id}`,
      label: dict.home.createTeamRovCta,
    },
  };

  const steps = [
    { title: dict.home.step1Title, desc: dict.home.step1Desc },
    { title: dict.home.step2Title, desc: dict.home.step2Desc },
    { title: dict.home.step3Title, desc: dict.home.step3Desc },
  ];
  const activeStep =
    heroState === "noEdition" ? 0 : heroState === "noTeam" ? 1 : 2;

  return (
    <div className="flex flex-col flex-1 w-full max-w-5xl mx-auto px-6 py-10 gap-8">
      {/* ── Greeting header ─────────────────────────────────────────── */}
      <header>
        <SectionLabel>{dict.home.greeting}</SectionLabel>
        <h1 className="text-lg font-medium text-d-text mt-1">{username}</h1>
      </header>

      {/* ── Mission status hero ─────────────────────────────────────── */}
      <section>
        <SectionLabel className="mb-2">{dict.home.missionStatus}</SectionLabel>
        <div
          className="rounded-lg p-5"
          style={{
            background: "var(--d-card)",
            border: "0.5px solid var(--d-border)",
          }}
        >
          {heroState === "ready" ? (
            /* Fast path for recurring users: one row per team ROV. */
            <div className="flex flex-col">
              {teamRovs.map(({ team, rov }, i) => (
                <div
                  key={rov.id}
                  className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0"
                  style={
                    i > 0
                      ? { borderTop: "0.5px solid var(--d-border)" }
                      : undefined
                  }
                >
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-medium text-d-text truncate">
                      {rov.name}
                    </div>
                    <div className="text-[11px] text-d-text-muted truncate">
                      {dict.home.teamRovLabel} · {team.name}
                    </div>
                  </div>
                  <StatusChip
                    online={rov.online}
                    label={
                      rov.online
                        ? dict.home.statusOnline
                        : dict.home.statusOffline
                    }
                  />
                  <Link
                    href={`/${lang}/pilot/${rov.id}`}
                    className="inline-flex items-center px-4 py-2 rounded-md bg-d-blue hover:bg-[#182a42] text-[#e0f0ff] hover:text-d-text font-medium text-[11px] tracking-wider uppercase transition-colors"
                    style={{ border: "0.5px solid var(--d-blue-bright)" }}
                  >
                    {dict.home.launchPilot}
                  </Link>
                </div>
              ))}
            </div>
          ) : (
            /* First-time orientation: 3-step progression indicator. */
            <div className="flex flex-col gap-5">
              <SectionLabel>{dict.home.stepsLabel}</SectionLabel>
              <ol className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {steps.map((step, i) => {
                  const done = i < activeStep;
                  const active = i === activeStep;
                  return (
                    <li key={i} className="flex items-start gap-3">
                      {/* Step number circle: green when done, blue when
                          active, dim when still ahead. */}
                      <span
                        className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-medium shrink-0"
                        style={
                          done
                            ? {
                                border: "1.5px solid var(--d-green-bright)",
                                color: "var(--d-green-bright)",
                              }
                            : active
                              ? {
                                  border: "1.5px solid var(--d-blue-bright)",
                                  color: "var(--d-blue-bright)",
                                }
                              : {
                                  border: "1.5px solid var(--d-border)",
                                  color: "var(--d-text-dim)",
                                }
                        }
                      >
                        {done ? "✓" : i + 1}
                      </span>
                      <div>
                        <div
                          className="text-[13px] font-medium"
                          style={{
                            color: active
                              ? "var(--d-text)"
                              : "var(--d-text-muted)",
                          }}
                        >
                          {step.title}
                        </div>
                        <div className="text-[11px] text-d-text-muted mt-0.5 leading-relaxed">
                          {step.desc}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
              <div>
                <Link
                  href={heroCta[heroState].href}
                  className="inline-flex items-center px-4 py-2 rounded-md bg-d-blue hover:bg-[#182a42] text-[#e0f0ff] hover:text-d-text font-medium text-[11px] tracking-wider uppercase transition-colors"
                  style={{ border: "0.5px solid var(--d-blue-bright)" }}
                >
                  {heroCta[heroState].label}
                </Link>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* ── Navigation cards ────────────────────────────────────────── */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Editions */}
        <NavCard
          title={dict.home.editionsCardTitle}
          footer={
            <CardLink href={`/${lang}/editions`}>
              {dict.home.browseEditions}
            </CardLink>
          }
        >
          {editions.length === 0 ? (
            <EmptyHint>{dict.home.editionsEmpty}</EmptyHint>
          ) : (
            editions.map((edition) => (
              <Link
                key={edition.id}
                href={`/${lang}/editions/${edition.id}`}
                className="flex items-baseline justify-between gap-2 py-1.5 group"
              >
                <span className="text-[13px] font-medium text-d-text group-hover:text-white truncate transition-colors">
                  {edition.name}
                </span>
                <span className="text-[11px] text-d-text-muted shrink-0">
                  {edition.year}
                </span>
              </Link>
            ))
          )}
        </NavCard>

        {/* Teams */}
        <NavCard title={dict.home.teamsCardTitle}>
          {teams.length === 0 ? (
            <EmptyHint>{dict.home.teamsEmpty}</EmptyHint>
          ) : (
            teams.map((team) => (
              <Link
                key={team.id}
                href={`/${lang}/editions/${team.edition_id}`}
                className="flex flex-col py-1.5 group"
              >
                <span className="text-[13px] font-medium text-d-text group-hover:text-white truncate transition-colors">
                  {team.name}
                </span>
                <span className="text-[11px] text-d-text-muted truncate">
                  {team.editions?.name}
                </span>
              </Link>
            ))
          )}
        </NavCard>

        {/* My ROVs */}
        <NavCard
          title={dict.home.myRovsCardTitle}
          footer={
            <CardLink href={`/${lang}/my-rovs`}>
              {dict.home.manageRovs}
            </CardLink>
          }
        >
          {personalRovs.length === 0 ? (
            <EmptyHint>{dict.home.myRovsEmpty}</EmptyHint>
          ) : (
            personalRovs.map((rov) => (
              <div
                key={rov.id}
                className="flex items-center gap-2 py-1.5"
              >
                {/* Tiny status dot, green when online, red when offline. */}
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{
                    background: rov.online
                      ? "var(--d-green-bright)"
                      : "var(--d-red-bright)",
                  }}
                />
                <span className="text-[13px] font-medium text-d-text truncate">
                  {rov.name}
                </span>
              </div>
            ))
          )}
        </NavCard>
      </section>
    </div>
  );
}

// ── Page-local presentational pieces ─────────────────────────────────────────

/** Card used in the navigation grid: label header, content, optional footer link. */
function NavCard({
  title,
  children,
  footer,
}: {
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <div
      className="rounded-lg p-4 flex flex-col gap-2"
      style={{
        background: "var(--d-card)",
        border: "0.5px solid var(--d-border)",
      }}
    >
      <SectionLabel>{title}</SectionLabel>
      <div className="flex-1 flex flex-col">{children}</div>
      {footer && (
        <div
          className="pt-2 mt-1"
          style={{ borderTop: "0.5px solid var(--d-border)" }}
        >
          {footer}
        </div>
      )}
    </div>
  );
}

/** Small blue text link used in nav card footers. */
function CardLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="text-[11px] font-medium text-d-blue-bright hover:underline"
    >
      {children}
    </Link>
  );
}

/** Muted placeholder text for empty card states. */
function EmptyHint({ children }: { children: React.ReactNode }) {
  return <p className="text-[11px] text-d-text-muted py-1.5">{children}</p>;
}
