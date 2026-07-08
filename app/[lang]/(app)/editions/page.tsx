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

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import {
  getCachedUser,
  getCachedProfile,
  getServerClient,
} from "@/lib/supabase/queries";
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
  const supabase = await getServerClient();

  // Request-scoped cached lookup, shared with the navbar.
  const user = await getCachedUser();

  // The proxy already guards this route, this is just a safety net.
  if (!user) redirect(`/${lang}/login`);

  // All editions, the user's own memberships (with the edition name for
  // the "your edition" banner), and their role, fetched in parallel.
  // The profile comes from the shared cache (also used by the navbar).
  const [editionsRes, membershipRes, profile] = await Promise.all([
    supabase
      .from("editions")
      .select("id, name, year, location, finished, closed")
      .order("year", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("edition_members")
      .select("edition_id, editions(name)")
      .eq("user_id", user.id),
    getCachedProfile(),
  ]);

  // PostgREST returns the to-one editions embed as an object.
  const memberships = (membershipRes.data ?? []) as unknown as {
    edition_id: string;
    editions: { name: string } | null;
  }[];

  const joinedIds = new Set(memberships.map((row) => row.edition_id));

  // Students belong to one edition at most. When they have one, a banner
  // pins it at the top and explains they must leave it to switch. Staff
  // browse freely, so no banner for them.
  const isStaff =
    profile?.role === "teacher" || profile?.role === "admin";
  const myEdition = !isStaff ? memberships[0] ?? null : null;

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

      {/* ── Your edition banner, students with a membership only ─────── */}
      {myEdition && (
        <section
          className="rounded-lg p-5 flex flex-wrap items-center gap-3"
          style={{
            background: "var(--d-card)",
            border: "0.5px solid var(--d-border-bright)",
          }}
        >
          <div className="flex-1 min-w-[200px]">
            <SectionLabel>{dict.editions.currentEditionLabel}</SectionLabel>
            <p className="text-[13px] font-medium text-d-text mt-1">
              {myEdition.editions?.name ?? "?"}
            </p>
            <p className="text-[10px] text-d-text-dim mt-1">
              {dict.editions.switchHint}
            </p>
          </div>
          <Link
            href={`/${lang}/editions/${myEdition.edition_id}`}
            className="px-4 py-2 rounded-md bg-d-blue hover:bg-[#182a42] border border-d-blue-bright text-[#e0f0ff] hover:text-d-text text-sm font-medium transition-colors"
          >
            {dict.editions.openEditionBtn}
          </Link>
        </section>
      )}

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
