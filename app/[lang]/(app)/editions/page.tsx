/**
 * app/[lang]/(app)/editions/page.tsx
 *
 * Editions page. Will eventually let students browse public editions and
 * join one with the code provided by their teacher (join_edition RPC).
 * For now it is a placeholder so the home hub links somewhere real.
 *
 * Full accounts only: the proxy redirects guests to /my-rovs and
 * unauthenticated visitors to /login.
 */

import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { SectionLabel } from "@/components/section-label";

export default async function EditionsPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;

  if (!hasLocale(lang)) notFound();

  const dict = await getDictionary(lang);

  return (
    <div className="flex flex-col flex-1 w-full max-w-5xl mx-auto px-6 py-10 gap-6">
      <header>
        <SectionLabel>{dict.editions.title}</SectionLabel>
        <h1 className="text-lg font-medium text-d-text mt-1">
          {dict.editions.subtitle}
        </h1>
      </header>

      <div
        className="rounded-lg p-5"
        style={{
          background: "var(--d-card)",
          border: "0.5px solid var(--d-border)",
        }}
      >
        <p className="text-[12px] text-d-text-muted leading-relaxed">
          {dict.editions.comingSoon}
        </p>
      </div>
    </div>
  );
}
