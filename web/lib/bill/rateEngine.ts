import {
  TariffNotApplicableError,
  TariffRuleUnresolvedError,
  type ChargeLine,
  type ConsumerStatus,
  type EffectiveRateResult,
  type HeadroomResult,
  type MeterType,
  type Provenance,
  type Slab,
  type StatusTariff,
  type Tariff,
  type TariffCharges,
  type TouCharge,
} from './types';

const LEVIES_EXCLUDED =
  'Tariff charges only. Excludes GST, electricity duty, TV fee, financing surcharges and withholding tax, ' +
  'so this is not a bill total and must never be compared against one.';

/** Index of the band a monthly total lands in. */
function bandIndexFor(units: number, slabs: readonly Slab[]): number {
  for (let i = 0; i < slabs.length; i++) {
    const max = slabs[i].maxUnits;
    if (max === null || units <= max) return i;
  }
  return slabs.length - 1;
}

/**
 * Which status is actually billed for a cycle with this many units.
 *
 * A protected consumer who exceeds the 200-unit threshold is billed on the
 * unprotected table for that cycle. This is not optional and it is the single
 * largest step in the whole tariff.
 *
 * A lifeline consumer above the lifeline ceiling is NOT handled: the notified
 * schedule does not state which table applies, and `2026-CY.json` carries
 * `lifeline._eligibilityRule: null`. The engine refuses rather than guessing.
 */
export function resolveStatus(units: number, requested: ConsumerStatus, tariff: Tariff): ConsumerStatus {
  const block = tariff.byStatus[requested];
  if (block.ceilingUnits !== null && units > block.ceilingUnits) {
    if (requested === 'protected') return 'unprotected';
    throw new TariffRuleUnresolvedError(
      'domestic.lifeline._eligibilityRule',
      `${units} units exceeds the lifeline ceiling of ${block.ceilingUnits}, and the notified schedule does ` +
        'not state which table then applies. Resolve from a real lifeline bill or the Tariff Terms and Conditions.',
    );
  }
  return requested;
}

function priceTelescopic(units: number, slabs: readonly Slab[]): ChargeLine[] {
  const lines: ChargeLine[] = [];
  let priced = 0;
  for (const slab of slabs) {
    if (priced >= units) break;
    const ceiling = slab.maxUnits ?? Number.POSITIVE_INFINITY;
    const upTo = Math.min(units, ceiling);
    const tranche = upTo - priced;
    if (tranche > 0) {
      lines.push({
        fromUnit: priced + 1,
        toUnit: upTo,
        units: tranche,
        ratePerUnit: slab.ratePerUnit,
        amountPkr: tranche * slab.ratePerUnit,
      });
      priced = upTo;
    }
  }
  return lines;
}

function priceRepricing(units: number, slabs: readonly Slab[]): ChargeLine[] {
  const slab = slabs[bandIndexFor(units, slabs)];
  return units === 0
    ? []
    : [
        {
          fromUnit: 1,
          toUnit: units,
          units,
          ratePerUnit: slab.ratePerUnit,
          amountPkr: units * slab.ratePerUnit,
        },
      ];
}

function fixedChargeFor(
  block: StatusTariff,
  bandIndex: number,
  tariff: Tariff,
  sanctionedLoadKw: number,
): number {
  const base = block.slabs[bandIndex].fixedChargePerMonth;
  return tariff.fixedChargeBasis === 'perKw' ? base * sanctionedLoadKw : base;
}

export interface ComputeInput {
  readonly units: number;
  readonly status: ConsumerStatus;
  readonly sanctionedLoadKw: number;
  readonly tariff: Tariff;
  /** Defaults to 'standard', so every existing caller is unchanged. */
  readonly meterType?: MeterType;
  /** Required when `meterType` is 'tou'. Off-peak is the first meter register. */
  readonly offPeakUnits?: number;
  readonly peakUnits?: number;
  /** Recorded MDI in kW. Raises the billed demand above half the sanctioned load. */
  readonly mdiKw?: number;
}

