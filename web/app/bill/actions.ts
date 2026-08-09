'use server';

import tariffJson from '@/data/2026-CY.json';
import resourceJson from '@/data/solar-resource.json';
import shapesJson from '@/data/household-load-shape.json';
import costsJson from '@/data/solar-costs.json';
import appliancesJson from '@/data/appliance-wattages.json';

import { loadTariff } from '@/lib/bill/loadTariff';
import { effectiveRate, slabHeadroom, touSplit } from '@/lib/bill/rateEngine';
import { buildBreakdown, rankedActions } from '@/lib/bill/appliances';
import type { ApplianceCount, ApplianceSpec, Upgrade } from '@/lib/bill/appliances';
import type { ConsumerStatus, MeterType } from '@/lib/bill/types';
import { toCityResource, toLoadShapes, toSolarCosts } from '@/lib/solar/loadSolarData';
import { adviseSolarBothPaths, sweepWithStorage } from '@/lib/solar/solarAdvisor';
import type { ConnectionPhase, DaytimeOccupancy, SolarPath } from '@/lib/solar/types';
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
const upgrades = appliancesJson._upgrades as unknown as Upgrade[];


export interface AdviceRequest {
  city: string;
  monthlyUnits: number;
  billAmountPkr: number | null;
  sanctionedLoadKw: number;
  status: ConsumerStatus;
  occupancy: DaytimeOccupancy;
  connectionPhase: ConnectionPhase;
  /** Derived from the meter, which the bill states. Not asked separately. */
  meterType: MeterType;
  offPeakUnits: number | null;
  peakUnits: number | null;
  mdiKw: number | null;
  hasTouMeter: boolean;
  daysElapsed: number | null;
  daysInCycle: number;
  /** 1-12, printed on the bill as BILL MONTH. Decides which appliances count. */
  billMonth: number;
  inventory: ApplianceCount[];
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

  const load = num('sanctionedLoadKw');
  if (load === null || load <= 0) {
    throw new Error('Enter your sanctioned load in kW. It is printed as SAN LOAD on your bill.');
  }

  const city = String(form.get('city') ?? '');
  if (!CITIES.includes(city)) throw new Error('Choose the city closest to you.');

  // The nameplate override is bounded rather than trusted. A household reading
  // a sticker can transpose a digit, and a 26,000 W air conditioner would
  // dominate the breakdown and every recommendation built on it. Outside the
  // range we fall back to the derived figure, which is wrong by less.
  const inventory: ApplianceCount[] = specs
    .map((s) => {
      const count = num(`appliance_${s.id}`) ?? 0;
      const watts = num(`appliance_watts_${s.id}`);
      const usable = watts !== null && watts >= 100 && watts <= 6000 ? watts : null;
      return { id: s.id, count, ...(usable !== null ? { watts: usable } : {}) };
    })
    .filter((a) => a.count > 0);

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

  const billMonth = num('billMonth');
  if (billMonth === null || !Number.isInteger(billMonth) || billMonth < 1 || billMonth > 12) {
    throw new Error('Choose the month this bill covers. It is printed as BILL MONTH.');
  }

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

  return {
    city,
    monthlyUnits:
      meterType === 'tou' ? Math.round((offPeakUnits ?? 0) + (peakUnits ?? 0)) : Math.round(units),
    billAmountPkr: num('billAmountPkr'),
    sanctionedLoadKw: load,
    status: (form.get('status') as ConsumerStatus) ?? 'unprotected',
    occupancy: (form.get('occupancy') as DaytimeOccupancy) ?? 'someone_home',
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
    ...(existingSystem ? { existingSystem } : {}),
  };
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
        ? buildBreakdown(req.inventory, specs, req.monthlyUnits, { billMonth: req.billMonth })
        : null;

    const actions = breakdown ? rankedActions(breakdown, upgrades, specs, ctx).slice(0, 3) : [];

    const householdInput = {
      city: req.city,
      monthlyUnits: req.monthlyUnits,
      status: req.status,
      sanctionedLoadKw: req.sanctionedLoadKw,
      occupancy: req.occupancy,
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
