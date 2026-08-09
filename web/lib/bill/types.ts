/**
 * Wattlas Bill Assistant - tariff and rate-engine types.
 *
 * RECONSTRUCTED DURING INTEGRATION. The delivered drop shipped the solar
 * `types.ts` at this path as well as at `lib/solar/types.ts`; the two files
 * were byte-identical, so the bill types never arrived. Every declaration
 * below is inferred from its call sites in `loadTariff.ts`, `rateEngine.ts`,
 * `appliances.ts`, `rateEngine.test.ts`, `app/bill/actions.ts` and
 * `app/bill/Results.tsx`, plus the shape of `data/2026-CY.json`.
 *
 * This file contains no logic. Nothing here changes a calculation: the 76
 * tests passed before it existed, because the type-only imports were erased at
 * runtime. If the original file turns up, replace this wholesale.
 */

/**
 * Where a number came from. Every user-facing figure carries one.
 * - measured:  read off the household's own bill or a notified schedule
 * - derived:   computed by the engine from measured inputs
 * - estimated: modelled, with real uncertainty
 * - synthetic: placeholder data, not yet sourced
 */
export type Provenance = 'measured' | 'derived' | 'estimated' | 'synthetic';

/** The three domestic residential blocks in `domestic` of the tariff JSON. */
export type ConsumerStatus = 'lifeline' | 'protected' | 'unprotected';

/**
 * How a monthly total is priced against the slab table.
 * - telescopic: each tranche is charged at its own band rate
 * - repricing:  the whole month is charged at the band the total lands in
 *
 * Unsettled per status in the notified documents, so `loadTariff` takes it as
 * an explicit option rather than defaulting. Under 'repricing' a single unit
 * across a boundary reprices the entire month, which is the discontinuity the
 * product exists to warn about.
 */
export type SlabModel = 'telescopic' | 'repricing';

/**
 * Whether the fixed charge scales with sanctioned load.
 * `2026-CY.json` names the key `fixedChargePerKwPerMonth` while
 * `domestic.fixedChargeBasis.residentialNonTou` states the residential basis is
 * flat per consumer. The two contradict each other, so the caller must settle it.
 */
export type FixedChargeBasis = 'perKw' | 'perConsumer';

/** One band of a status's slab table. `maxUnits: null` means open-ended. */
export interface Slab {
  readonly minUnits: number;
  readonly maxUnits: number | null;
  readonly ratePerUnit: number;
  /** Already resolved from the raw `fixedChargePerKwPerMonth` key. */
  readonly fixedChargePerMonth: number;
}

/** One domestic block, parsed and validated. */
export interface StatusTariff {
  readonly status: ConsumerStatus;
  readonly slabs: readonly Slab[];
  readonly slabModel: SlabModel;
  /** Units above which this status stops applying. `null` for unprotected. */
  readonly ceilingUnits: number | null;
  readonly appliesUpToSanctionedLoadKw: number | null;
}

/**
 * How the meter measures, which decides which of two entirely different tariffs
 * applies.
 *
 * A standard meter counts units and the slab table prices them. A time-of-use
 * meter counts them in two registers and there are NO SLABS AT ALL: two flat
 * rates, a different fixed-charge rule, and no protected status. Treating a TOU
 * household as a slab household is not an approximation, it is a different
 * tariff, and the whole slab ladder, the 200-unit cliff and every headroom
 * warning are meaningless for them.
 */
export type MeterType = 'standard' | 'tou';

/**
 * The time-of-use block: two flat rates and a fixed charge on demand.
 *
 * `peakWindows` is deliberately absent. The data file carries it at
 * `_confidence: "none"`, says plainly it is NOT in the Schedule of Tariff, and
 * records conflicting secondary sources. So the engine can say what a shifted
 * unit is worth and must never say when peak is.
 */
export interface TouTariff {
  readonly peakRatePerUnit: number;
  readonly offPeakRatePerUnit: number;
  /** Rs per kW per month, applied to the billed demand below. */
  readonly fixedChargePerKwPerMonth: number;
  /**
   * The billed demand is the greater of this share of sanctioned load and the
   * recorded MDI. Confirmed against a real bill: 675 x max(0.5 x 5, 2.501) =
   * 675 x 2.501 = 1688.17, and the same connection's April bill printed
   * FIX CHARGES 1688.
   */
  readonly demandShareOfSanctionedLoad: number;
}

