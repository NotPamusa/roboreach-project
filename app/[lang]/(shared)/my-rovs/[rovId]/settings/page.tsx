/**
 * app/[lang]/(shared)/my-rovs/[rovId]/settings/page.tsx
 *
 * Server component that fetches a single ROV and loads the settings form.
 */

import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../../../dictionaries";
import { getCachedUser, getServerClient } from "@/lib/supabase/queries";
import { SettingsForm } from "./settings-form";

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function RovSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string; rovId: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const { lang, rovId } = await params;
  const { from } = await searchParams;

  if (!hasLocale(lang)) notFound();

  const dict = await getDictionary(lang);
  const supabase = await getServerClient();

  // Request-scoped cached lookup, shared with the (shared) layout.
  const user = await getCachedUser();

  if (!user) {
    notFound();
  }

  // Fetch the ROV details
  const { data: rov, error } = await supabase
    .from("rovs")
    .select("*")
    .eq("id", rovId)
    .single();

  if (error || !rov) {
    notFound();
  }

  // The page serves personal ROVs (owned by this user) and team ROVs
  // (owned by a team this user belongs to). RLS also lets staff read any
  // ROV, so the row existing is not enough, the ownership is checked
  // explicitly to keep teachers from landing on someone else's settings.
  if (rov.owner_user_id !== user.id) {
    if (!rov.owner_team_id) notFound();

    const { data: membership } = await supabase
      .from("team_members")
      .select("team_id")
      .eq("team_id", rov.owner_team_id)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!membership) notFound();
  }

  // Build the back redirect URL safely (ensuring it is an internal path)
  let backHref = `/${lang}/my-rovs`;
  if (from && from.startsWith("/")) {
    backHref = from;
  }

  return (
    <div className="flex flex-col flex-1 px-6 py-12 max-w-xl mx-auto w-full justify-center">
      <SettingsForm rov={rov} lang={lang} dict={dict} backHref={backHref} />
    </div>
  );
}
