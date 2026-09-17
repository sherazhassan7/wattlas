import resourceJson from '@/data/solar-resource.json';

/**
 * The city list, in its own module on purpose.
 *
 * `actions.ts` is a 'use server' file, and Next.js only permits async function
 * exports from those. A plain `export const` there is replaced by a server
 * reference on the client, so `CITIES.map` threw at render.
 */
export const CITIES: string[] = Object.keys(
  (resourceJson as { cities: Record<string, unknown> }).cities,
).sort();

/* The Urdu names live in lib/i18n/cities.ts rather than here, because the solar
   engine needs them too - its assumptions name the city, and they are written
   in both languages at the point they are generated. Re-exported so every
   existing caller on this page keeps its import. */
export { cityLabel } from '@/lib/i18n/cities';