/**
 * Charges for a time-of-use household.
 *
 * NO SLABS. NO BANDS. NO PROTECTED STATUS. Two flat rates and a fixed charge on
 * demand rather than on consumption. This reproduces the ground-truth LESCO
 * bill of JUL 2026 exactly:
 *
 *     off-peak  338 x 34.53 = 11,671.14
 *     peak      113 x 46.85 =  5,294.05
 *     energy                  16,965.19
 *     fixed     675 x max(0.5 x 5, 2.501) = 675 x 2.501 = 1,688.17
 *
 * The fixed charge is the confirmation that this rule is right rather than
 * merely plausible: the same connection's April bill printed FIX CHARGES 1688.
 * It is a completely different basis from the per-kW slab rule settled in task
 * 1, and both are now confirmed against real paper.
 */
function computeTouCharges(input: ComputeInput): TariffCharges {
  const { tariff, sanctionedLoadKw } = input;
  const offPeakUnits = input.offPeakUnits ?? 0;
  const peakUnits = input.peakUnits ?? 0;

  if (input.offPeakUnits === undefined || input.peakUnits === undefined) {
    throw new TariffNotApplicableError(
      'timeOfUse',
      'A time-of-use bill is priced from two meter registers. Pass offPeakUnits and peakUnits; a single ' +
        'total cannot be priced, because the two halves are charged at different rates.',
    );
  }
  for (const [name, v] of [['offPeakUnits', offPeakUnits], ['peakUnits', peakUnits]] as const) {
    if (!Number.isFinite(v) || v < 0) throw new RangeError(`${name} must be non-negative, received ${v}`);
    if (!Number.isInteger(v)) throw new RangeError(`${name} must be a whole number of kWh, received ${v}`);
  }

  const t = tariff.timeOfUse;
  const offPeakChargePkr = offPeakUnits * t.offPeakRatePerUnit;
  const peakChargePkr = peakUnits * t.peakRatePerUnit;
  const energyChargePkr = offPeakChargePkr + peakChargePkr;

  // "50% of sanctioned load or MDI, whichever is higher."
  const billedDemandKw = Math.max(t.demandShareOfSanctionedLoad * sanctionedLoadKw, input.mdiKw ?? 0);
  const units = offPeakUnits + peakUnits;
  const fixedChargePkr = units === 0 ? 0 : t.fixedChargePerKwPerMonth * billedDemandKw;

  const tou: TouCharge = {
    offPeakUnits,
    peakUnits,
    offPeakRatePerUnit: t.offPeakRatePerUnit,
    peakRatePerUnit: t.peakRatePerUnit,
    offPeakChargePkr,
    peakChargePkr,
    billedDemandKw,
  };

  const caveats = [
    LEVIES_EXCLUDED,
    'A time-of-use connection has no slabs and no protected status. Units are charged at two flat rates, ' +
      'so there is no 200-unit threshold and no boundary to stay under.',
  ];
  if (input.mdiKw === undefined) {
    caveats.push(
      'No MDI was given, so the fixed charge assumes half your sanctioned load. If the MDI printed on your ' +
        'bill is higher than that, your fixed charge is higher too.',
    );
  }

  return {
    units,
    meterType: 'tou',
    statusRequested: input.status,
    statusApplied: input.status,
    protectedStatusBreached: false,
    slabModel: null,
    bandIndex: null,
    tou,
    lines: [
      {
        fromUnit: 1,
        toUnit: offPeakUnits,
        units: offPeakUnits,
        ratePerUnit: t.offPeakRatePerUnit,
        amountPkr: offPeakChargePkr,
      },
      {
        fromUnit: offPeakUnits + 1,
        toUnit: units,
        units: peakUnits,
        ratePerUnit: t.peakRatePerUnit,
        amountPkr: peakChargePkr,
      },
    ],
    energyChargePkr,
    fixedChargePkr,
    subtotalBeforeLeviesPkr: energyChargePkr + fixedChargePkr,
    provenance: 'derived',
    caveats,
  };
}

/**
 * Energy charge + fixed charge for a monthly consumption figure.
 *
 * Deliberately NOT a bill total. See LEVIES_EXCLUDED.
 */
