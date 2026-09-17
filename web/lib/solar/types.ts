/**
 * Wattlas Bill Assistant - solar advisor types.
 *
 * THE ONE RULE THAT DRIVES EVERYTHING HERE:
 *
 * Net metering ended 9 February 2026. Under net billing, a unit consumed in the
 * house is worth the household's retail slab rate (Rs 22 to 47). A unit exported
 * is worth the notified export credit (about Rs 11). So the value of a system is
 * set by how much of its output the house absorbs, not by how many units it
 * generates.
 *
 * Two consequences the old net-metering intuition gets wrong, and which this
 * module is built to avoid:
 *
 * 1. Export does NOT offset billed units. Under net metering, exported units
 *    cancelled imported ones, so a big system could pull a household down
 *    through slab boundaries. Under net billing the export is a separate cash
 *    credit and the slab is set by NET IMPORT alone. Anything that treats
 *    export as a unit offset will overstate savings badly.
 *
 * 2. Self-consumption is a function of SYSTEM SIZE, not a per-household
 *    constant. `household-load-shape.json` carries a `generationOverlapProxy`
 *    per profile; it is computed from two shapes each normalised to 1, which is
 *    arithmetically the self-consumption ratio at the single size where annual
 *    generation equals annual consumption. That is the size this product exists
 *    to talk people out of. It is NOT used anywhere in this module. Overlap is
 *    computed month by month at the actual kWp.
 */

import type { ConsumerStatus, MeterType, Provenance, SlabModel, Tariff } from '../bill/types';

/** Twelve values, January first. */
export type Monthly<T = number> = readonly [T, T, T, T, T, T, T, T, T, T, T, T];

/** Twenty-four values, hour 0 first. */
export type Hourly = readonly number[];

export type DaytimeOccupancy = 'someone_home' | 'empty_daytime';
export type ConnectionPhase = 'single' | 'three' | 'unknown';

/**
 * How the system relates to the distribution network. This is a real fork in the
 * product, not a preference.
 *
 * The sanctioned-load ceiling, the three-phase requirement and the transformer
 * saturation check all come from the Prosumer Regulations, and the Regulations
 * only bind an applicant, that is, a household applying to its DISCO for a
 * grid-tied connection. A household that installs behind its own meter and
 * never applies is subject to none of them. A large share of Pakistani
 * installations are exactly that, and treating the sanctioned load as a
 * universal cap wrote most of them out of the answer.
 *
 * What the independent path gives up is the export. There is nowhere for
 * surplus to go, so it is curtailed and worth nothing. That single fact makes
 * the marginal-payback rule stop the size sweep earlier on its own, which is
 * the correct behaviour and needs no artificial cap on top of it.
 */
export type SolarPath = 'grid_tied' | 'independent';

export interface CityResource {
  readonly name: string;
  /** Post-derate rooftop yield per kWp for each month, kWh. */
  readonly monthlyRooftopKwhPerKwp: Monthly;
}

export interface LoadShapes {
  /** Normalised daily generation curve, 24 hours, sums to 1. */
  readonly generationShapeNormalised: Hourly;
  readonly profiles: Readonly<
    Record<
      'summer_someone_home' | 'summer_empty_daytime' | 'winter_someone_home' | 'winter_empty_daytime',
      { readonly hourlyShare: Hourly }
    >
  >;
}

/**
 * Which seasonal load profile applies in each month, as a summer weight in
 * [0, 1]. `household-load-shape.json` only carries two seasons, so shoulder
 * months are blended rather than forced into one bucket.
 *
 * This default is national. It is wrong for Karachi, where March and April are
 * already hot, and it is the reason this is an explicit input rather than a
 * constant: set it per city once there is evidence to set it from.
 */
export const DEFAULT_SUMMER_WEIGHT: Monthly = [0, 0, 0.5, 0.5, 1, 1, 1, 1, 1, 0.5, 0, 0];

