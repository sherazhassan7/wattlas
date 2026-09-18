'use server';

import tariffJson from '@/data/2026-CY.json';
import resourceJson from '@/data/solar-resource.json';
import shapesJson from '@/data/household-load-shape.json';
import costsJson from '@/data/solar-costs.json';
import appliancesJson from '@/data/appliance-wattages.json';

import { loadTariff } from '@/lib/bill/loadTariff';
import { effectiveRate, slabHeadroom, touSplit } from '@/lib/bill/rateEngine';
import { buildBreakdown, rankedActions } from '@/lib/bill/appliances';
import { withCustom, sanitiseCustom } from '@/lib/bill/customAppliances';
import type { CustomAppliance } from '@/lib/bill/customAppliances';
import type { ApplianceCount, ApplianceSpec, Upgrade } from '@/lib/bill/appliances';
import type { ConsumerStatus, MeterType } from '@/lib/bill/types';
import { toCityResource, toLoadShapes, toSolarCosts } from '@/lib/solar/loadSolarData';
import { adviseSolarBothPaths, sweepWithStorage } from '@/lib/solar/solarAdvisor';
import { trueConsumptionFromMeter } from '@/lib/solar/existingOffset';
import type { ConnectionPhase, DaytimeOccupancy, SolarPath } from '@/lib/solar/types';
import { ASSUMED } from '@/lib/chat/context';
import { CITIES } from './cities';

/**
 * SETTLED 5 August 2026 from an itemised LESCO bill, MAY 2026, A-1a(01),
 * 271 units, 3 kW. The bill prints "GOP Tariff x Units  33.100 x 271" and
 * "FIX CHARGES 1,050", which is 350 x 3 kW.
 *
 * `protectedSlabModel` remains UNVERIFIED. No bill in the sample was in
 * protected status, and bill-history totals cannot settle it because they
 * include arrears. Telescopic is the reading of "benefit of one previous slab"
 * in the Schedule of Tariff and is the conservative choice: if the protected
 * table turns out to reprice as well, real savings are larger than shown.
 */
const tariff = loadTariff(tariffJson, {
  protectedSlabModel: 'telescopic',
  unprotectedSlabModel: 'repricing',
  lifelineSlabModel: 'repricing',
  fixedChargeBasis: 'perKw',
});

const shapes = toLoadShapes(shapesJson);
const solarCosts = toSolarCosts(costsJson);
const specs = appliancesJson.appliances as unknown as ApplianceSpec[];

/** Used when the household skips SAN LOAD. See the note at its only call site. */
const ASSUMED_LOAD_KW = 3;
const upgrades = appliancesJson._upgrades as unknown as Upgrade[];


export interface AdviceRequest {
  city: string;
  monthlyUnits: number;
  billAmountPkr: number | null;
  sanctionedLoadKw: number;
  status: ConsumerStatus;
  occupancy: DaytimeOccupancy;
  /** 0-1, how much of the daytime somebody is there. See blendProfile. */
  daytimePresence: number | null;
  connectionPhase: ConnectionPhase;
  /** Derived from the meter, which the bill states. Not asked separately. */
  meterType: MeterType;
  offPeakUnits: number | null;
  peakUnits: number | null;
  mdiKw: number | null;
  hasTouMeter: boolean;
  daysElapsed: number | null;
  daysInCycle: number;
  /**
   * Fields we filled in because the household skipped them.
   *
   * Generalised from a single `loadAssumed` boolean. Every field on this form
   * is skippable now except the units, so one flag could not carry it - and
   * the results page and the assistant both need to know which figures are
   * theirs and which are ours.
   */
  assumed: string[];
  /**
   * The units on this request were READ OFF the uploaded document, unedited.
   *
   * The results page chips the unit count `measured`, and that word has to mean
   * the one thing: a figure taken off their bill by the reader. Typed into the
   * manual form it is the household's own statement, and corrected on the
   * confirm screen it is their correction - true in both cases, measured in
   * neither. Set only when the reader found a figure AND the submitted value is
   * still that figure.
   */
  unitsFromDocument: boolean;
  /** 1-12, printed on the bill as BILL MONTH. Decides which appliances count. */
  billMonth: number;
  inventory: ApplianceCount[];
  /**
   * Appliances the household typed in themselves.
   *
   * Kept separate from `inventory` only as far as the edge. `withCustom`
   * folds them into an ordinary inventory and an ordinary spec list before
   * anything computes with them, so every figure on the results page counts
   * them without knowing they are different.
   */
  customAppliances: CustomAppliance[];
  existingSystem?: {
    kwp: number;
    path: SolarPath;
    agreementDate?: string;
    monthlyExportKwh?: number;
  };
}