export function computeTariffCharges(input: ComputeInput): TariffCharges {
  if (input.meterType === 'tou') return computeTouCharges(input);

  const { units, status, sanctionedLoadKw, tariff } = input;

  if (!Number.isFinite(units) || units < 0) {
    throw new RangeError(`units must be a non-negative finite number, received ${units}`);
  }
  if (!Number.isInteger(units)) {
    throw new RangeError(`units must be a whole number of kWh, received ${units}`);
  }

  const statusApplied = resolveStatus(units, status, tariff);
  const block = tariff.byStatus[statusApplied];
  const bandIndex = bandIndexFor(units, block.slabs);

  const lines =
    block.slabModel === 'telescopic' ? priceTelescopic(units, block.slabs) : priceRepricing(units, block.slabs);

  const energyChargePkr = lines.reduce((sum, l) => sum + l.amountPkr, 0);
  const fixedChargePkr = units === 0 ? 0 : fixedChargeFor(block, bandIndex, tariff, sanctionedLoadKw);

  const caveats: string[] = [LEVIES_EXCLUDED];
  const protectedStatusBreached = status === 'protected' && statusApplied === 'unprotected';

  if (protectedStatusBreached) {
    caveats.push(
      `Consumption of ${units} units exceeds the ${tariff.byStatus.protected.ceilingUnits}-unit protected ` +
        'threshold, so the unprotected table applies to the whole cycle.',
    );
    caveats.push(
      'UNRESOLVED: whether protected status is lost for this cycle only or for a lookback period. ' +
        '`2026-CY.json` records `protected.lookbackMonths: null` and confirms the Consumer Service Manual ' +
        'is silent. Do not state a duration to the user.',
    );
  }
  if (
    block.appliesUpToSanctionedLoadKw !== null &&
    sanctionedLoadKw > block.appliesUpToSanctionedLoadKw
  ) {
    caveats.push(
      `Sanctioned load ${sanctionedLoadKw} kW exceeds the ${block.appliesUpToSanctionedLoadKw} kW limit for ` +
        'this table. A different tariff category may apply.',
    );
  }

  return {
    units,
    meterType: 'standard',
    statusRequested: status,
    statusApplied,
    protectedStatusBreached,
    slabModel: block.slabModel,
    bandIndex,
    lines,
    energyChargePkr,
    fixedChargePkr,
    subtotalBeforeLeviesPkr: energyChargePkr + fixedChargePkr,
    provenance: 'derived',
    caveats,
  };
}

/**
 * What the next `n` units actually cost, by differencing the charge function.
 *
 * This is the correct way to price a behaviour change or a solar self-consumed
 * unit. Reading the band rate off the slab table is NOT equivalent: under
 * 'repricing' it understates the cost of a boundary-crossing unit by up to
 * roughly 29x, and it never captures the fixed-charge step or the loss of
 * protected status.
 */
export function costOfNextUnits(input: ComputeInput, n = 1): number {
  if (!Number.isInteger(n) || n < 1) throw new RangeError(`n must be a positive integer, received ${n}`);
  const before = computeTariffCharges(input).subtotalBeforeLeviesPkr;
  const after = computeTariffCharges({ ...input, units: input.units + n }).subtotalBeforeLeviesPkr;
  return after - before;
}

/** Cost of the single next unit. */
export function marginalUnitCost(input: ComputeInput): number {
  if (input.meterType === 'tou') return blendedTouRate(input);
  return costOfNextUnits(input, 1);
}

/**
 * The rate this household actually pays per unit, from its own meter split.
 *
 * Not an average of the two published rates - that would describe a household
 * that used exactly half its units in each window, which no household does.
 * The shares come off their own bill.
 */
export function blendedTouRate(input: ComputeInput): number {
  const t = input.tariff.timeOfUse;
  const off = input.offPeakUnits ?? 0;
  const peak = input.peakUnits ?? 0;
  const total = off + peak;
  if (total <= 0) {
    // No split to blend. The off-peak rate is the conservative choice: it
    // understates the saving rather than overstating it.
    return t.offPeakRatePerUnit;
  }
  return (off / total) * t.offPeakRatePerUnit + (peak / total) * t.peakRatePerUnit;
}

/* -------------------------------------------------------------------------- */
/* The time-of-use lever                                                       */
/* -------------------------------------------------------------------------- */

export interface TouSplitResult {
  readonly offPeakUnits: number;
  readonly peakUnits: number;
  readonly totalUnits: number;
  readonly offPeakShare: number;
  readonly peakShare: number;
  readonly offPeakChargePkr: number;
  readonly peakChargePkr: number;
  readonly blendedRatePkrPerUnit: number;
  /** What moving ONE unit from peak to off-peak is worth. Currently Rs 12.32. */
  readonly shiftValuePkrPerUnit: number;
  /** What moving the whole peak block would be worth, as an upper bound. */
  readonly maxShiftValuePkr: number;
  readonly provenance: Provenance;
  readonly caveats: readonly string[];
  /** The same caveats in Urdu, entry for entry. */
  readonly caveatsUr: readonly string[];
}

