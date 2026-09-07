/**
 * The locales, and the shape of a locale.
 *
 * English is the default and keeps clean URLs (`/bill`); Urdu is prefixed
 * (`/ur/bill`). That asymmetry is deliberate: the English URLs are the ones
 * already linked to from outside, and breaking them to gain symmetry would cost
 * more than the symmetry is worth.
 */

export const LOCALES = ['en', 'ur'] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}

/** Which way the page runs. Urdu is right-to-left. */
export function dirOf(lang: Locale): 'ltr' | 'rtl' {
  return lang === 'ur' ? 'rtl' : 'ltr';
}
