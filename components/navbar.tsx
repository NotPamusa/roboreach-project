/**
 * components/navbar.tsx
 *
 * Shared top navigation bar shown on all "logged-in" pages
 * (home, admin, future pages). It is NOT shown on the pilot page,
 * the landing page, or auth pages — those use their own layouts.
 *
 * Structure: the outer <Navbar> is a synchronous Server Component so the
 * static chrome (logo, Home link, My ROVs link, language switcher) renders
 * immediately as part of the layout shell, without waiting on Supabase.
 * Everything that depends on the session (role-based links, the identity
 * rail) lives in async sub-components behind <Suspense>, so those parts
 * stream in when the profile lookup resolves instead of blocking the page.
 *
 * Data comes from the request-scoped cached helpers in lib/supabase/queries,
 * so the profile fetched here is shared with any page that needs it too
 * (one auth round trip and one profiles query per navigation, total).
 *
 * The active-state logic for nav links lives in the `NavItem` client
 * sub-component (navbar-item.tsx).
 */

import Link from "next/link";
import { Suspense } from "react";
import { getCachedUser, getCachedProfile, getServerClient } from "@/lib/supabase/queries";
import { LanguageSwitcher } from "@/components/language-switcher";
import NavItem from "./navbar-item";
import { Logo } from "./logo";
import { signOut } from "@/app/[lang]/(auth)/actions";

// ── Types ────────────────────────────────────────────────────────────────────

interface NavbarProps {
  lang: string;
  /** Translated strings — passed from the parent server layout */
  dict: {
    nav: {
      home: string;
      admin: string;
      editions: string;
      myEdition: string;
      myTeam: string;
      myRovs: string;
      editControls: string;
      teaching: string;
    };
    common: { logout: string };
  };
}

// ── Avatar helpers ───────────────────────────────────────────────────────────

/**
 * Derives a 2-character avatar string from a username like "u1234567".
 * Uses the first two numeric digits so different users are distinguishable.
 * Falls back to "??" if parsing fails.
 */
function deriveInitials(username: string): string {
  const digits = username.replace(/^u/i, "").slice(0, 2).toUpperCase();
  return digits || "??";
}

// ── Navbar shell (synchronous — renders instantly) ───────────────────────────

export default function Navbar({ lang, dict }: NavbarProps) {
  return (
    /*
     * Fixed 44px height to match the design system.
     * z-10 keeps the bar above the bubbles-layer (z-0).
     * The bottom hairline uses 0.5px to match the design-example exactly.
     */
    <nav
      className="relative z-10 flex items-center h-[44px] px-4 shrink-0"
      style={{
        background: "var(--d-surface)",
        borderBottom: "0.5px solid var(--d-border)",
      }}
      aria-label="Main navigation"
    >
      {/* ── Logo ─────────────────────────────────────────────────────── */}
      <Link
        href={`/${lang}/home`}
        className="flex items-center gap-2 pr-5 shrink-0 group"
        style={{ borderRight: "0.5px solid var(--d-border)" }}
        aria-label="RoboReach — tornar a l'inici"
      >
        <Logo />
        <span className="text-[13px] font-medium text-d-text group-hover:text-white transition-colors">
          RoboReach
        </span>
      </Link>

      {/* ── Nav items ────────────────────────────────────────────────── */}
      <div className="flex items-center h-full ml-1" role="list">
        {/* Home — always visible, no session needed */}
        <NavItem href={`/${lang}/home`} label={dict.nav.home} />

        {/* Editions / My edition / My team depend on the user's role and
            memberships, so they stream in after the session resolves. */}
        <Suspense fallback={null}>
          <RoleNavItems lang={lang} dict={dict} />
        </Suspense>

        {/* My ROVs — always visible, no session needed */}
        <NavItem href={`/${lang}/my-rovs`} label={dict.nav.myRovs} />

        {/* Edit controls — the custom pilot controls editor */}
        <NavItem href={`/${lang}/pilot-controls`} label={dict.nav.editControls} />

        {/* Teaching and Admin, staff only — also stream in */}
        <Suspense fallback={null}>
          <StaffNavItems lang={lang} dict={dict} />
        </Suspense>
      </div>

      {/* ── Right rail ───────────────────────────────────────────────── */}
      <div className="ml-auto flex items-center gap-3">
        {/* Language switcher — no session needed */}
        <LanguageSwitcher currentLang={lang} />

        {/* Logout + role badge + avatar stream in; the fallback reserves
            the avatar circle's footprint so the bar doesn't shift. */}
        <Suspense fallback={<IdentityFallback />}>
          <IdentityRail lang={lang} dict={dict} />
        </Suspense>
      </div>
    </nav>
  );
}

// ── Session-dependent pieces (async — stream in behind Suspense) ─────────────

/**
 * The middle nav links whose set depends on the user's role:
 * staff browse all editions, students get "My edition" and "My team".
 */