/**
 * The peak and off-peak split, and what shifting a unit is worth.
 *
 * THE ONE PLACE TIME-SHIFTING ADVICE IS REAL. For a standard meter the hour an
 * appliance runs makes no difference to the bill, which is why the product
 * refuses to give that advice. For a time-of-use household it is worth the gap
 * between the two rates on every unit moved.
 *
 * AND THE LIMIT ON IT. This returns a rupee value and never a clock time.
 * `peakWindows` in the data file is `_confidence: "none"`, is explicitly not in
 * the Schedule of Tariff, and secondary sources give 6:30-10:30pm, 7-11pm and
 * "5-11pm advised" for different DISCOs and seasons. Naming an hour would send
 * somebody to move their washing into a window that is not theirs.
 */
export function touSplit(input: ComputeInput): TouSplitResult {
  if (input.meterType !== 'tou') {
    throw new TariffNotApplicableError(
      'touSplit',
      'This connection is not on a time-of-use meter, so there is no peak and off-peak split. The hour an ' +
        'appliance runs makes no difference to the bill.',
    );
  }
  const t = input.tariff.timeOfUse;
  const offPeakUnits = input.offPeakUnits ?? 0;
  const peakUnits = input.peakUnits ?? 0;
  const totalUnits = offPeakUnits + peakUnits;
  const shiftValuePkrPerUnit = t.peakRatePerUnit - t.offPeakRatePerUnit;

  return {
    offPeakUnits,
    peakUnits,
    totalUnits,
    offPeakShare: totalUnits > 0 ? offPeakUnits / totalUnits : 0,
    peakShare: totalUnits > 0 ? peakUnits / totalUnits : 0,
    offPeakChargePkr: offPeakUnits * t.offPeakRatePerUnit,
    peakChargePkr: peakUnits * t.peakRatePerUnit,
    blendedRatePkrPerUnit: blendedTouRate(input),
    shiftValuePkrPerUnit,
    maxShiftValuePkr: peakUnits * shiftValuePkrPerUnit,
    provenance: 'derived',
    caveats: [
      'Every unit you move out of peak hours saves the gap between the two rates. That is real for you, ' +
        'unlike for a household on an ordinary meter.',
      /* This used to say "we will not tell you when your peak hours are" and
         send the household off to ring their DISCO. The engine still does not
         name a window here, for the good reason that it has no city and the
         window is per-DISCO - but it no longer pretends the figure is
         unknowable, because PITC publishes it. peakHourWindows has the city and
         gives the times with their source. */
      'Peak is a four-hour evening window that moves with the season, and it is published: ' +
        'ask for your own window and it can be given to you along with where it comes from. ' +
        'The tariff line on your bill is the final word for your connection.',
    ],
    caveatsUr: [
      'مہنگے اوقات سے نکالا گیا ہر یونٹ آپ کو دونوں ریٹ کا فرق بچاتا ہے۔ آپ کے لیے یہ اصل بچت ہے، ' +
        'عام میٹر والے گھر کے برعکس۔',
      'مہنگے اوقات شام کی چار گھنٹے کی ایک کھڑکی ہوتی ہے جو موسم کے ساتھ سرکتی ہے، اور یہ شائع ہوتی ہے: ' +
        'اپنی کھڑکی پوچھ لیں، وہ آپ کو اس کے ماخذ سمیت بتا دی جائے گی۔ آپ کے کنکشن کے لیے آخری بات آپ ' +
        'کے بل پر لکھی ٹیرف کی سطر ہے۔',
    ],
  };
}

/**
 * Saving from removing `n` units, valued correctly.
 *
 * Use this for every behaviour recommendation and for solar self-consumption.
 * It differences two charge computations, so it automatically captures slab
 * descent, fixed-charge steps, and recovery of protected status.
 */
