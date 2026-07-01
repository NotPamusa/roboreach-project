/**
 * app/[lang]/pilot/[rovId]/page.tsx
 *
 * Immersive fullscreen pilot view placeholder.
 * Does not show main navbar/footer.
 */

import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

function BubblesLayer() {
  const bubbles: [number, number, number, number][] = [
    [10, 20, 15, -1],
    [30, 15, 12, -4],
    [50, 25, 18, -3],
    [70, 12, 10, -5],
    [90, 30, 22, -2],
  ];

  return (
    <div className="bubbles-layer opacity-40" aria-hidden="true">
      {bubbles.map(([left, size, duration, delay], i) => (
        <div
          key={i}
          className="bubble"
          style={{
            left: `${left}%`,
            width:  `${size}px`,
            height: `${size}px`,
            animationDuration: `${duration}s`,
            animationDelay:    `${delay}s`,
          }}
        />
      ))}
    </div>
  );
}

export default async function PilotPage({
  params,
}: {
  params: Promise<{ lang: string; rovId: string }>;
}) {
  const { lang, rovId } = await params;

  if (!hasLocale(lang)) notFound();

  const dict = await getDictionary(lang);
  const supabase = await createClient();

  const { data: rov } = await supabase
    .from("rovs")
    .select("name")
    .eq("id", rovId)
    .single();

  if (!rov) notFound();

  return (
    <div className="flex flex-col min-h-screen bg-d-bg text-d-text relative overflow-hidden justify-center items-center">
      <BubblesLayer />

      <div className="z-10 text-center flex flex-col items-center gap-6 px-6 max-w-md">
        <div className="sys p-8 backdrop-blur-md bg-d-surface/60 border-d-border shadow-2xl flex flex-col items-center gap-4">
          <div className="w-12 h-12 rounded-full border border-d-blue-bright flex items-center justify-center bg-d-blue/15 text-d-blue-bright font-mono animate-pulse">
            ROV
          </div>
          
          <div>
            <h1 className="text-lg font-medium text-d-text uppercase tracking-wider">
              {rov.name}
            </h1>
            <p className="text-[10px] text-d-text-dim tracking-[0.15em] uppercase mt-1">
              {dict.pilot.title}
            </p>
          </div>

          <div className="border border-d-border-bright rounded p-3 bg-d-bg/80 text-xs font-mono text-d-text-muted mt-2">
            {dict.pilot.placeholder}
          </div>

          <Link
            href={`/${lang}/my-rovs`}
            className="mt-4 inline-flex items-center gap-2 text-xs text-d-blue-bright hover:text-d-text transition-colors"
          >
            <ArrowLeft className="w-3 h-3" />
            {dict.pilot.back}
          </Link>
        </div>
      </div>
    </div>
  );
}
