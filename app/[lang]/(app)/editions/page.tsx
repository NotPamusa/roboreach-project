/**
 * app/[lang]/(app)/editions/page.tsx
 *
 * Editions list page. Students browse every edition here and open one to
 * join it with the code their teacher shared. Edition metadata is public
 * read under RLS (the join code hash column is never exposed to clients),
 * so no membership is needed to see the list.
 *
 * The list itself lives in a client component (editions-list.tsx) so it
 * can filter as the student types. This page fetches the data server side
 * and hands over plain serializable rows.
 *
 * Full accounts only: the proxy redirects guests to /my-rovs and
 * unauthenticated visitors to /login.
 */

import { notFound, redirect } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { createClient } from "@/lib/supabase/server";
import { SectionLabel } from "@/components/section-label";
import { EditionsList, type EditionListItem } from "./editions-list";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function EditionsPage({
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

  // All editions plus the user's own memberships, fetched in parallel.
  const [editionsRes, membershipRes] = await Promise.all([
    supabase
      .from("editions")
      .select("id, name, year, location, finished, closed")
      .order("year", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("edition_members")
      .select("edition_id")
      .eq("user_id", user.id),
  ]);

  const joinedIds = new Set(
    (membershipRes.data ?? []).map((row) => row.edition_id)
  );

  const rows: EditionListItem[] = (editionsRes.data ?? []).map((edition) => ({
    id: edition.id,
    name: edition.name,
    year: edition.year,
    location: edition.location,
    finished: edition.finished,
    closed: edition.closed,
    joined: joinedIds.has(edition.id),
  }));

  // Open editions first, closed ones at the end. The query already sorted
  // by year and creation date, and this partition keeps that order within
  // each group.
  const editions = [
    ...rows.filter((row) => !row.closed),
    ...rows.filter((row) => row.closed),
  ];

  return (
    <div className="flex flex-col flex-1 w-full max-w-5xl mx-auto px-6 py-10 gap-6">
      <header>
        <SectionLabel>{dict.editions.title}</SectionLabel>
        <h1 className="text-lg font-medium text-d-text mt-1">
          {dict.editions.subtitle}
        </h1>
      </header>

      <EditionsList
        lang={lang}
        editions={editions}
        labels={{
          findLabel: dict.editions.findLabel,
          searchPlaceholder: dict.editions.searchPlaceholder,
          noEditions: dict.editions.noEditions,
          noResults: dict.editions.noResults,
          chipJoined: dict.editions.chipJoined,
          chipClosed: dict.editions.chipClosed,
          chipFinished: dict.editions.chipFinished,
        }}
      />
    </div>
  );
}
