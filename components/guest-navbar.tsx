/**
 * components/guest-navbar.tsx
 *
 * Top navigation bar shown on guest/anonymous pages.
 * Very similar to components/navbar.tsx, but instead of user avatar
 * it contains a "Sign in" CTA and has no home/admin tabs.
 */

import Link from "next/link";
import { LanguageSwitcher } from "@/components/language-switcher";
import NavItem from "./navbar-item";
import { Logo } from "./logo";

interface GuestNavbarProps {
  lang: string;
  dict: {
    nav: { myRovs: string; editControls: string; signIn: string };
  };
}

export default function GuestNavbar({ lang, dict }: GuestNavbarProps) {
  return (
    <nav
      className="relative z-10 flex items-center h-[44px] px-4 shrink-0"
      style={{
        background: "var(--d-surface)",
        borderBottom: "0.5px solid var(--d-border)",
      }}
      aria-label="Guest navigation"
    >
      {/* ── Logo — leads to the public landing page for guests ───────── */}
      <Link
        href={`/${lang}`}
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
        {/* My ROVs and the controls editor are open to guests too */}
        <NavItem href={`/${lang}/my-rovs`} label={dict.nav.myRovs} />
        <NavItem href={`/${lang}/pilot-controls`} label={dict.nav.editControls} />
      </div>

      {/* ── Right rail ───────────────────────────────────────────────── */}
      <div className="ml-auto flex items-center gap-3">
        {/* Language switcher */}
        <LanguageSwitcher currentLang={lang} />

        {/* Sign in CTA */}
        <Link
          href={`/${lang}/login`}
          className="flex items-center px-3 py-1 rounded text-[11px] font-medium transition-colors hover:bg-d-blue-bright/20"
          style={{
            background: "rgba(42,142,232,0.1)",
            color: "var(--d-blue-bright)",
            border: "0.5px solid rgba(42,142,232,0.3)",
          }}
        >
          {dict.nav.signIn}
        </Link>
      </div>
    </nav>
  );
}
