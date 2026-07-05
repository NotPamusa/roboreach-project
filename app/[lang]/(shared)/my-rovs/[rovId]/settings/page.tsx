/**
 * app/[lang]/(shared)/my-rovs/[rovId]/settings/page.tsx
 *
 * Server component that fetches a single ROV and loads the settings form.
 */

import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../../../dictionaries";
import { createClient } from "@/lib/supabase/server";
import { SettingsForm } from "./settings-form";

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function RovSettingsPage({
  params,
}: {
  params: Promise<{ lang: string; rovId: string }>;
}) {
  const { lang, rovId } = await params;

  if (!hasLocale(lang)) notFound();

  const dict = await getDictionary(lang);
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    notFound();
  }

  // Fetch the ROV details
  const { data: rov, error } = await supabase
    .from("rovs")
    .select("*")
    .eq("id", rovId)
    .single();

  if (error || !rov || rov.owner_user_id !== user.id) {
    notFound();
  }

  return (
    <div className="flex flex-col flex-1 px-6 py-12 max-w-xl mx-auto w-full justify-center">
      <SettingsForm rov={rov} lang={lang} dict={dict} />
    </div>
  );
}