export interface CostAnchor {
  readonly kwp: number;
  readonly installedPkr: readonly [low: number, high: number];
}

export interface OperatingCosts {
  readonly cleaningPerYearPkr: readonly [low: number, high: number];
  readonly inverterReplacementYears: readonly [early: number, late: number];
  readonly inverterCostPkr: readonly [low: number, high: number];
  readonly panelDegradationPerYear: number;
}

export interface BatterySpecs {
  /** Installed Rs per kWh of nameplate capacity. */
  readonly perKwhPkr: readonly [low: number, high: number];
  /** Fraction of nameplate that can actually be used. */
  readonly depthOfDischarge: number;
  /** Units out per unit in. The rest is lost as heat. */
  readonly roundTripEfficiency: number;
  readonly cycles: readonly [low: number, high: number];
  readonly expectedYears: readonly [low: number, high: number];
}

/** One month of what a battery could actually do, from the hourly curves. */
export interface BatteryMonth {
  readonly monthIndex: number;
  /** Daytime surplus available to charge with. */
  readonly chargeableKwh: number;
  /** Load after dark available to discharge into. */
  readonly dischargeableKwh: number;
  /** The binding minimum of surplus, evening load and usable capacity. */
  readonly cycledKwh: number;
  /** Differenced from two bills at this month's net import, never a band rate. */
  readonly marginalRatePkrPerUnit: number;
  readonly valuePkr: number;
}

export interface BatteryAssessment {
  readonly capacityKwh: number;
  readonly usableCapacityKwh: number;
  readonly upfrontCostPkr: readonly [low: number, high: number];
  readonly annualCycledKwh: number;
  readonly annualValuePkr: number;
  readonly valuePerKwhCycledPkr: number;
  readonly cyclesPerYear: number;
  readonly lifeYears: readonly [low: number, high: number];
  readonly lifeLimitedBy: 'cycles' | 'calendar';
  readonly paybackYears: readonly [best: number | null, worst: number | null];
  /** False is not a reason to hide it. See `reasonsToBuy`. */
  readonly paysBackOnSavings: boolean;
  /** What actually caps the cycling, which decides whether a bigger one helps. */
  readonly bindingLimit: 'surplus' | 'evening_load' | 'capacity';
  /** Why it IS worth something. Never contains peak shifting. */
  readonly reasonsToBuy: readonly string[];
  /** The same reasons in Urdu, entry for entry. */
  readonly reasonsToBuyUr: readonly string[];
  /** What buyers wrongly believe, corrected. */
  readonly misconceptions: readonly string[];
  readonly misconceptionsUr: readonly string[];
  readonly monthly: readonly BatteryMonth[];
  readonly provenance: Provenance;
  readonly caveats: readonly string[];
  readonly caveatsUr: readonly string[];
}

export interface SolarCosts {
  readonly priceDate: string;
  readonly anchors: readonly CostAnchor[];
  /** Below the smallest anchor, fixed costs dominate. Rs/W, not interpolated. */
  readonly smallSystemPerWattPkr: readonly [low: number, high: number];
  readonly smallSystemBelowKwp: number;
  readonly minQuotableKwp: number;
  readonly maxQuotableKwp: number;
  readonly operating: OperatingCosts;
  readonly battery: BatterySpecs;
  /** Rs per unit exported, net billing. */
  readonly exportCreditPkrPerUnit: number;
  readonly exportCreditRangePkr: readonly [low: number, high: number];
  /**
   * Rs per unit exported under the net METERING arrangement that ended on
   * 9 February 2026. Agreements in force on that date keep it until they
   * expire, and the whole grandfathering warning is the gap between the two.
   */
  readonly netMeteringRatePkrPerUnit: number;
  /**
   * Rs/kW one-time licensing fee. NEPRA amended the Prosumer Regulations so
   * that distributed generation up to 25 kW pays nothing, effective from
   * 9 February 2026. Domestic rooftop is essentially always under 25 kW, so
   * this should normally be zero. Kept as an input because the threshold and
   * the fee are both subject to further amendment.
   */
  readonly licenceFeePerKwPkr: number;
  readonly licenceFeeExemptBelowKwp: number;
}