export function savingFromReducingUnits(input: ComputeInput, n: number): number {
  if (!Number.isInteger(n) || n < 1) throw new RangeError(`n must be a positive integer, received ${n}`);
  // A time-of-use household has no bands to difference across, so there is
  // nothing for the differencing trick to capture. Value the saved unit at
  // their OWN observed blend instead: measured from the two registers on their
  // own bill, specific to this household, and needing no knowledge of when peak
  // falls. For the ground-truth bill that is 75% off-peak and 25% peak, a
  // blended Rs 37.62.
  if (input.meterType === 'tou') return n * blendedTouRate(input);
  const reduced = Math.max(0, input.units - n);
  const before = computeTariffCharges(input).subtotalBeforeLeviesPkr;
  const after = computeTariffCharges({ ...input, units: reduced }).subtotalBeforeLeviesPkr;
  return before - after;
}

export interface HeadroomInput extends ComputeInput {
  readonly daysElapsed?: number;
  readonly daysInCycle?: number;
}

/** Units remaining before the next boundary, and what crossing it costs. */
export function slabHeadroom(input: HeadroomInput): HeadroomResult {
  // A time-of-use household has no bands, so there is no boundary to be near
  // and nothing to stay under. Returning a plausible-looking band would be the
  // worst option available: it is the figure this page shouts loudest about,
  // and for this household it would be about a ladder that does not exist.
  if (input.meterType === 'tou') {
    throw new TariffNotApplicableError(
      'slabHeadroom',
      'This connection is on a time-of-use meter, which has no slabs, no 200-unit threshold and no ' +
        'protected status. There is no boundary to stay under. Use touSplit instead: the lever here is ' +
        'moving units out of peak hours, not staying below a line.',
    );
  }

  const { units, status, tariff, daysElapsed, daysInCycle } = input;
  const statusApplied = resolveStatus(units, status, tariff);
  const block = tariff.byStatus[statusApplied];

  // The next boundary is either the ceiling of the current band, or, for a
  // protected consumer, the protected threshold, whichever binds first.
  const bandCeiling = block.slabs[bandIndexFor(units, block.slabs)].maxUnits;
  const statusCeiling = block.ceilingUnits;
  const candidates = [bandCeiling, statusCeiling].filter((v): v is number => v !== null && v > units);
  const nextBoundaryUnits = candidates.length ? Math.min(...candidates) : null;

  const isProtectedCliff = statusApplied === 'protected' && nextBoundaryUnits === statusCeiling;

  const costOfCrossingPkr =
    nextBoundaryUnits === null ? null : costOfNextUnits({ ...input, units: nextBoundaryUnits }, 1);

  const daysRemaining =
    daysElapsed !== undefined && daysInCycle !== undefined ? Math.max(0, daysInCycle - daysElapsed) : null;

  const unitsToBoundary = nextBoundaryUnits === null ? null : nextBoundaryUnits - units;

  const dailyBudgetToStayUnder =
    unitsToBoundary !== null && daysRemaining !== null && daysRemaining > 0
      ? unitsToBoundary / daysRemaining
      : null;

  const projectedCycleUnits =
    daysElapsed !== undefined && daysInCycle !== undefined && daysElapsed > 0
      ? (units / daysElapsed) * daysInCycle
      : null;

  const caveats: string[] = [LEVIES_EXCLUDED];
  if (isProtectedCliff) {
    caveats.push(
      'This is the protected threshold, not an ordinary slab boundary. Crossing it reprices the entire ' +
        "month on the unprotected table, so it costs far more than one unit's worth.",
    );
  }
  if (projectedCycleUnits !== null) {
    caveats.push('Projection assumes the rest of the cycle looks like the part already consumed.');
  }

  return {
    units,
    statusApplied,
    nextBoundaryUnits,
    unitsToBoundary,
    costOfCrossingPkr,
    isProtectedCliff,
    daysRemaining,
    dailyBudgetToStayUnder,
    projectedCycleUnits,
    provenance: 'derived',
    caveats,
  };
}

/**
 * The household's own all-in rate, from their own bill. Measured, not modelled,
 * so it is the only figure in this module that reflects the real tax layer.
 */
export function effectiveRate(units: number, billAmountPkr: number): EffectiveRateResult {
  if (!Number.isFinite(units) || units <= 0) {
    throw new RangeError(`units must be a positive finite number, received ${units}`);
  }
  if (!Number.isFinite(billAmountPkr) || billAmountPkr < 0) {
    throw new RangeError(`billAmountPkr must be a non-negative finite number, received ${billAmountPkr}`);
  }
  return {
    units,
    billAmountPkr,
    effectiveRatePkrPerUnit: billAmountPkr / units,
    provenance: 'measured',
  };
}
