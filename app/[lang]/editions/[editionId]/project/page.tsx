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
 * The tutorial images in /public/tutorial/ are placeholders. Replace
 * each join-step-N.svg with a real annotated screenshot (arrows added
 * by hand) and update the "steps" array below if the file names or
 * extensions change.
 *
 * Access mirrors the manage page: students are sent to the student
 * facing edition page, and get_join_code() re-checks the caller's role
 * inside the database anyway.
 */

import Image from "next/image";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getDictionary, hasLocale } from "../../../dictionaries";
import { createClient } from "@/lib/supabase/server";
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
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect(`/${lang}/login`);

  // Caller role, edition name and the plaintext code in parallel.
  const [profileRes, editionRes, codeRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("role")
      .eq("user_id", user.id)
      .single(),
    supabase
      .from("editions")
      .select("id, name")
      .eq("id", editionId)
      .maybeSingle(),
    supabase.rpc("get_join_code", { p_edition_id: editionId }),
  ]);

  const role = profileRes.data?.role;
  if (role !== "teacher" && role !== "admin") {
    redirect(`/${lang}/editions/${editionId}`);
  }

  const edition = editionRes.data;
  if (!edition) notFound();

  const code = (codeRes.data as string | null) ?? null;

  // The host students must type in their browser, shown in step 1.
  const host = (await headers()).get("host") ?? "";

  // One caption and one placeholder screenshot per tutorial step.
  const steps = [
    {
      caption: dict.teaching.projectStep1.replace("{host}", host),
      image: "/tutorial/join-step-1.svg",
    },
    {
      caption: dict.teaching.projectStep2,
      image: "/tutorial/join-step-2.svg",
    },
    {
      caption: dict.teaching.projectStep3.replace("{name}", edition.name),
      image: "/tutorial/join-step-3.svg",
    },
    {
      caption: dict.teaching.projectStep4,
      image: "/tutorial/join-step-4.svg",
    },
  ];

  return (
    <div className="flex flex-col flex-1 relative overflow-hidden">
      {/* Rising bubbles background, same as the app layout */}
      <BubblesLayer />

      <main className="relative z-10 flex-1 flex flex-col items-center gap-8 px-6 py-10 overflow-auto">
        {/* ── Brand and edition header ─────────────────────────────── */}
        <header className="flex flex-col items-center gap-1">
          <div className="flex items-center gap-2">
            <Logo width={26} height={26} />
            <span className="text-sm font-medium text-d-text">RoboReach</span>
          </div>
          <p className="text-[12px] text-d-text-muted">{edition.name}</p>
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
        <section className="w-full max-w-6xl flex flex-col items-center gap-3 mt-auto">
          <SectionLabel>{dict.teaching.projectHowTitle}</SectionLabel>
          <div className="w-full grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {steps.map((step, index) => (
              <div
                key={step.image}
                className="rounded-lg p-3 flex flex-col gap-2"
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
                <div className="flex items-start gap-2">
                  <div
                    className="w-5 h-5 shrink-0 rounded-full flex items-center justify-center text-[11px] font-medium"
                    style={{
                      border: "1px solid var(--d-blue-bright)",
                      color: "var(--d-blue-bright)",
                    }}
                  >
                    {index + 1}
                  </div>
                  <p className="text-[12px] text-d-text-muted leading-snug">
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
