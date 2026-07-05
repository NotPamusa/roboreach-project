/**
 * app/[lang]/(app)/layout.tsx
 *
 * Layout for all "logged-in" pages: home, admin, and any future pages.
 *
 * Pages NOT covered by this layout (they live outside this route group):
 *   - Landing page       → app/[lang]/page.tsx
 *   - Auth pages         → app/[lang]/(auth)/...
 *   - Pilot page         → app/[lang]/pilot/[rovId]/page.tsx
 *
 * This layout adds:
 *   1. <Navbar> — fixed 44px top bar
 *   2. <BubblesLayer> — the low-opacity rising bubbles background
 *   3. A flex column wrapper so the page content fills the remaining height
 */

import { notFound } from "next/navigation";
import { hasLocale, getDictionary } from "../dictionaries";
import Navbar from "@/components/navbar";
import { BubblesLayer } from "@/components/bubbles-layer";

// ── Layout ───────────────────────────────────────────────────────────────────

export default async function AppLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;

  // Validate locale
  if (!hasLocale(lang)) notFound();

  // Load translations server-side for the navbar
  const dict = await getDictionary(lang);

  return (
    /*
     * Outer wrapper fills the full viewport height (set to flex-col by
     * the root layout body). Position relative so the bubbles layer
     * (position: fixed inside .bubbles-layer) anchors correctly.
     */
    <div className="flex flex-col flex-1 relative overflow-hidden">
      {/* Rising bubbles — positioned fixed, z-0 */}
      <BubblesLayer />

      {/* Top navigation bar — z-10, sits above bubbles */}
      <Navbar lang={lang} dict={dict} />

      {/*
       * Page content area.
       * z-10 to sit above bubbles; flex-1 fills remaining height.
       */}
      <main className="relative z-10 flex-1 flex flex-col overflow-auto">
        {children}
      </main>
    </div>
  );
}
