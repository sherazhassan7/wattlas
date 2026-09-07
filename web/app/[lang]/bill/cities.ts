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