export type AdviceResult =
  | { ok: false; error: string }
  | {
      ok: true;
      request: AdviceRequest;
      effective: ReturnType<typeof effectiveRate> | null;
      /** Null for a time-of-use household: they have no slabs to have room in. */
      headroom: ReturnType<typeof slabHeadroom> | null;
      /** Set only for a time-of-use household. Replaces the slab ladder. */
      tou: ReturnType<typeof touSplit> | null;
      breakdown: ReturnType<typeof buildBreakdown> | null;
      actions: ReturnType<typeof rankedActions>;
      solar: ReturnType<typeof adviseSolarBothPaths>;
      /** Joint (array, battery) sweep on whichever path the verdict points at. */
      storage: ReturnType<typeof sweepWithStorage> | null;
      /**
       * True when they skipped SAN LOAD and the fixed charge rests on our 3 kW
       * assumption rather than on their connection.
       *
       * The form says so at the point of input, which is where it matters most.
       * This carries it to the answer as well, because a figure built on an
       * assumption that is only disclosed on a screen you have already left is
       * not really disclosed - and every other number on this page states what
       * it rests on.
       */
      assumed: readonly string[];
    };

function parseRequest(form: FormData): AdviceRequest {
  const num = (k: string) => {
    const raw = form.get(k);
    if (raw === null || raw === '') return null;
    const n = Number(String(raw).replace(/[, ]/g, ''));
    return Number.isFinite(n) ? n : null;
  };

  const units = num('monthlyUnits');
  if (units === null || units <= 0) {
    throw new Error('Enter the units from your bill. It is the number in the UNITS box.');
  }
  if (units > 20000) {
    throw new Error('That is far more than a household uses. Check the UNITS box on your bill.');
  }

  /* Assumed rather than demanded.
     This used to be the second question on the form and a hard stop: no
     sanctioned load, no answer. It is printed on the bill as SAN LOAD, in kW,
     and plenty of people do not have the bill in front of them or cannot find
     it - so the form was refusing to tell someone where their units went over a
     figure that only sets the fixed charge, a minor line. 3 kW is the common
     single-phase domestic sanction and the value on the reference LESCO bill
     this engine was settled against. A household thinking about solar still
     needs the real figure, because it caps the system size, and the form says
     so on that step. */
  const assumed: string[] = [];
  const loadEntered = num('sanctionedLoadKw');
  const load = loadEntered !== null && loadEntered > 0 ? loadEntered : ASSUMED_LOAD_KW;
  if (loadEntered === null || loadEntered <= 0) assumed.push('sanctionedLoadKw');
  if (load > 500) {
    throw new Error('That is not a domestic sanctioned load. Check the SAN LOAD box on your bill.');
  }

  /* Skippable, like everything except the units.
     The city only moves the solar estimate - it selects an irradiance profile -
     so refusing to answer anything at all without one was a hard stop over a
     soft input. ASSUMED.city is the largest DISCO area in the dataset, and the
     assumption is disclosed on the results. */
  const cityEntered = String(form.get('city') ?? '');
  const city = CITIES.includes(cityEntered) ? cityEntered : ASSUMED.city;
  if (!CITIES.includes(cityEntered)) assumed.push('city');

  // The nameplate override is bounded rather than trusted. A household reading
  // a sticker can transpose a digit, and a 26,000 W air conditioner would
  // dominate the breakdown and every recommendation built on it. Outside the
  // range we fall back to the derived figure, which is wrong by less.
  /* The appliance list, read back row by row.
     Fields are indexed by ROW (`appliance_0_id`, `appliance_0_count`, ...) and
     not named after the appliance. Two rows can legitimately resolve to the
     same engine id - a 1.5 ton inverter in two rooms on different hours - and
     under the old `appliance_<id>` naming the second silently overwrote the
     first, because FormData.get returns one value per name. `buildBreakdown`
     has always accepted repeated ids; only the trip through the form lost
     them. */
  const known = new Set(specs.map((s) => s.id));
  const inventory: ApplianceCount[] = [];
  for (let i = 0; ; i++) {
    const id = String(form.get(`appliance_${i}_id`) ?? '').trim();
    if (!id) {
      // Two consecutive gaps end the list. One gap alone does not, because a
      // row with no heating twin leaves its odd index empty.
      if (!form.get(`appliance_${i + 1}_id`)) break;
      continue;
    }
    if (!known.has(id)) continue;
    const count = num(`appliance_${i}_count`) ?? 0;
    if (count <= 0 || count > 50) continue;

    // The nameplate override is bounded rather than trusted. A household
    // reading a sticker can transpose a digit, and a 26,000 W air conditioner
    // would dominate the breakdown and every recommendation built on it.
    // Outside the range we fall back to the derived figure, which is wrong by
    // less.
    const watts = num(`appliance_${i}_watts`);
    const usableWatts = watts !== null && watts >= 100 && watts <= 6000 ? watts : null;

    /* Hours the household set themselves. The typical figure in the data file
       is a national average, and hours are the single biggest difference
       between two homes with the same appliance list: a fan run four hours and
       one run sixteen are not the same appliance. Bounded, because a mistyped
       240 would swamp the breakdown. */
    const hours = num(`appliance_${i}_hours`);
    const usableHours = hours !== null && hours >= 0 && hours <= 24 ? hours : null;

    inventory.push({
      id,
      count,
      ...(usableWatts !== null ? { watts: usableWatts } : {}),
      ...(usableHours !== null ? { hoursPerDay: usableHours } : {}),
    });
    if (inventory.length >= 60) break; // a domestic list is nowhere near this
  }

  // A time-of-use connection is priced from two meter registers. The bill
  // states it in the TARIFF code; the form asks for the two figures.
  const meterType: MeterType = form.get('meterType') === 'tou' ? 'tou' : 'standard';
  const offPeakUnits = meterType === 'tou' ? num('offPeakUnits') : null;
  const peakUnits = meterType === 'tou' ? num('peakUnits') : null;
  if (meterType === 'tou' && (offPeakUnits === null || peakUnits === null)) {
    throw new Error(
      'A time-of-use bill has two meter rows. Enter both: the off-peak units first, then the peak units.',
    );
  }

  /* Skippable. It decides which appliances count toward THIS bill - a geyser is
     nothing in June and an air conditioner nothing in January - so getting it
     wrong costs accuracy, not correctness. Today's month is the likeliest
     answer for someone looking at a bill they just received. */
  const monthEntered = num('billMonth');
  const billMonthValid =
    monthEntered !== null && Number.isInteger(monthEntered) && monthEntered >= 1 && monthEntered <= 12;
  const billMonth = billMonthValid ? monthEntered : new Date().getMonth() + 1;
  if (!billMonthValid) assumed.push('billMonth');

  // Only ask about an existing array once they have said they have one, and
  // treat a missing size as not having answered rather than as zero.
  const existingKwp = form.get('hasExistingSystem') === 'yes' ? num('existingKwp') : null;
  const existingSystem =
    existingKwp !== null && existingKwp > 0
      ? {
          kwp: existingKwp,
          path: (form.get('existingPath') as SolarPath) ?? 'grid_tied',
          ...(form.get('existingAgreementDate')
            ? { agreementDate: String(form.get('existingAgreementDate')) }
            : {}),
          ...(num('existingMonthlyExportKwh') !== null
            ? { monthlyExportKwh: num('existingMonthlyExportKwh') as number }
            : {}),
        }
      : undefined;

  const monthlyUnits =
    meterType === 'tou' ? Math.round((offPeakUnits ?? 0) + (peakUnits ?? 0)) : Math.round(units);

  return {
    city,
    monthlyUnits,
    billAmountPkr: num('billAmountPkr'),
    sanctionedLoadKw: load,
    status: (form.get('status') as ConsumerStatus) ?? 'unprotected',
    occupancy: (form.get('occupancy') as DaytimeOccupancy) ?? 'someone_home',
    daytimePresence: (() => {
      const v = num('daytimePresence');
      return v !== null && v >= 0 && v <= 1 ? v : null;
    })(),
    connectionPhase: (form.get('connectionPhase') as ConnectionPhase) ?? 'unknown',
    meterType,
    offPeakUnits,
    peakUnits,
    mdiKw: num('mdiKw'),
    // Derived, never asked twice. Two fields that can disagree is how a
    // household ends up being told about peak hours it does not have.
    hasTouMeter: meterType === 'tou',
    daysElapsed: num('daysElapsed'),
    daysInCycle: num('daysInCycle') ?? 30,
    billMonth,
    inventory,
    customAppliances: readCustom(form),
    assumed,
    /* `documentUnits` is a hidden field the confirm screen carries: what the
       reader actually read. Comparing rather than trusting a boolean means
       editing the box downgrades the claim automatically, which is the case a
       flag set at upload time would get wrong. */
    unitsFromDocument: (() => {
      const read = num('documentUnits');
      return read !== null && read === monthlyUnits;
    })(),
    ...(existingSystem ? { existingSystem } : {}),
  };
}

