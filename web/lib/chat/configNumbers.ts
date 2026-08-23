/**
 * The notified constants the guard will let a reply speak.
 *
 * Kept separate from the tool results because these are true whether or not a
 * tool ran this turn: a slab rate is a fact about the Schedule of Tariff, not
 * about this household. The router's canned answers lean on exactly this set,
 * which is why they can be checked by the same guard as everything else.
 *
 * Only `domestic` is walked, and `_`-prefixed keys are skipped. Those keys hold
 * transcription notes, confidence ratings and source URLs, and the numbers
 * buried in them - document dates, section numbers, the January figures that
 * SRO 279 superseded - are exactly the numbers a reply must not quote as if
 * they were current.
 */

import tariffJson from '@/data/2026-CY.json';
import costsJson from '@/data/solar-costs.json';
import appliancesJson from '@/data/appliance-wattages.json';

import { collectNumbers } from './guard';

function walkSkippingUnderscored(value: unknown, into: number[]): void {
  if (typeof value === 'number') {
    if (Number.isFinite(value)) into.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const v of value) walkSkippingUnderscored(v, into);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k.startsWith('_')) continue;
      walkSkippingUnderscored(v, into);
    }
  }
  // Strings are deliberately not mined here. Inside `domestic` the only free
  // text left after skipping `_` keys is descriptive, and its numbers are prose
  // asides rather than rates.
}

let cache: number[] | null = null;

export function configNumbers(): readonly number[] {
  if (cache) return cache;
  const out: number[] = [];

  walkSkippingUnderscored((tariffJson as Record<string, unknown>).domestic, out);

  // The instrument and its date, so a reply may cite what it is quoting.
  collectNumbers((tariffJson as { instrument?: string }).instrument ?? '', out);
  collectNumbers((tariffJson as { instrumentDate?: string }).instrumentDate ?? '', out);
  collectNumbers((tariffJson as { periodStart?: string }).periodStart ?? '', out);

  // Export credit: the single most consequential number in solar economics,
  // and the old net-metering rate it replaced, which is what a grandfathered
  // household forfeits.
  const credit = (costsJson as { exportCredit?: Record<string, unknown> }).exportCredit ?? {};
  collectNumbers(credit.ratePkrPerUnit, out);
  collectNumbers(credit.range, out);
  collectNumbers(credit.previousNetMeteringRate, out);

  /* Numbers that are part of an appliance's NAME.
     "Air conditioner, 1.5 ton inverter" carries a 1.5, and that 1.5 is not a
     claim about money or energy - it is half of what the thing is called. The
     guard had no way to know that, so every reply that read the appliance list
     back to a household with an AC in it was rejected on the size of the AC and
     replaced with a stonewall. That was the whole of the reported
     "it still doesn't have the appliance info" bug: the model had the list and
     was answering correctly, and the answer was being thrown away at the door.

     Safe to whitelist wholesale because these are catalogue labels, fixed text
     shipped with the app. The WATTAGES are not included here - those are
     claims, and they come through tool results when buildBreakdown runs, which
     is where a figure about consumption should come from. */
  for (const spec of (appliancesJson as { appliances?: { label?: string }[] }).appliances ?? []) {
    collectNumbers(spec.label ?? '', out);
  }

  // The cutover date for net billing. Quoted in the canned answers.
  out.push(9, 2, 2026);

  cache = out;
  return cache;
}
