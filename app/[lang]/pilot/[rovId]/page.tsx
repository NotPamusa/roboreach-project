/**
 * app/[lang]/pilot/[rovId]/page.tsx
 *
 * Thin server component for the immersive fullscreen pilot view.
 *
 * Responsibilities (server-only):
 *   1. Validate the locale param and redirect to 404 if unknown
 *   2. Authenticate the session via Supabase (server client)
 *   3. Fetch the ROV record and verify ownership — 404 if not found or not owned
 *   4. Load the i18n dictionary
 *   5. Render the BubblesLayer (deterministic server markup) and
 *      hand everything to the <PilotHUD> client component
 *
 * No navbar or footer — the page is intentionally fullscreen.
 * See pilot-hud.tsx for all interactive state and controls.
 */

import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { createClient } from "@/lib/supabase/server";
import {
  type SavedControlsConfig,
  validateControlsConfig,
} from "@/lib/controls/config";
import { PilotHUD } from "./pilot-hud";

// ─── Bubbles layer (server-rendered) ─────────────────────────────────────────
// Defined here so the initial HTML already contains the bubble markup,
// avoiding a flash of empty background on mount.
// Values are deterministic (no Math.random) to keep SSR and hydration in sync.

// Each entry: [left %, size px, duration s, delay s]
const BUBBLE_PARAMS: [number, number, number, number][] = [
  [5, 10, 18, -2],
  [12, 6, 22, -7],
  [20, 14, 16, -4],
  [28, 8, 24, -1],
  [35, 18, 20, -9],
  [43, 5, 28, -6],
  [51, 12, 15, -3],
  [60, 9, 21, -8],
  [68, 16, 17, -5],
  [75, 7, 25, -2],
  [82, 11, 19, -7],
  [90, 20, 23, -4],
  [96, 8, 26, -1],
];

function BubblesLayer() {
  return (
    <div className="bubbles-layer" aria-hidden="true" style={{ opacity: 0.3 }}>
      {BUBBLE_PARAMS.map(([left, size, duration, delay], i) => (
        <div
          key={i}
          className="bubble"
          style={{
            left: `${left}%`,
            width: `${size}px`,
            height: `${size}px`,
            animationDuration: `${duration}s`,
            animationDelay: `${delay}s`,
          }}
        />
      ))}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default async function PilotPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string; rovId: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const { lang, rovId } = await params;
  const { from } = await searchParams;

  // 1. Locale guard
  if (!hasLocale(lang)) notFound();

  // 2. Load dictionary and Supabase client in parallel
  const [dict, supabase] = await Promise.all([
    getDictionary(lang),
    createClient(),
  ]);

  // 3. Fetch the ROV — the RLS policy on the `rovs` table already ensures
  //    only the owner (or authorised team member) can read this row, so
  //    a null result means "not found OR not authorised" → 404 is correct.
  const { data: rov } = await supabase
    .from("rovs")
    .select("id, name, token")
    .eq("id", rovId)
    .single();

  if (!rov) notFound();

  // 4. Fetch the pilot's saved custom control configs (RLS: owner-only).
  //    Each blob is validated here so the HUD only ever sees well-formed
  //    configs; anything unreadable (or the table not existing yet) simply
  //    leaves the list empty and the built-in presets still work.
  let customConfigs: SavedControlsConfig[] = [];
  try {
    const { data } = await supabase
      .from("control_configs")
      .select("id, name, config")
      .order("updated_at", { ascending: false });
    customConfigs = (data ?? []).flatMap((row) => {
      const config = validateControlsConfig(row.config);
      return config ? [{ id: row.id, name: row.name, config }] : [];
    });
  } catch {
    // Leave customConfigs empty.
  }

  // 5. Build the back redirect URL safely (ensuring it is an internal path),
  //    falling back to the personal my-rovs list.
  let backHref = `/${lang}/my-rovs`;
  if (from && from.startsWith("/")) {
    backHref = from;
  }

  // 6. Render: the bubbles are absolutely positioned behind the HUD so they
  //    animate freely across the full viewport without affecting layout flow.
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        overflow: "hidden",
        background: "var(--d-bg)",
      }}
    >
      {/* Ambient background bubbles (SSR, no JS, behind everything) */}
      <BubblesLayer />

      {/* Fullscreen interactive HUD (Client Component, stacked above bubbles) */}
      <div style={{ position: "relative", zIndex: 1, height: "100%" }}>
        <PilotHUD
          rov={{ id: rov.id, name: rov.name, token: rov.token }}
          lang={lang}
          dict={dict}
          customConfigs={customConfigs}
          backHref={backHref}
        />
      </div>
    </div>
  );
}
