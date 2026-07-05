/**
 * app/[lang]/(app)/editions/[editionId]/page.tsx
 *
 * Edition detail page. Will eventually show the teams of this edition and
 * let students browse, join or create one, plus manage the team ROV.
 * For now it fetches the edition (public-read RLS allows it) so the header
 * is real, and shows a placeholder for the teams section.
 */

import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../../dictionaries";
import { createClient } from "@/lib/supabase/server";
import { SectionLabel } from "@/components/section-label";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function EditionDetailPage({
  params,
}: {
  params: Promise<{ lang: string; editionId: string }>;
}) {
  const { lang, editionId } = await params;

  if (!hasLocale(lang)) notFound();

  const dict = await getDictionary(lang);
  const supabase = await createClient();

  // Edition metadata is publicly readable, so this works for any member.
  const { data: edition } = await supabase
    .from("editions")
    .select("id, name, year, location")
    .eq("id", editionId)
    .maybeSingle();

  if (!edition) notFound();

  return (
    <div className="flex flex-col flex-1 w-full max-w-5xl mx-auto px-6 py-10 gap-6">
      <header>
        <SectionLabel>{dict.editions.title}</SectionLabel>
        <h1 className="text-lg font-medium text-d-text mt-1">
          {edition.name}
        </h1>
        <p className="text-[11px] text-d-text-muted mt-0.5">
          {edition.year}
          {edition.location ? ` · ${edition.location}` : ""}
        </p>
      </header>

      <section>
        <SectionLabel className="mb-2">
          {dict.editions.detailTeamsTitle}
        </SectionLabel>
        <div
          className="rounded-lg p-5"
          style={{
            background: "var(--d-card)",
            border: "0.5px solid var(--d-border)",
          }}
        >
          <p className="text-[12px] text-d-text-muted leading-relaxed">
            {dict.editions.detailComingSoon}
          </p>
        </div>
      </section>
    </div>
  );
}