async function RoleNavItems({ lang, dict }: NavbarProps) {
  const [user, profile] = await Promise.all([getCachedUser(), getCachedProfile()]);

  const isStaff = profile?.role === "teacher" || profile?.role === "admin";

  if (isStaff) {
    /* Staff moderate many editions, so they browse the full list */
    return <NavItem href={`/${lang}/editions`} label={dict.nav.editions} />;
  }

  // Students belong to at most one edition and one team (enforced by the
  // database since migration 007), so the navbar can point "My edition"
  // and "My team" at a single unambiguous destination.
  let myEditionId: string | null = null;
  let myTeamHref: string | null = null;
  if (user) {
    const supabase = await getServerClient();
    const [editionRes, teamRes] = await Promise.all([
      supabase
        .from("edition_members")
        .select("edition_id")
        .eq("user_id", user.id)
        .limit(1)
        .maybeSingle(),
      supabase
        .from("team_members")
        .select("team_id, teams(edition_id)")
        .eq("user_id", user.id)
        .limit(1)
        .maybeSingle(),
    ]);

    myEditionId = editionRes.data?.edition_id ?? null;

    // The teams embed through the team_id FK is a to-one object.
    const teamRow = teamRes.data as
      | { team_id: string; teams: { edition_id: string } | null }
      | null;
    if (teamRow?.teams) {
      myTeamHref = `/${lang}/editions/${teamRow.teams.edition_id}/teams/${teamRow.team_id}`;
    }
  }

  // No edition yet: "My edition" falls back to the browse page.
  const myEditionHref = myEditionId
    ? `/${lang}/editions/${myEditionId}`
    : `/${lang}/editions`;

  return (
    <>
      {/* My edition — the student's single edition, or the browse
          page when they have none yet. The active state is muted
          on the nested team page so "My team" highlights instead. */}
      <NavItem
        href={myEditionHref}
        label={dict.nav.myEdition}
        activeExcept={myEditionId ? `${myEditionHref}/teams` : undefined}
      />

      {/* My team — the student's team page, or an explanatory
          page (/my-team) when they are not in a team yet. */}
      <NavItem
        href={myTeamHref ?? `/${lang}/my-team`}
        label={dict.nav.myTeam}
      />
    </>
  );
}

/** Teaching and Admin links, rendered only for staff. */
async function StaffNavItems({ lang, dict }: NavbarProps) {
  const profile = await getCachedProfile();

  const isTeacher = profile?.role === "teacher";
  const isAdmin = profile?.role === "admin";
  if (!isTeacher && !isAdmin) return null;

  return (
    <>
      {/* Teaching: edition creation and management, for teachers and admins */}
      <NavItem href={`/${lang}/teaching`} label={dict.nav.teaching} />

      {/* Admin: technical tools, visible to admins only */}
      {isAdmin && <NavItem href={`/${lang}/admin`} label={dict.nav.admin} />}
    </>
  );
}

/** Logout button, teacher badge, and avatar — needs the profile. */
async function IdentityRail({ lang, dict }: NavbarProps) {
  const profile = await getCachedProfile();
  if (!profile) return null;

  const isTeacher = profile.role === "teacher";
  const username = profile.username ?? "";
  const initials = deriveInitials(username);

  return (
    <>
      {/* Sign out button */}
      <form action={signOut.bind(null, lang)}>
        <button
          type="submit"
          className="text-[11px] font-medium px-3 py-1.5 rounded transition-colors hover:opacity-80"
          style={{
            background: "rgba(139,32,32,0.15)",
            color: "var(--d-red-bright)",
            border: "0.5px solid rgba(239,68,68,0.25)",
          }}
          aria-label={dict.common.logout}
        >
          {dict.common.logout}
        </button>
      </form>

      {/* User identity — role badge + avatar circle */}
      <div className="flex items-center gap-2">
        {/*
         * "Instrument readout" label style from the design rules:
         * 10px / 500 / tracked uppercase. Only shown for teachers.
         */}
        {isTeacher && (
          <span
            className="text-[9px] font-medium tracking-[0.1em] uppercase px-2 py-0.5 rounded"
            style={{
              background: "rgba(26,110,181,0.15)",
              color: "var(--d-blue-bright)",
              border: "0.5px solid rgba(42,142,232,0.25)",
            }}
          >
            Teacher
          </span>
        )}

        {/*
         * Avatar circle — shows derived initials from the numeric
         * portion of the username (e.g. "u1234567" → "12").
         */}
        <Link href="#" className="hover:opacity-80 transition-opacity" aria-label={`Usuari: ${username}`} title={username}>
          <div
            className="w-[28px] h-[28px] rounded-full flex items-center justify-center text-[11px] font-medium shrink-0 select-none"
            style={{
              background: "var(--d-blue)",
              color: "#e0f0ff",
            }}
          >
            {initials}
          </div>
        </Link>
      </div>
    </>
  );
}

/**
 * Placeholder shown while the identity rail streams in: a dim empty avatar
 * circle with the same 28px footprint, so the right rail doesn't jump.
 */
function IdentityFallback() {
  return (
    <div
      className="w-[28px] h-[28px] rounded-full shrink-0"
      style={{
        background: "var(--d-card)",
        border: "0.5px solid var(--d-border)",
      }}
      aria-hidden="true"
    />
  );
}
