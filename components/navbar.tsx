/**
 * components/navbar.tsx
 *
 * Shared top navigation bar shown on all "logged-in" pages
 * (home, admin, future pages). It is NOT shown on the pilot page,
 * the landing page, or auth pages — those use their own layouts.
 *
 * This is a Server Component. The active-state logic for nav links
 * lives in the `NavItem` client sub-component (navbar-item.tsx).
 */

import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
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

// ── Navbar ───────────────────────────────────────────────────────────────────

export default async function Navbar({ lang, dict }: NavbarProps) {
  // Fetch session server-side — zero client JS cost
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Fetch the user's profile (role + username)
  let profile: { username: string; role: string } | null = null;
  if (user) {
    const { data } = await supabase
      .from("profiles")
      .select("username, role")
      .eq("user_id", user.id)
      .single();
    profile = data;
  }

  const isTeacher = profile?.role === "teacher";
  const isAdmin = profile?.role === "admin";
  // Staff covers both roles: teachers and admins share the Teaching area.
  const isStaff = isTeacher || isAdmin;
  const username = profile?.username ?? "";
  const initials = deriveInitials(username);

  // Students belong to at most one edition and one team (enforced by the
  // database since migration 007), so the navbar can point "My edition"
  // and "My team" at a single unambiguous destination. Staff keep the
  // plain "Editions" browse link instead, since they moderate many.
  let myEditionId: string | null = null;
  let myTeamHref: string | null = null;
  if (user && !isStaff) {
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
        {/* Home — always visible */}
        <NavItem href={`/${lang}/home`} label={dict.nav.home} />

        {isStaff ? (
          /* Staff moderate many editions, so they browse the full list */
          <NavItem href={`/${lang}/editions`} label={dict.nav.editions} />
        ) : (
          <>
            {/* My edition — the student's single edition, or the browse
                page when they have none yet. The active state is muted
                on the nested team page so "My team" highlights instead. */}
            <NavItem
              href={myEditionHref}
              label={dict.nav.myEdition}
              activeExcept={
                myEditionId ? `${myEditionHref}/teams` : undefined
              }
            />

            {/* My team — the student's team page, or an explanatory
                page (/my-team) when they are not in a team yet. */}
            <NavItem
              href={myTeamHref ?? `/${lang}/my-team`}
              label={dict.nav.myTeam}
            />
          </>
        )}

        {/* My ROVs — the user's personal ROV instances */}
        <NavItem href={`/${lang}/my-rovs`} label={dict.nav.myRovs} />

        {/* Teaching: edition creation and management, for teachers and admins */}
        {isStaff && (
          <NavItem href={`/${lang}/teaching`} label={dict.nav.teaching} />
        )}

        {/* Admin: technical tools, visible to admins only */}
        {isAdmin && (
          <NavItem href={`/${lang}/admin`} label={dict.nav.admin} />
        )}
      </div>

      {/* ── Right rail ───────────────────────────────────────────────── */}
      <div className="ml-auto flex items-center gap-3">
        {/* Language switcher */}
        <LanguageSwitcher currentLang={lang} />

        {/* Sign out button — shown when user is logged in */}
        {profile && (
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
        )}

        {/* User identity — role badge + avatar circle */}
        {profile && (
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
        )}
      </div>
    </nav>
  );
}
