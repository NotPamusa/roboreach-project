// Login / Sign-up page
// Hosts the combined <LoginForm> which toggles between login and signup modes.

import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { LoginForm } from "./login-form";
import Link from "next/link";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Logo } from "@/components/logo";

// ─── Bubbles background layer (SSR, random values computed server-side) ──────
// We generate a fixed seed set of bubble configs here so they are stable across
// hydration (no random mismatch between server and client).
const BUBBLE_CONFIGS: { left: string; size: string; dur: string; delay: string }[] = [
  { left: "7vw",  size: "12px", dur: "18s", delay: "-3s" },
  { left: "15vw", size: "22px", dur: "14s", delay: "-9s" },
  { left: "24vw", size: "9px",  dur: "22s", delay: "-1s" },
  { left: "33vw", size: "30px", dur: "11s", delay: "-16s" },
  { left: "42vw", size: "16px", dur: "19s", delay: "-5s" },
  { left: "50vw", size: "8px",  dur: "25s", delay: "-12s" },
  { left: "58vw", size: "20px", dur: "13s", delay: "-7s" },
  { left: "65vw", size: "14px", dur: "17s", delay: "-20s" },
  { left: "72vw", size: "28px", dur: "10s", delay: "-2s" },
  { left: "79vw", size: "11px", dur: "23s", delay: "-14s" },
  { left: "86vw", size: "18px", dur: "16s", delay: "-8s" },
  { left: "91vw", size: "26px", dur: "12s", delay: "-18s" },
  { left: "3vw",  size: "10px", dur: "20s", delay: "-6s" },
  { left: "47vw", size: "24px", dur: "15s", delay: "-11s" },
  { left: "95vw", size: "13px", dur: "21s", delay: "-4s" },
];

function BubblesLayer() {
  return (
    <div className="bubbles-layer" aria-hidden="true">
      {BUBBLE_CONFIGS.map((b, i) => (
        <div
          key={i}
          className="bubble"
          style={{
            left: b.left,
            width: b.size,
            height: b.size,
            animationDuration: b.dur,
            animationDelay: b.delay,
          }}
        />
      ))}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────
export default async function LoginPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;

  if (!hasLocale(lang)) notFound();

  const dict = await getDictionary(lang);

  return (
    <div
      className="flex flex-col flex-1 items-center justify-center relative min-h-screen overflow-hidden"
      style={{ background: "var(--d-bg)" }}
    >
      {/* Animated deep-sea bubbles */}
      <BubblesLayer />

      {/* Language switcher — top-right corner */}
      <div className="absolute top-4 right-6 z-20">
        <LanguageSwitcher currentLang={lang} />
      </div>

      {/* Card column */}
      <div className="z-10 w-full max-w-sm px-4">
        {/* Back link */}
        <div className="mb-5">
          <Link
            href={`/${lang}`}
            className="text-xs flex items-center gap-1 transition-colors"
            style={{ color: "var(--d-text-dim)" }}
          >
            ← Tornar
          </Link>
        </div>

        {/* Glassmorphism card */}
        <div
          className="sys p-6 shadow-2xl"
          style={{
            background: "rgba(13, 26, 46, 0.80)",
            backdropFilter: "blur(12px)",
            WebkitBackdropFilter: "blur(12px)",
            borderColor: "var(--d-border)",
          }}
        >
          {/* Header — icon + title + hint */}
          <div className="flex flex-col items-center mb-6">
            {/* Hex logo mark */}
            <div className="mb-3">
              <Logo />
            </div>

            {/* Title and subtitle driven by dict — LoginForm controls the mode,
                but the page title stays as-is; the form renders its own state. */}
            <h1
              className="text-xl font-medium"
              style={{ color: "var(--d-text)" }}
            >
              RoboReach
            </h1>
            <p
              className="text-xs mt-1"
              style={{ color: "var(--d-text-muted)" }}
            >
              {dict.landing.subtitle}
            </p>
          </div>

          {/* Combined login / sign-up form */}
          <LoginForm lang={lang} dict={dict} />
        </div>
      </div>
    </div>
  );
}