export interface Household {
  readonly city: string;
  readonly monthlyUnits: number;
  readonly status: ConsumerStatus;
  readonly sanctionedLoadKw: number;
  readonly occupancy: DaytimeOccupancy;
  /**
   * How much of the daytime somebody is actually there, 0 to 1.
   *
   * `occupancy` is a profile NAME and there are two of them; this is where on
   * the line between them the household sits. "Is anyone home during the day"
   * had two buttons and is not a two-button question - a house with a baby in
   * it, one where somebody works shifts, and one locked from eight to six are
   * three different load curves. See `blendProfile`.
   *
   * Optional: without it `occupancy` decides alone and nothing changes.
   */
  readonly daytimePresence?: number;
  readonly connectionPhase: ConnectionPhase;
  /**
   * Date of an existing net-metering or net-billing agreement, ISO. Undefined
   * means no existing system.
   *
   * Superseded by `existingSystem.agreementDate`, which carries the size as
   * well. Kept because it is the only field the earlier callers set, and
   * `agreementDateOf` reads whichever one is present.
   */
  readonly existingAgreementDate?: string;
  /**
   * An array that is already on the roof. Its presence changes the question
   * from "should I install" to "is adding more worth it", which is a different
   * calculation: the existing array is sunk, so only the increment is priced.
   */
  readonly existingSystem?: {
    readonly kwp: number;
    readonly path: SolarPath;
    /** ISO date. Only meaningful for grid_tied. */
    readonly agreementDate?: string;
    /** Units exported per month, from a net-metered bill, if known. */
    readonly monthlyExportKwh?: number;
  };
  /**
   * Standard unless stated. A time-of-use household changes the solar answer in
   * two opposite directions and both are real:
   *
   *  - Solar is worth LESS than the slab arithmetic implies. Generation is
   *    entirely in daylight, which is off-peak, so a unit consumed on site
   *    displaces Rs 34.53 rather than a slab marginal rate that can reach
   *    Rs 47.20.
   *  - A battery is worth MORE than anywhere else in the model. Stored daytime
   *    surplus discharged into the evening peak displaces a Rs 46.85 unit.
   */
  readonly meterType?: MeterType;
  /** Off-peak units on the household's own bill. Sets the observed split. */
  readonly offPeakUnits?: number;
  readonly peakUnits?: number;
  readonly mdiKw?: number;
}

export type EligibilityCode =
  | 'SINGLE_PHASE_CONNECTION'
  | 'PHASE_UNKNOWN'
  | 'EXCEEDS_SANCTIONED_LOAD'
  | 'BELOW_MIN_QUOTABLE'
  | 'ABOVE_MAX_QUOTABLE'
  | 'TRANSFORMER_SATURATION_UNKNOWN'
  | 'GRANDFATHERED_DO_NOT_MODIFY'
  | 'INDEPENDENT_NEEDS_BATTERY';

export type EligibilitySeverity = 'blocking' | 'warning' | 'check_with_disco';

export interface EligibilityFinding {
  readonly code: EligibilityCode;
  readonly severity: EligibilitySeverity;
  readonly message: string;
  /**
   * The same finding in Urdu.
   *
   * These are the sentences that tell somebody their application will be
   * refused, or that they are about to forfeit a rate they cannot get back.
   * They are the last thing on the page that should arrive in a language the
   * reader did not ask for.
   */
  readonly messageUr: string;
  /** Extra upfront cost this finding implies, if it can be quantified. */
  readonly impliedCostPkr?: readonly [low: number, high: number];
}

