// PAGE REQUIRES REDESIGN TO NEW FLOW/STRUCTURE

import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { LoginForm } from "./login-form";
import Link from "next/link";
import { LanguageSwitcher } from "@/components/language-switcher";

function BubblesLayer() {
  const bubbles = Array.from({ length: 15 }).map((_, i) => {
    const left = `${Math.random() * 100}vw`;
    const size = `${Math.random() * 30 + 10}px`;
    const duration = `${Math.random() * 15 + 10}s`;
    const delay = `-${Math.random() * 20}s`;

    return (
      <div
        key={i}
        className="bubble"
        style={{
          left,
          width: size,
          height: size,
          animationDuration: duration,
          animationDelay: delay,
        }}
      />
    );
  });

  return <div className="bubbles-layer">{bubbles}</div>;
}

export default async function LoginPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;

  if (!hasLocale(lang)) notFound();

  const dict = await getDictionary(lang);

  return (
    <div className="flex flex-col flex-1 items-center justify-center relative min-h-screen bg-d-bg overflow-hidden">
      <BubblesLayer />

      <div className="absolute top-4 right-6 z-20">
        <LanguageSwitcher currentLang={lang} />
      </div>

      <div className="z-10 w-full max-w-sm px-4">
        {/* Back Link */}
        <div className="mb-6">
          <Link href={`/${lang}`} className="text-d-text-dim text-xs hover:text-d-text flex items-center gap-1">
            ← Back
          </Link>
        </div>

        {/* Glassmorphism Card */}
        <div className="sys p-6 backdrop-blur-md bg-d-surface/80 border-d-border shadow-2xl">
          <div className="flex flex-col items-center mb-6">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="mb-3">
              <path d="M12 3 L20 7.5 L20 16.5 L12 21 L4 16.5 L4 7.5 Z" stroke="var(--d-blue-bright)" strokeWidth="1.5" fill="none" />
              <circle cx="12" cy="12" r="2.5" fill="var(--d-blue-bright)" />
              <line x1="12" y1="9.5" x2="12" y2="6" stroke="var(--d-blue-bright)" strokeWidth="1.2" />
            </svg>
            <h1 className="text-xl font-medium text-d-text">
              {dict.auth.loginTitle}
            </h1>
            <p className="text-xs text-d-text-muted mt-1">{dict.auth.loginHint}</p>
          </div>

          <LoginForm lang={lang} dict={dict} />
        </div>
      </div>
    </div>
  );
}
