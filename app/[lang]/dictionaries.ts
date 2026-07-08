import 'server-only'

const dictionaries = {
  ca: () => import('./dictionaries/ca.json').then((m) => m.default),
  en: () => import('./dictionaries/en.json').then((m) => m.default),
  es: () => import('./dictionaries/es.json').then((m) => m.default),
}

export type Locale = keyof typeof dictionaries

export const hasLocale = (locale: string): locale is Locale =>
  locale in dictionaries

export const getDictionary = async (locale: Locale) => dictionaries[locale]()

/**
 * Shape of a loaded dictionary. Derived from getDictionary so it stays in
 * sync with the JSON files automatically. The three locale files share an
 * identical key structure, so this resolves to one consistent shape.
 *
 * Client components receive the dictionary as a prop and can type it with
 * `import type { Dictionary }`. Type-only imports are erased at build time,
 * so the `server-only` guard above is never pulled into the client bundle.
 */
export type Dictionary = Awaited<ReturnType<typeof getDictionary>>