export interface MonthlyFlow {
  readonly monthIndex: number;
  readonly generationKwh: number;
  readonly selfConsumedKwh: number;
  readonly exportedKwh: number;
  /** Share of GENERATION consumed on site. Falls as the system grows. */
  readonly selfConsumptionRatio: number;
  /** Share of LOAD met by solar. Rises as the system grows. */
  readonly selfSufficiencyRatio: number;
  /** Units still bought from the DISCO. Sets the slab. Export does not reduce it. */
  readonly netImportUnits: number;
}

export interface SizeAssessment {
  readonly kwp: number;
  readonly installedCostPkr: readonly [low: number, high: number];
  readonly upfrontCostPkr: readonly [low: number, high: number];
  readonly annualGenerationKwh: number;
  readonly annualSelfConsumedKwh: number;
  readonly annualExportedKwh: number;
  readonly annualSelfConsumptionRatio: number;
  /** Bill reduction from self-consumption, computed by differencing bills. */
  readonly annualBillSavingPkr: number;
  readonly annualExportCreditPkr: number;
  readonly annualOperatingCostPkr: number;
  readonly annualNetBenefitPkr: number;
  /** Years to break even, low and high. null when it never pays back. */
  readonly paybackYears: readonly [best: number | null, worst: number | null];
  readonly slabModelUsed: SlabModel;
  readonly monthly: readonly MonthlyFlow[];
  readonly provenance: Provenance;
}

export interface SolarAdvice {
  readonly household: Household;
  readonly path: SolarPath;
  readonly eligibility: readonly EligibilityFinding[];
  readonly canRecommend: boolean;
  readonly sizes: readonly SizeAssessment[];
  readonly recommended: SizeAssessment | null;
  readonly recommendationReason: string;
  readonly assumptions: readonly string[];
  /**
   * The same modelling notes in Urdu, entry for entry.
   *
   * These sit in a fold rather than on the page, which is not a reason to leave
   * them in English: the fold is where somebody goes when they have decided to
   * check our working, and a reader who has to switch language to do that is
   * being told the working is not really for them.
   */
  readonly assumptionsUr: readonly string[];
  readonly provenance: Provenance;
}

/**
 * The single thing to tell the household, before any figure.
 *
 * A calculator that prints a table leaves the reader to work out whether they
 * should do this. Most cannot, and the ones who can are not the ones this is
 * for. Every verdict states its main reason in its first sentence.
 *
 * `expand_forfeits_grandfathering` is named for the fact, not for the advice.
 * It was once `do_not_expand_grandfathered`, which encoded a recommendation its
 * own arithmetic sometimes contradicts: when the extra generation is worth more
 * per year than the forfeited buyback rate, "do not expand" is not what the
 * numbers say. The finding stays blocking and the forfeit stays permanent; the
 * code now states what happens rather than what to do about it.
 */
export type SolarVerdict =
  | 'install'
  | 'install_independent_only'
  | 'expand'
  | 'do_not_expand'
  | 'expand_forfeits_grandfathering'
  | 'not_worth_it';

/**
 * What a pre-9-February-2026 household forfeits by touching its array.
 *
 * Quantified rather than warned about, because "you would lose your
 * grandfathered rate" does not tell anyone whether to care. A number does.
 */
export interface GrandfatheringLoss {
  readonly agreementDate: string;
  readonly monthlyExportKwh: number;
  readonly oldRatePkrPerUnit: number;
  readonly newRatePkrPerUnit: number;
  readonly annualLossPkr: number;
  /** Annual net benefit of the best increment, for comparison. null if none. */
  readonly annualGainFromExpansionPkr: number | null;
  /** True when keeping the old rate beats expanding. null when no increment exists. */
  readonly lossExceedsGain: boolean | null;
  /** 'measured' when the export figure came off a bill, 'estimated' when modelled. */
  readonly provenance: Provenance;
}

