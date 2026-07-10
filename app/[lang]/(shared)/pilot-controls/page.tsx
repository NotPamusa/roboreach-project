/**
 * app/[lang]/(shared)/pilot-controls/page.tsx
 *
 * The "edit your pilot controls" page: students customize the pilot HUD's
 * controls (rename the command each button sends, rebind keys, swap the
 * button pad for a joystick or the up/down buttons for a depth lever), save
 * setups to their account, and share them with classmates by short code.
 *
 * Thin server component: locale guard, dictionary, and the initial list of
 * the visitor's saved configs (RLS makes the query owner-only). Everything
 * interactive lives in <ControlsEditor> (controls-editor.tsx). Served to
 * both guests and full accounts; the (shared) layout provides the right
 * navbar and bootstraps the anonymous session for guests.
 */

import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { getServerClient } from "@/lib/supabase/queries";
import {
  type SavedControlsConfig,
  validateControlsConfig,
} from "@/lib/controls/config";
import { ControlsEditor } from "./controls-editor";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function PilotControlsPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;

  if (!hasLocale(lang)) notFound();

  const dict = await getDictionary(lang);
  const supabase = await getServerClient();

  // The visitor's saved configs. Each blob is validated so the editor only
  // ever sees well-formed configs; unreadable rows (or the table not
  // existing yet) simply leave the list empty.
  let configs: SavedControlsConfig[] = [];
  try {
    const { data } = await supabase
      .from("control_configs")
      .select("id, name, config")
      .order("updated_at", { ascending: false });
    configs = (data ?? []).flatMap((row) => {
      const config = validateControlsConfig(row.config);
      return config ? [{ id: row.id, name: row.name, config }] : [];
    });
  } catch {
    // Leave configs empty.
  }

  return <ControlsEditor dict={dict} initialConfigs={configs} />;
}
