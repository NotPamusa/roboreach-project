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

// ── Bubbles background ───────────────────────────────────────────────────────

/**
 * Renders the rising air-bubble layer that floats behind every page.
 * Positions and timings are fixed so the server renders deterministic HTML
 * (avoids hydration mismatches from Math.random() on client).
 */
function BubblesLayer() {
  // Pre-computed bubble configs: [left%, size-px, duration-s, delay-s]
  const bubbles: [number, number, number, number][] = [
    [4,  18, 14, -2],
    [10, 28, 19, -7],
    [17, 11, 12, -4],
    [23, 35, 22, -11],
    [29, 14, 16, -1],
    [35, 42, 25, -9],
    [41, 20, 13, -15],
    [48, 12, 18, -3],
    [54, 30, 21, -8],
    [60, 16, 14, -13],
    [66, 44, 26, -5],
    [72, 10, 11, -17],
    [78, 24, 20, -2],
    [84, 38, 23, -10],
    [90, 15, 15, -6],
    [95, 22, 17, -14],
    [7,  48, 28, -19],
    [45, 8,  10, -12],
    [58, 32, 24, -16],
    [82, 19, 13, -4],
  ];

  return (
    <div className="bubbles-layer" aria-hidden="true">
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
