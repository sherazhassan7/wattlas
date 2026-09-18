import type { ApplianceCount, ApplianceSpec } from './appliances';

/**
 * Appliances the household typed in themselves.
 *
 * WHY THIS IS A SPEC AND NOT A SPECIAL CASE.
 *
 * The catalogue covers fifteen families and misses plenty: a sewing machine, a
 * welding set, an aquarium pump, a second fridge in the shop downstairs. Those
 * are often the thing the household most wants counted, and the form had no way
 * to take them, so the breakdown quietly excluded whatever made the list wrong.
 *
 * The temptation is to carry them alongside the real ones and teach every
 * consumer about the second list. That is how a feature reaches the breakdown
 * but not the savings, or the savings but not the chat. So instead each custom
 * appliance is turned into an ordinary `ApplianceSpec` and an ordinary
 * `ApplianceCount` at the edge, and from there nothing downstream knows the
 * difference: totals, the breakdown, the ranked actions, the target plan and
 * the assistant's context all take them for free.
 *
 * `season` is 'all' because we have no season for a thing we have never heard
 * of, and guessing one would be the seasonal bug again in a new place. Nothing
 * is scaled by season any more in any case.
 */
export interface CustomAppliance {
  /** What they called it. Shown back to them verbatim. */
  readonly name: string;
  /** Rated draw. Either off the sticker or from the three-way size picker. */
  readonly watts: number;
  readonly count: number;
  readonly hoursPerDay: number;
  /**
   * When it mostly runs.
   *
   * Not used in the tariff arithmetic, which cannot see the clock: a flat
   * tariff charges the same at 8am and 8pm. It decides whether the thing is a
   * candidate for moving off peak, which is real money on a time-of-use meter
   * and real self-consumption for a house with panels.
   */
  readonly when: 'day' | 'evening' | 'night';
}

/** The three buttons, for a household with no sticker to read. */
export const POWER_PRESETS = [
  { key: 'small', watts: 100, label: 'Small', hint: 'about 100W' },
  { key: 'medium', watts: 500, label: 'Medium', hint: 'about 500W' },
  { key: 'large', watts: 1500, label: 'Large', hint: '1500W or more' },
] as const;

/** Ids are prefixed so nothing can collide with the catalogue. */
export const CUSTOM_PREFIX = 'custom_';

export const isCustomId = (id: string) => id.startsWith(CUSTOM_PREFIX);

const MAX_CUSTOM = 12;
const MAX_WATTS = 15_000;

/** Drop anything unusable rather than throwing: this is user-typed input. */
export function sanitiseCustom(raw: readonly CustomAppliance[]): CustomAppliance[] {
  const out: CustomAppliance[] = [];
  for (const c of raw) {
    const name = (c.name ?? '').trim().slice(0, 40);
    if (!name) continue;
    const watts = Number(c.watts);
    const count = Math.round(Number(c.count));
    const hours = Number(c.hoursPerDay);
    if (!Number.isFinite(watts) || watts <= 0 || watts > MAX_WATTS) continue;
    if (!Number.isFinite(count) || count < 1 || count > 50) continue;
    if (!Number.isFinite(hours) || hours < 0 || hours > 24) continue;
    out.push({
      name,
      watts: Math.round(watts),
      count,
      hoursPerDay: Math.round(hours * 10) / 10,
      when: c.when === 'day' || c.when === 'night' ? c.when : 'evening',
    });
    if (out.length >= MAX_CUSTOM) break;
  }
  return out;
}

/**
 * Turn the household's own appliances into catalogue-shaped rows.
 *
 * Returns both halves because they have to stay in step: a count referring to
 * an id with no spec is silently dropped by `buildBreakdown`, which is exactly
 * the failure this whole module exists to avoid.
 */
export function expandCustom(customs: readonly CustomAppliance[]): {
  specs: ApplianceSpec[];
  counts: ApplianceCount[];
} {
  const specs: ApplianceSpec[] = [];
  const counts: ApplianceCount[] = [];
  customs.forEach((c, i) => {
    const id = `${CUSTOM_PREFIX}${i}`;
    specs.push({
      id,
      label: c.name,
      // No translation exists for a name somebody typed, and inventing one
      // would put words in their mouth. Their own name reads correctly in
      // either language because it is theirs.
      labelUr: c.name,
      watts: c.watts,
      typicalHoursPerDay: c.hoursPerDay,
      season: 'all',
      usageModel: 'count',
    });
    counts.push({ id, count: c.count, hoursPerDay: c.hoursPerDay, watts: c.watts });
  });
  return { specs, counts };
}

/** Catalogue plus the household's own, ready for `buildBreakdown`. */
export function withCustom(
  inventory: readonly ApplianceCount[],
  specs: readonly ApplianceSpec[],
  customs: readonly CustomAppliance[] | undefined,
): { inventory: ApplianceCount[]; specs: ApplianceSpec[] } {
  const clean = sanitiseCustom(customs ?? []);
  if (clean.length === 0) return { inventory: [...inventory], specs: [...specs] };
  const extra = expandCustom(clean);
  return {
    // The household's own entries never displace a catalogue one; both lists
    // are keyed by id and the prefix guarantees they cannot collide.
    inventory: [...inventory.filter((i) => !isCustomId(i.id)), ...extra.counts],
    specs: [...specs.filter((s) => !isCustomId(s.id)), ...extra.specs],
  };
}
