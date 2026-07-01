import { notFound } from "next/navigation";
import Link from "next/link";
import { getDictionary, hasLocale } from "./dictionaries";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Logo } from "@/components/logo";
import { GuestButton } from "@/components/guest-button";

function BubblesLayer() {
  // Generate random bubbles for the background
  const bubbles = Array.from({ length: 20 }).map((_, i) => {
    const left = `${Math.random() * 100}vw`;
    const size = `${Math.random() * 40 + 10}px`;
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

export default async function Home({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;

  if (!hasLocale(lang)) notFound();

  const dict = await getDictionary(lang);

  return (
    <div className="flex flex-col flex-1 items-center justify-center relative overflow-hidden bg-d-bg">
      <BubblesLayer />

      <div className="absolute top-4 right-6 z-20">
        <LanguageSwitcher currentLang={lang} />
      </div>

      <main className="z-10 flex flex-col items-center justify-center p-8 text-center">
        <div className="mb-6 flex justify-center">
          <Logo width={80} height={80} className="" />
        </div>

        <h1 className="text-4xl md:text-5xl font-semibold tracking-tight text-d-text mb-4">
          {dict.landing.title}
        </h1>
        <p className="text-lg md:text-xl text-d-text-muted mb-10 max-w-lg">
          {dict.landing.subtitle}
        </p>

        <div className="flex flex-col gap-3 w-full max-w-xs mt-2">
          <Link
            href={`/${lang}/login`}
            className="inline-flex items-center justify-center gap-2 px-8 py-3 rounded-lg bg-d-blue border border-d-blue-bright text-[#e0f0ff] font-medium text-lg hover:bg-[#182a42] transition-colors hover:text-d-text"
          >
            {dict.common.login}
          </Link>
          <GuestButton lang={lang} label={dict.landing.guestCta} />
        </div>
      </main>
    </div>
  );
}