/** The whole notified domestic schedule, ready for the engine. */
export interface Tariff {
  readonly instrument: string;
  readonly periodStart: string;
  readonly currency: 'PKR';
  readonly fixedChargeBasis: FixedChargeBasis;
  readonly byStatus: Record<ConsumerStatus, StatusTariff>;
  readonly timeOfUse: TouTariff;
}

/** One priced tranche of units. */
export interface ChargeLine {
  readonly fromUnit: number;
  readonly toUnit: number;
  readonly units: number;
  readonly ratePerUnit: number;
  readonly amountPkr: number;
}

/**
 * Energy charge plus fixed charge for a month.
 *
 * Deliberately NOT a bill total: GST, electricity duty, TV fee, financing
 * surcharges and withholding tax are all excluded, so this can never be
 * compared against a printed bill. That exclusion is a safety property, not an
 * omission. See `caveats`.
 */
export interface TariffCharges {
  readonly units: number;
  readonly meterType: MeterType;
  readonly statusRequested: ConsumerStatus;
  readonly statusApplied: ConsumerStatus;
  /** True when a protected consumer was billed on the unprotected table. */
  readonly protectedStatusBreached: boolean;
  /** Null on a time-of-use meter, which has no slab model. */
  readonly slabModel: SlabModel | null;
  /** Null on a time-of-use meter, which has no bands. */
  readonly bandIndex: number | null;
  /** Set only on a time-of-use meter. */
  readonly tou?: TouCharge;
  readonly lines: readonly ChargeLine[];
  readonly energyChargePkr: number;
  readonly fixedChargePkr: number;
  readonly subtotalBeforeLeviesPkr: number;
  readonly provenance: Provenance;
  readonly caveats: readonly string[];
}

/** How much room is left before the next boundary bites. */
export interface HeadroomResult {
  readonly units: number;
  readonly statusApplied: ConsumerStatus;
  readonly nextBoundaryUnits: number | null;
  readonly unitsToBoundary: number | null;
  readonly costOfCrossingPkr: number | null;
  /** True when the next boundary is the protected threshold, not a slab edge. */
  readonly isProtectedCliff: boolean;
  readonly daysRemaining: number | null;
  readonly dailyBudgetToStayUnder: number | null;
  readonly projectedCycleUnits: number | null;
  readonly provenance: Provenance;
  readonly caveats: readonly string[];
}

/**
 * The household's own all-in rate, straight off their bill. The only figure in
 * this module that reflects the real tax layer, because it is measured rather
 * than modelled.
 */
export interface EffectiveRateResult {
  readonly units: number;
  readonly billAmountPkr: number;
  readonly effectiveRatePkrPerUnit: number;
  readonly provenance: Provenance;
}

/** The tariff JSON is missing a field, or a field is the wrong type. */
/** The two halves of a time-of-use bill, each priced at its own flat rate. */
export interface TouCharge {
  readonly offPeakUnits: number;
  readonly peakUnits: number;
  readonly offPeakRatePerUnit: number;
  readonly peakRatePerUnit: number;
  readonly offPeakChargePkr: number;
  readonly peakChargePkr: number;
  /** max(share x sanctioned load, MDI), in kW. */
  readonly billedDemandKw: number;
}

export class TariffDataError extends Error {
  constructor(
    readonly path: string,
    message: string,
  ) {
    super(`${path}: ${message}`);
    this.name = 'TariffDataError';
  }
}

/**
 * The notified documents do not settle what to do here, and the engine refuses
 * to guess. Thrown rather than returning a plausible number.
 */
/**
 * The question does not apply to this household at all.
 *
 * Distinct from `TariffRuleUnresolvedError`, which means the documents do not
 * settle an answer we do want. This means there is no answer to want: asking
 * for slab headroom on a time-of-use connection is asking which rung of a
 * ladder that does not exist somebody is standing on. Returning a plausible
 * number would be the worst option available.
 */
export class TariffNotApplicableError extends Error {
  constructor(
    readonly subject: string,
    message: string,
  ) {
    super(message);
    this.name = 'TariffNotApplicableError';
  }
}

export class TariffRuleUnresolvedError extends Error {
  constructor(
    readonly path: string,
    message: string,
  ) {
    super(`${path}: ${message}`);
    this.name = 'TariffRuleUnresolvedError';
  }
}