/**
 * The breakdown, measured against what the household USED rather than what the
 * meter recorded.
 *
 * Two passes, and they are not avoidable in one. Self-consumption is the
 * overlap of load and generation, so it needs the household's total
 * consumption - and the only estimate of that is the appliance list itself.
 * So: build the list, ask the roof what it would have covered, then rebuild
 * with that offset so every ratio in the result is against the right
 * denominator. The second pass is arithmetic over a dozen rows.
 *
 * Without solar the second pass is the first pass and the offset is zero.
 */
/**
 * The household's own appliances, off the form.
 *
 * Indexed field names for the same reason the appliance rows use them: a
 * FormData returns one value per name, so a repeated field would collapse to
 * whichever row happened to be last.
 */
function readCustom(form: FormData): CustomAppliance[] {
  const raw: CustomAppliance[] = [];
  for (let i = 0; i < 12; i++) {
    const name = form.get(`custom_${i}_name`);
    if (typeof name !== 'string' || !name.trim()) continue;
    raw.push({
      name,
      watts: Number(form.get(`custom_${i}_watts`)),
      count: Number(form.get(`custom_${i}_count`)),
      hoursPerDay: Number(form.get(`custom_${i}_hours`)),
      when: String(form.get(`custom_${i}_when`) ?? 'evening') as CustomAppliance['when'],
    });
  }
  return sanitiseCustom(raw);
}

