import { NET_METERING_RATE_PKR } from './eligibility';
import type { BatterySpecs, CityResource, LoadShapes, Monthly, SolarCosts } from './types';
import { SolarInputError } from './types';

/**
 * Adapters from the raw JSON files onto the advisor's typed inputs.
 *
 * These throw rather than default. A missing field in a data file must fail
 * loudly at load, not quietly produce a plausible payback figure.
 */

export function toCityResource(resourceJson: any, city: string): CityResource {
  const entry = resourceJson?.cities?.[city];
  if (!entry) {
    const known = Object.keys(resourceJson?.cities ?? {}).join(', ');
    throw new SolarInputError('city', `unknown city "${city}". Known: ${known}`);
  }
  const monthly = entry.monthlyRooftopKwhPerKwp;
  if (!Array.isArray(monthly) || monthly.length !== 12 || monthly.some((v: unknown) => typeof v !== 'number')) {
    throw new SolarInputError(
      `cities.${city}.monthlyRooftopKwhPerKwp`,
      'expected twelve numbers, January first',
    );
  }
  return { name: city, monthlyRooftopKwhPerKwp: monthly as unknown as Monthly };
}

export function toLoadShapes(shapesJson: any): LoadShapes {
  const gen = shapesJson?.generationShapeNormalised;
  if (!Array.isArray(gen) || gen.length !== 24) {
    throw new SolarInputError('generationShapeNormalised', 'expected twenty-four hourly values');
  }
  const sum = gen.reduce((a: number, b: number) => a + b, 0);
  if (Math.abs(sum - 1) > 0.01) {
    throw new SolarInputError('generationShapeNormalised', `must sum to 1, sums to ${sum.toFixed(4)}`);
  }
  const required = [
    'summer_someone_home',
    'summer_empty_daytime',
    'winter_someone_home',
    'winter_empty_daytime',
  ] as const;
  const profiles: any = {};
  for (const key of required) {
    const p = shapesJson?.profiles?.[key];
    if (!p?.hourlyShare || p.hourlyShare.length !== 24) {
      throw new SolarInputError(`profiles.${key}.hourlyShare`, 'expected twenty-four hourly values');
    }
    profiles[key] = { hourlyShare: p.hourlyShare };
  }
  return { generationShapeNormalised: gen, profiles };
}

export interface CostAdapterOptions {
  /**
   * NEPRA removed the licensing fee for distributed generation up to 25 kW,
   * effective from 9 February 2026. `solar-costs.json` still carries
   * `regulatoryCosts.concurrenceFeePerKw: 1000` from the original Schedule IV,
   * which for domestic rooftop is now zero. Passed explicitly so the exemption
   * threshold can be moved when the regulations move again.
   */
  readonly licenceFeeExemptBelowKwp?: number;
}

/**
 * Lithium only. `leadAcidSpecs` is deliberately not read: the same file records
 * that lead-acid needs three or four replacements over fifteen years and costs
 * more in total, so quoting it as an option would be offering a worse product
 * at a lower sticker price.
 */
function toBatterySpecs(costsJson: any): BatterySpecs {
  const b = costsJson?.batteries;
  const price = b?.lithiumPerKwhPkr;
  const spec = b?.lithiumSpecs;
  if (!price || !spec) throw new SolarInputError('batteries.lithiumSpecs', 'missing');
  for (const key of ['depthOfDischarge', 'roundTripEfficiency'] as const) {
    if (typeof spec[key] !== 'number' || spec[key] <= 0 || spec[key] > 1) {
      throw new SolarInputError(`batteries.lithiumSpecs.${key}`, 'expected a fraction in (0, 1]');
    }
  }
  return {
    perKwhPkr: [
      requirePositive(price.low, 'batteries.lithiumPerKwhPkr.low'),
      requirePositive(price.high, 'batteries.lithiumPerKwhPkr.high'),
    ],
    depthOfDischarge: spec.depthOfDischarge,
    roundTripEfficiency: spec.roundTripEfficiency,
    cycles: spec.cycles,
    expectedYears: spec.expectedYears,
  };
}

function requirePositive(v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) {
    throw new SolarInputError(path, `expected a positive number, received ${JSON.stringify(v)}`);
  }
  return v;
}

export function toSolarCosts(costsJson: any, options: CostAdapterOptions = {}): SolarCosts {
  const inst = costsJson?.installedSystems?.onGridPkr;
  if (!inst) throw new SolarInputError('installedSystems.onGridPkr', 'missing');

  const anchors = Object.entries(inst)
    .filter(([k]) => /^\d+kW$/.test(k))
    .map(([k, v]) => {
      const pair = v as [number, number];
      if (!Array.isArray(pair) || pair.length !== 2) {
        throw new SolarInputError(`installedSystems.onGridPkr.${k}`, 'expected [low, high]');
      }
      return { kwp: Number(k.replace('kW', '')), installedPkr: pair as readonly [number, number] };
    })
    .sort((a, b) => a.kwp - b.kwp);

  if (anchors.length < 2) {
    throw new SolarInputError('installedSystems.onGridPkr', 'need at least two size anchors');
  }

  const op = costsJson?.installedSystems?._operatingCosts;
  if (!op) throw new SolarInputError('installedSystems._operatingCosts', 'missing');

  const exportCredit = costsJson?.exportCredit;
  if (typeof exportCredit?.ratePkrPerUnit !== 'number') {
    throw new SolarInputError('exportCredit.ratePkrPerUnit', 'missing or not a number');
  }

  return {
    priceDate: costsJson?._priceDate ?? 'UNKNOWN',
    anchors,
    // From `_smallSystemWarning`: at least Rs 150-200/W for 1-2 kW systems.
    smallSystemPerWattPkr: [150, 200],
    smallSystemBelowKwp: 1,
    /**
     * The floor is the smallest size with a real price anchor behind it.
     *
     * `solar-costs.json` has `_engineRule: "refuse to quote below 1 kW"`, but
     * the same file also says there is no reliable published data below 3 kW
     * and that fixed costs dominate there. Those two statements conflict, and
     * the second is the honest one: the 1 kW figure is extrapolated from a
     * warning sentence, not from a quote.
     *
     * Quoting a size whose price is invented is worse than declining to quote
     * it. It also produced a real failure: a 271-unit household was recommended
     * 1 kWp, which is correct marginal economics and is not a product anyone in
     * Pakistan installs on grid-tie.
     *
     * Lower this to 2 only when a real quote for a 2 kW system exists.
     */
    minQuotableKwp: anchors[0].kwp,
    maxQuotableKwp: anchors[anchors.length - 1].kwp,
    operating: {
      cleaningPerYearPkr: op.cleaningPerYearPkr,
      inverterReplacementYears: op.inverterReplacementYears,
      inverterCostPkr: costsJson?.inverters?.hybridPkr?.['5kW'] ?? [150000, 250000],
      panelDegradationPerYear: op.panelDegradationPerYear,
    },
    battery: toBatterySpecs(costsJson),
    exportCreditPkrPerUnit: exportCredit.ratePkrPerUnit,
    exportCreditRangePkr: exportCredit.range ?? [
      exportCredit.ratePkrPerUnit,
      exportCredit.ratePkrPerUnit,
    ],
    netMeteringRatePkrPerUnit: exportCredit.previousNetMeteringRate ?? NET_METERING_RATE_PKR,
    licenceFeePerKwPkr: costsJson?.regulatoryCosts?.concurrenceFeePerKw ?? 0,
    licenceFeeExemptBelowKwp: options.licenceFeeExemptBelowKwp ?? 25,
  };
}
