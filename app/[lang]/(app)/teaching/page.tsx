/**
 * app/[lang]/(app)/teaching/page.tsx
 *
 * Teaching dashboard for teachers and admins: create new editions and
 * jump into the management page of existing ones.
 *
 * Which editions are listed depends on the role:
 *   - Teachers see the editions they are a member of. Membership in
 *     edition_members is how the app links a teacher to "their" editions
 *     (creating an edition adds the creator as a member automatically).
 *   - Admins see every edition.
 *
 * This scoping is a UI convenience, not a security boundary: RLS allows
 * any teacher to manage any edition. The page level guard below plus RLS
 * are the actual protection (the proxy does not role-gate routes).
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
import { Chip } from "@/components/chip";
import { CreateEditionForm } from "./create-edition-form";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// The edition_members(count) aggregate embeds as a one element array.
interface EditionRow {
  id: string;
  name: string;
  year: number;
  location: string | null;
  finished: boolean;
  closed: boolean;
  edition_members: { count: number }[];
}

export default async function TeachingPage({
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

  // Role, all editions with member counts, and the user's own
  // memberships, fetched in parallel. The profile comes from the
  // shared cache (also used by the navbar).
  const [profile, editionsRes, membershipsRes] = await Promise.all([
    getCachedProfile(),
    supabase
      .from("editions")
      .select("id, name, year, location, finished, closed, edition_members(count)")
      .order("year", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("edition_members")
      .select("edition_id")
      .eq("user_id", user.id),
  ]);

  const role = profile?.role;

  // Students and guests have no business here; send them home.
  if (role !== "teacher" && role !== "admin") {
    redirect(`/${lang}/home`);
  }

  const isAdmin = role === "admin";
  const myEditionIds = new Set(
    (membershipsRes.data ?? []).map((row) => row.edition_id)
  );

  // Teachers only see editions they belong to; admins see everything.
  const allEditions = (editionsRes.data ?? []) as EditionRow[];
  const editions = isAdmin
    ? allEditions
    : allEditions.filter((edition) => myEditionIds.has(edition.id));

  // Singular or plural member count with the value substituted inline.
  const memberCountLabel = (count: number) =>
    (count === 1
      ? dict.editions.memberCountOne
      : dict.editions.memberCountOther
    ).replace("{count}", String(count));

  return (
    <div className="flex flex-col flex-1 w-full max-w-5xl mx-auto px-6 py-10 gap-6">
      {/* ── Page header ─────────────────────────────────────────────── */}
      <header>
        <SectionLabel>{dict.teaching.title}</SectionLabel>
        <h1 className="text-lg font-medium text-d-text mt-1">
          {dict.teaching.title}
        </h1>
        <p className="text-[11px] text-d-text-muted mt-0.5">
          {dict.teaching.subtitle}
        </p>
      </header>

      {/* ── Create edition ──────────────────────────────────────────── */}
      <CreateEditionForm
        lang={lang}
        labels={{
          newEditionBtn: dict.teaching.newEditionBtn,
          createTitle: dict.teaching.createTitle,
          nameLabel: dict.teaching.nameLabel,
          namePlaceholder: dict.teaching.namePlaceholder,
          yearLabel: dict.teaching.yearLabel,
          locationLabel: dict.teaching.locationLabel,
          locationPlaceholder: dict.teaching.locationPlaceholder,
          createBtn: dict.teaching.createBtn,
          creating: dict.teaching.creating,
          cancelBtn: dict.teaching.cancelBtn,
          errorInvalidFields: dict.teaching.errorInvalidFields,
          errorGeneric: dict.teaching.errorGeneric,
        }}
      />

      {/* ── Manageable editions ─────────────────────────────────────── */}
      <section>
        <SectionLabel className="mb-3">
          {isAdmin
            ? dict.teaching.allEditionsLabel
            : dict.teaching.yourEditionsLabel}
        </SectionLabel>

        {editions.length === 0 ? (
          <p className="text-[12px] text-d-text-muted py-2">
            {dict.teaching.noEditions}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {editions.map((edition) => (
              <li key={edition.id}>
                <Link
                  href={`/${lang}/editions/${edition.id}/manage`}
                  className="flex items-center justify-between gap-3 p-4 rounded-lg bg-[#090e1a]/60 border border-d-border hover:border-d-border-bright transition-all"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-d-text truncate">
                      {edition.name}
                    </div>
                    <div className="text-[11px] text-d-text-muted truncate">
                      {edition.year}
                      {edition.location ? ` · ${edition.location}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {edition.closed && (
                      <Chip variant="muted">{dict.editions.chipClosed}</Chip>
                    )}
                    {edition.finished && (
                      <Chip variant="dim">{dict.editions.chipFinished}</Chip>
                    )}
                    <span className="text-[11px] text-d-text-muted">
                      {memberCountLabel(
                        edition.edition_members?.[0]?.count ?? 0
                      )}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