/** Economics of going from an existing array to a larger one. */
export interface ExpansionAssessment {
  readonly fromKwp: number;
  readonly toKwp: number | null;
  readonly addedKwp: number;
  /** Cost of the increment alone. The existing array is sunk and not counted. */
  readonly incrementalCostPkr: readonly [low: number, high: number];
  readonly incrementalAnnualBenefitPkr: number;
  readonly incrementalPaybackYears: readonly [best: number | null, worst: number | null];
  readonly clearsBudget: boolean;
  /**
   * True when there is no larger size to assess at all, because the array has
   * reached the sanctioned load or the top of the price table. A different
   * reason for not expanding from "the extra panels would not pay", and the two
   * must not be told to the user in the same words.
   */
  readonly ceilingReached: boolean;
}

/** One point on the joint (array, battery) grid. */
export interface StorageOption {
  readonly kwp: number;
  readonly capacityKwh: number;
  readonly system: SizeAssessment;
  /** null at zero capacity. */
  readonly battery: BatteryAssessment | null;
  readonly totalUpfrontPkr: readonly [low: number, high: number];
  readonly totalAnnualBenefitPkr: number;
  readonly totalPaybackYears: readonly [best: number | null, worst: number | null];
}

export interface StorageSweep {
  /** Best combination under the marginal-payback budget. */
  readonly best: StorageOption | null;
  /** Best option with no storage, so the user can see what a battery buys. */
  readonly batteryFree: StorageOption | null;
  /**
   * A battery that does NOT pay back on bill savings, offered anyway because
   * outage coverage is a real reason to buy one. Null when `best` already has
   * storage. Outage coverage is never monetised.
   */
  readonly reliabilityOnly: StorageOption | null;
  readonly options: readonly StorageOption[];
}

export interface PathComparison {
  readonly verdict: SolarVerdict;
  /** One sentence. The main reason comes first. */
  readonly headline: string;
  readonly headlineUr: string;
  /** Short supporting sentences, already in plain English. */
  readonly body: readonly string[];
  /**
   * The same sentences in Urdu.
   *
   * Beside the English rather than in a dictionary, for the reason `headlineUr`
   * already is: these sentences are assembled from the figures the verdict was
   * decided on - which path won, how close the call was, whether the export
   * figure came off the bill or was modelled - and a translator handed the
   * sentence without the figures cannot write the branch it belongs to.
   *
   * Same length as `body`, entry for entry, so the two can be read against each
   * other when either is edited.
   */
  readonly bodyUr: readonly string[];
  readonly recommendedPath: SolarPath | null;
  readonly grandfathering: GrandfatheringLoss | null;
  readonly expansion: ExpansionAssessment | null;
}

export interface BothPathsAdvice {
  readonly gridTied: SolarAdvice;
  readonly independent: SolarAdvice;
  readonly comparison: PathComparison;
}

export interface AdvisorInputs {
  readonly tariff: Tariff;
  readonly resource: CityResource;
  readonly shapes: LoadShapes;
  readonly costs: SolarCosts;
  readonly summerWeight?: Monthly;
  /**
   * Which slab interpretation to price savings at. Until real bills settle the
   * question, pass 'conservative' and the advisor computes both and reports the
   * lower saving. Understating savings is the safe direction for a consumer
   * tool.
   */
  readonly slabModelPolicy: 'conservative' | SlabModel;
  /**
   * Longest acceptable payback for an increment of capacity. Governs how far
   * the size sweep climbs. Lower means a more cautious recommendation.
   */
  readonly paybackBudgetYears?: number;
  /**
   * Grid-tied unless stated. Defaulting the other way would silently drop the
   * sanctioned-load cap and the three-phase gate for every existing caller.
   */
  readonly path?: SolarPath;
  /** Usable-nameplate battery, kWh. Zero or absent means no storage. */
  readonly batteryKwh?: number;
}

export class SolarInputError extends Error {
  constructor(field: string, detail: string) {
    super(`Solar input invalid [${field}]: ${detail}`);
    this.name = 'SolarInputError';
  }
}
