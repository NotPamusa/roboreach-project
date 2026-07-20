/**
 * app/[lang]/editions/[editionId]/project/page.tsx
 *
 * Fullscreen projection page for an edition's join code. Teachers open
 * this in a new window from the manage page and put it on the classroom
 * projector: the code in very big text, plus a four step visual guide
 * for students on how to join the edition.
 *
 * It lives outside the (app) route group on purpose, like the pilot
 * page, so it renders without the navbar and uses the whole screen.
 *
 * The tutorial images live in /public/tutorial/ as annotated
 * screenshots. Screenshots show localized UI, so each step first looks
 * for join-step-N-{lang}.png and falls back to the language-neutral
 * join-step-N.png when no localized capture exists for the current
 * locale (see stepImage below).
 *
 * Access mirrors the manage page: students are sent to the student
 * facing edition page, and get_join_code() re-checks the caller's role
 * inside the database anyway.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import Image from "next/image";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getDictionary, hasLocale } from "../../../dictionaries";
import {
  getCachedUser,
  getCachedProfile,
  getServerClient,
} from "@/lib/supabase/queries";
import { SectionLabel } from "@/components/section-label";
import { BubblesLayer } from "@/components/bubbles-layer";
import { Logo } from "@/components/logo";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function ProjectJoinCodePage({
  params,
}: {
  params: Promise<{ lang: string; editionId: string }>;
}) {
  const { lang, editionId } = await params;

  if (!hasLocale(lang)) notFound();

  const dict = await getDictionary(lang);
  const supabase = await getServerClient();

  // Request-scoped cached lookup, shared with the navbar.
  const user = await getCachedUser();

  if (!user) redirect(`/${lang}/login`);

  // Caller role, edition name and the plaintext code in parallel. The
  // profile comes from the shared cache (also used by the navbar).
  const [profile, editionRes, codeRes] = await Promise.all([
    getCachedProfile(),
    supabase
      .from("editions")
      .select("id, name, year, location")
      .eq("id", editionId)
      .maybeSingle(),
    supabase.rpc("get_join_code", { p_edition_id: editionId }),
  ]);

  const role = profile?.role;
  if (role !== "teacher" && role !== "admin") {
    redirect(`/${lang}/editions/${editionId}`);
  }

  const edition = editionRes.data;
  if (!edition) notFound();

  const code = (codeRes.data as string | null) ?? null;

  // The host students must type in their browser, shown in step 1.
  const host = (await headers()).get("host") ?? "";

  // One caption and one screenshot per tutorial step. Screenshots show
  // localized UI, so the file name carries the current locale
  // (join-step-N-{lang}.png), falling back to the language-neutral
  // join-step-N.png for locales without their own capture.
  const stepImage = (step: number) => {
    const localized = `join-step-${step}-${lang}.png`;
    const onDisk = existsSync(join(process.cwd(), "public", "tutorial", localized));
    return onDisk ? `/tutorial/${localized}` : `/tutorial/join-step-${step}.png`;
  };

  const steps = [
    {
      caption: dict.teaching.projectStep1.replace("{host}", host),
      image: stepImage(1),
    },
    {
      caption: dict.teaching.projectStep2,
      image: stepImage(2),
    },
    {
      caption: dict.teaching.projectStep3.replace("{name}", edition.name),
      image: stepImage(3),
    },
    {
      caption: dict.teaching.projectStep4,
      image: stepImage(4),
    },
  ];

  return (
    <div className="flex flex-col flex-1 relative overflow-hidden">
      {/* Rising bubbles background, same as the app layout */}
      <BubblesLayer />

      <main className="relative z-10 flex-1 flex flex-col items-center gap-8 px-6 py-10 overflow-auto">
        {/* ── Brand and edition header ─────────────────────────────── */}
        {/* Name, year and location are exactly the fields students search
            editions by, so all three are shown large to make spotting the
            right one from across the room easy. */}
        <header className="flex flex-col items-center gap-3">
          <div className="flex items-center gap-2">
            <Logo width={22} height={22} />
            <span className="text-[13px] font-medium text-d-text-muted">
              RoboReach
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            <h1 className="text-[clamp(32px,5vw,56px)] font-medium leading-tight text-d-text text-center">
              {edition.name}
            </h1>
            <div className="flex items-center gap-2">
              {/* Location is optional on an edition, so only shown when set */}
              {edition.location && (
                <span
                  className="px-4 py-1 rounded-full text-[clamp(16px,2vw,22px)] font-medium tracking-wide"
                  style={{
                    background: "rgba(90, 132, 168, 0.12)",
                    color: "var(--d-text-muted)",
                    border: "0.5px solid var(--d-border)",
                  }}
                >
                  {edition.location}
                </span>
              )}
              {/* Show year */}
              <span
                className="px-4 py-1 rounded-full text-[clamp(16px,2vw,22px)] font-medium tracking-wide"
                style={{
                  background: "rgba(26, 110, 181, 0.15)",
                  color: "var(--d-blue-bright)",
                  border: "0.5px solid rgba(42, 142, 232, 0.25)",
                }}
              >
                {edition.year}
              </span>
            </div>
          </div>
        </header>

        {/* ── The join code, as big as it gets ─────────────────────── */}
        <section className="flex flex-col items-center gap-2">
          <SectionLabel>{dict.teaching.joinCodeLabel}</SectionLabel>
          {code ? (
            <div className="font-mono text-[clamp(56px,14vw,150px)] leading-none tracking-[0.3em] text-d-text text-center break-all pl-[0.3em]">
              {code}
            </div>
          ) : (
            <p className="text-lg text-d-text-dim py-6">
              {dict.teaching.noCodeTitle}
            </p>
          )}
        </section>

        {/* ── How to join, one card per step ───────────────────────── */}
        {/* Near full width so the four screenshots fill a wide projector
            instead of being capped at a narrow reading column. */}
        <section className="w-full max-w-[1900px] flex flex-col items-center gap-4 mt-auto">
          <SectionLabel>{dict.teaching.projectHowTitle}</SectionLabel>
          <div className="w-full grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {steps.map((step, index) => (
              <div
                key={step.image}
                className="rounded-lg p-3 flex flex-col gap-3"
                style={{
                  background: "var(--d-card)",
                  border: "0.5px solid var(--d-border)",
                }}
              >
                {/* unoptimized: the Next image optimizer refuses SVGs by
                    default; can be dropped once these are real PNGs */}
                <Image
                  src={step.image}
                  alt=""
                  width={1280}
                  height={720}
                  unoptimized
                  className="w-full h-auto rounded-md"
                  style={{ border: "0.5px solid var(--d-border)" }}
                />
                <div className="flex items-start gap-3">
                  <div
                    className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-[16px] font-medium"
                    style={{
                      border: "1px solid var(--d-blue-bright)",
                      color: "var(--d-blue-bright)",
                    }}
                  >
                    {index + 1}
                  </div>
                  <p className="text-[19px] text-d-text-muted leading-snug">
                    {step.caption}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