function solarAwareBreakdown(req: AdviceRequest): ReturnType<typeof buildBreakdown> {
  const kwp = req.existingSystem?.kwp ?? 0;
  /* Folded in HERE, once, rather than at each call below. Everything from this
     point treats the household's own appliances as catalogue rows. */
  const all = withCustom(req.inventory, specs, req.customAppliances);
  if (kwp <= 0) return buildBreakdown(all.inventory, all.specs, req.monthlyUnits, {
    billMonth: req.billMonth,
  });

  /* Solved from the METER, not from the appliance list. See
     trueConsumptionFromMeter: deriving the offset from the inventory made the
     size of someone's solar array depend on how much of the form they filled
     in, which is not a property of their roof. */
  const solved = trueConsumptionFromMeter({
    meteredUnits: req.monthlyUnits,
    kwp,
    occupancy: req.occupancy,
    billMonth: req.billMonth,
    resource: toCityResource(resourceJson, req.city),
    shapes,
  });

  return buildBreakdown(all.inventory, all.specs, req.monthlyUnits, {
    billMonth: req.billMonth,
    solarSelfConsumedKwh: solved.selfConsumedKwh,
  });
}

export async function getAdvice(_prev: unknown, form: FormData): Promise<AdviceResult> {
  let req: AdviceRequest;
  try {
    req = parseRequest(form);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Check the values you entered.' };
  }

  try {
    const touFields =
      req.meterType === 'tou'
        ? {
            meterType: 'tou' as const,
            offPeakUnits: Math.round(req.offPeakUnits ?? 0),
            peakUnits: Math.round(req.peakUnits ?? 0),
            ...(req.mdiKw !== null ? { mdiKw: req.mdiKw } : {}),
          }
        : {};

    const ctx = {
      monthlyUnits: req.monthlyUnits,
      status: req.status,
      sanctionedLoadKw: req.sanctionedLoadKw,
      tariff,
      ...touFields,
    };

    // A time-of-use household has no bands, so there is no headroom to have and
    // no boundary to warn about. The slab ladder is replaced by the peak split
    // rather than filled with a meaningless number.
    const headroom =
      req.meterType === 'tou'
        ? null
        : slabHeadroom({
            units: req.monthlyUnits,
            status: req.status,
            sanctionedLoadKw: req.sanctionedLoadKw,
            tariff,
            ...(req.daysElapsed !== null
              ? { daysElapsed: req.daysElapsed, daysInCycle: req.daysInCycle }
              : {}),
          });

    const tou =
      req.meterType === 'tou'
        ? touSplit({ units: req.monthlyUnits, status: req.status, sanctionedLoadKw: req.sanctionedLoadKw, tariff, ...touFields })
        : null;

    const breakdown =
      req.inventory.length > 0
        ? solarAwareBreakdown(req)
        : null;

    /* The household's own appliances reach the suggestions too. They have no
       upgrade path in the catalogue, so they can never be the thing to swap;
       they can be the thing to run less, which is the whole point of listing
       them. */
    const actions = breakdown
      ? rankedActions(
          breakdown,
          upgrades,
          withCustom(req.inventory, specs, req.customAppliances).specs,
          ctx,
        ).slice(0, 3)
      : [];

    const householdInput = {
      city: req.city,
      monthlyUnits: req.monthlyUnits,
      status: req.status,
      sanctionedLoadKw: req.sanctionedLoadKw,
      occupancy: req.occupancy,
      ...(req.daytimePresence !== null ? { daytimePresence: req.daytimePresence } : {}),
      connectionPhase: req.connectionPhase,
      ...touFields,
      ...(req.existingSystem ? { existingSystem: req.existingSystem } : {}),
    };
    const advisorInputs = {
      tariff,
      resource: toCityResource(resourceJson, req.city),
      shapes,
      costs: solarCosts,
      // Settled from a real bill, so no longer running in conservative mode.
      slabModelPolicy: 'repricing' as const,
    };

    const solar = adviseSolarBothPaths(householdInput, advisorInputs);

    // Storage is only worth sweeping on the path the verdict actually points
    // at. Pricing a battery for a system we have just told them not to buy
    // would be noise.
    const path = solar.comparison.recommendedPath;
    const storage = path ? sweepWithStorage(householdInput, { ...advisorInputs, path }) : null;

    return {
      ok: true,
      assumed: req.assumed,
      request: req,
      effective:
        req.billAmountPkr && req.billAmountPkr > 0
          ? effectiveRate(req.monthlyUnits, req.billAmountPkr)
          : null,
      headroom,
      tou,
      breakdown,
      actions,
      solar,
      storage,
    };
  } catch (e) {
    // Engine refusals (TariffRuleUnresolvedError, SolarInputError) reach the
    // user as plain sentences. They are cases where the notified rules do not
    // settle the answer, and saying so is the correct output.
    return {
      ok: false,
      error:
        e instanceof Error
          ? e.message
          : 'Something in these numbers does not fit the published tariff rules.',
    };
  }
}
