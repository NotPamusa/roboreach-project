export const locales = ['ca', 'en', 'es'] as const
export type Locale = (typeof locales)[number]
export const defaultLocale: Locale = 'ca'

/** Cookie name used by the proxy and language switcher to persist the user's preference. */
export const LOCALE_COOKIE = 'NEXT_LOCALE'
