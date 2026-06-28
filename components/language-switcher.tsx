"use client";

import { usePathname, useRouter } from "next/navigation";
import { locales, LOCALE_COOKIE, type Locale } from "@/lib/i18n";

const labels: Record<Locale, string> = {
  ca: "Català",
  en: "English",
  es: "Español",
};

export function LanguageSwitcher({ currentLang }: { currentLang: string }) {
  const pathname = usePathname();
  const router = useRouter();

  function switchLocale(newLocale: Locale) {
    if (newLocale === currentLang) return;

    // Set cookie so proxy remembers the preference
    document.cookie = `${LOCALE_COOKIE}=${newLocale};path=/;max-age=${60 * 60 * 24 * 365};samesite=lax`;

    // Replace the current locale segment in the path
    // pathname is e.g. "/ca/lobby" → replace first segment
    const segments = pathname.split("/");
    segments[1] = newLocale;
    const newPath = segments.join("/") || "/";

    router.push(newPath);
  }

  return (
    <select
      value={currentLang}
      onChange={(e) => switchLocale(e.target.value as Locale)}
      aria-label="Language"
      className="bg-transparent border border-white/20 rounded px-2 py-1 text-sm text-current cursor-pointer focus:outline-none focus:ring-1 focus:ring-white/40"
    >
      {locales.map((locale) => (
        <option key={locale} value={locale} className="bg-gray-900 text-white">
          {labels[locale]}
        </option>
      ))}
    </select>
  );
}
