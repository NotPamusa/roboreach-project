/**
 * app/[lang]/(app)/home/page.tsx
 *
 * Post-login home page — the mission lobby.
 *
 * Structure:
 *   ┌───────────────────────────────────────────┐
 *   │  Greeting + user status card              │
 *   │    • If ROV assigned: ROV name + Launch   │
 *   │    • If no ROV: empty state + CTA         │
 *   ├───────────────────────────────────────────┤
 *   │  ROV Fleet grid                           │
 *   │    • One card per ROV from DB             │
 *   │    • Status chip: Online / Offline / In use│
 *   │    • "Select ROV" → /[lang]/rovs          │
 *   └───────────────────────────────────────────┘
 *
 * This is a Server Component.
 */

import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { getDictionary, hasLocale } from "../../dictionaries";
import { createClient } from "@/lib/supabase/server";

// ── Types ────────────────────────────────────────────────────────────────────

interface Rov {
  id: string;
  name: string;
  locked_by: string | null;
  online: boolean;
}

interface Profile {
  id: string;
  username: string;
  role: string;
}

// ── Sub-components ───────────────────────────────────────────────────────────

/**
 * Section label — 9px tracked uppercase, "instrument readout" style
 * per the design rules.
 */
function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p
      className="text-[9px] font-medium tracking-[0.1em] uppercase mb-3"
      style={{ color: "var(--d-text-dim)" }}
    >
      {children}
    </p>
  );
}

/**
 * Status chip — replicates the chip system from the design example.
 * Variants: live (green), offline (muted), inUse (blue)
 */
type ChipVariant = "live" | "offline" | "inUse";

function StatusChip({
  variant,
  label,
}: {
  variant: ChipVariant;
  label: string;
}) {
  const styles: Record<ChipVariant, React.CSSProperties> = {
    live: {
      background: "rgba(58,216,120,0.12)",
      color: "var(--d-green-bright)",
      border: "0.5px solid rgba(58,216,120,0.25)",
    },
    offline: {
      background: "rgba(90,132,168,0.12)",
      color: "var(--d-text-muted)",
      border: "0.5px solid var(--d-border)",
    },
    inUse: {
      background: "rgba(26,110,181,0.15)",
      color: "var(--d-blue-bright)",
      border: "0.5px solid rgba(42,142,232,0.25)",
    },
  };

  return (
    <span
      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium"
      style={styles[variant]}
    >
      {/* Pulsing dot for live status */}
      {variant === "live" && (
        <span
          className="w-1.5 h-1.5 rounded-full bg-current"
          style={{ animation: "pulse-dot 1.4s ease-in-out infinite" }}
          aria-hidden="true"
        />
      )}
      {label}
    </span>
  );
}

// ── User status card ─────────────────────────────────────────────────────────

function UserStatusCard({
  assignedRov,
  lang,
  dict,
}: {
  assignedRov: Rov | null;
  lang: string;
  dict: Record<string, string>;
}) {
  if (assignedRov) {
    return (
      <section aria-labelledby="status-heading">
        <SectionLabel>{dict.yourRov}</SectionLabel>

        <div
          className="rounded-lg p-4"
          style={{
            background: "var(--d-card)",
            border: "0.5px solid var(--d-border)",
          }}
        >
          <div
            className="flex items-center gap-4"
            style={{ borderLeft: "2px solid var(--d-blue-bright)", paddingLeft: "12px" }}
          >
            <div className="flex-1 min-w-0">
              <p
                id="status-heading"
                className="text-[11px] font-medium"
                style={{ color: "var(--d-text-muted)" }}
              >
                {dict.yourRov}
              </p>
              <p
                className="text-[15px] font-medium mt-0.5"
                style={{ color: "var(--d-text)" }}
              >
                {assignedRov.name}
              </p>
            </div>

            <StatusChip variant="live" label={dict.statusOnline} />

            {/* Launch pilot view button */}
            <Link
              href={`/${lang}/pilot/${assignedRov.id}`}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[11px] font-medium transition-colors"
              style={{
                background: "var(--d-blue)",
                border: "0.5px solid var(--d-blue-bright)",
                color: "#e0f0ff",
              }}
            >
              {/* Play icon */}
              <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true">
                <polygon points="2,1 9,5 2,9" />
              </svg>
              {dict.launchPilot}
            </Link>
          </div>
        </div>
      </section>
    );
  }

  // No assigned ROV: distinct selection block
  return (
    <section aria-labelledby="selection-heading" className="mt-4">
      <div
        className="rounded-lg p-8 flex flex-col items-center text-center gap-5"
        style={{
          background: "var(--d-card)",
          border: "0.5px solid var(--d-border)",
        }}
      >
        <p
          id="selection-heading"
          className="text-[15px]"
          style={{ color: "var(--d-text-muted)" }}
        >
          {dict.selectRov}
        </p>

        <Link
          href={`/${lang}/rovs`}
          className="flex items-center gap-2 px-6 py-3 rounded-lg text-[14px] font-medium transition-colors hover:bg-[#182a42]"
          style={{
            background: "var(--d-blue)",
            border: "0.5px solid var(--d-blue-bright)",
            color: "#e0f0ff",
          }}
        >
          {dict.goToSelection}
        </Link>
      </div>
    </section>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function HomePage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;

  // Validate locale
  if (!hasLocale(lang)) notFound();

  const dict = await getDictionary(lang);

  // ── Auth check ─────────────────────────────────────────────────────────────
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // If not logged in, redirect to login page
  if (!user) {
    redirect(`/${lang}/login`);
  }

  // ── Fetch data ─────────────────────────────────────────────────────────────

  // Profile (role + username) of the current user
  const { data: profile } = await supabase
    .from("profiles")
    .select("id, username, role")
    .eq("id", user.id)
    .single<Profile>();

  // The ROV currently locked by this user (if any)
  const { data: assignedRov, error: rovError } = await supabase
    .from("rovs")
    .select("id, name, locked_by, online")
    .eq("locked_by", user.id)
    .maybeSingle<Rov>();

  if (rovError) {
    console.error("Error fetching assigned ROV:", rovError);
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  const d = dict.home as Record<string, string>;

  return (
    <div className="flex flex-col flex-1 px-6 py-6 max-w-4xl mx-auto w-full gap-8">

      {/* ── Page heading ── */}
      <header>
        <p
          className="text-[10px] font-medium tracking-[0.1em] uppercase"
          style={{ color: "var(--d-text-dim)" }}
        >
          {d.greeting}
        </p>
        <h1
          className="text-[22px] font-medium mt-0.5"
          style={{ color: "var(--d-text)" }}
        >
          {profile?.username ?? user.email?.split('@')[0]}
        </h1>
      </header>

      {/* ── User status card ── */}
      <UserStatusCard
        assignedRov={assignedRov}
        lang={lang}
        dict={d}
      />

    </div>
  );
}
