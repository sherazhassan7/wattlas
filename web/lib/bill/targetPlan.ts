/**
 * "Get my bill down to fifteen thousand." The plan for doing it.
 *
 * This was refused until now, and the refusal had a real reason behind it: our
 * engine computes an energy charge and a fixed charge, a real bill also carries
 * GST, electricity duty, surcharges, meter rent and a TV fee, and subtracting a
 * tariff saving from a bill total treats two different quantities as one.
 *
 * But refusing was the wrong conclusion from a correct premise, because there
 * IS an honest bridge and it is sitting on the household's own paper: their
 * bill total divided by their units. That number - `effectiveRate` elsewhere in
 * this engine - is measured, not modelled. It already contains every tax and
 * levy we do not model, at the proportion those taxes actually appear on THEIR
 * bill, in THEIR province, this month. Nothing has to be assumed about the tax
 * layer because the tax layer is already baked into the figure.
 *
 * So the plan is: work out the units their target implies at the rate they
 * actually pay, subtract, and then say which changes close that gap. The whole
 * calculation lives here rather than in a prompt because it is arithmetic, and
 * arithmetic done by a language model is arithmetic nobody can check.
 *
 * WHAT THIS DELIBERATELY DOES NOT DO
 *
 * It does not claim the bill will land on the target. The all-in rate is held
 * constant while the units move, and that is an approximation - it is the
 * approximation the household themselves would make, and it errs in the safe
 * direction. Using fewer units moves them down the slab table, so the real rate
 * falls too, so the real bill lands at or below the estimate rather than above
 * it. Being quietly pessimistic about a saving is the acceptable way to be
 * wrong here; being optimistic is not.
 */

import type { Provenance } from './types';
import type { RankedAction } from './appliances';

export interface TargetStep {
  readonly label: string;
  readonly unitsSavedPerMonth: number;
  /**
   * What this step is worth in rupees of tariff, from the ranking.
   *
   * Carried through because the obvious follow-up to any step is "and how much
   * is that in money". Without it the model multiplied the units by the all-in
   * rate to answer, which is invented arithmetic and got the reply discarded -
   * so the second question about a plan failed where the first had worked.
   */
  readonly monthlySavingPkr: number;
  /** Units still to find after taking this step and every step above it. */
  readonly unitsStillNeeded: number;
  readonly costPkr: readonly [number, number] | null;
  readonly kind: RankedAction['kind'];
  readonly crossesBoundaryDownward: boolean;
}

export interface TargetPlan {
  readonly targetBillPkr: number;
  readonly currentBillPkr: number;
  readonly currentUnits: number;
  /** Their bill divided by their units. Measured: it is on their paper. */
  readonly allInRatePkrPerUnit: number;
  readonly targetUnits: number;
  readonly unitsToCut: number;
  /** Share of current use they would have to stop using, 0-100. */
  readonly cutPercent: number;
  readonly steps: readonly TargetStep[];
  readonly unitsCoveredBySteps: number;
  readonly reachable: boolean;
  readonly shortfallUnits: number;
  readonly provenance: Provenance;
  readonly caveats: readonly string[];
}

/**
 * How to get from this bill to that bill.
 *
 * `actions` should be the ranked list the engine already produces, in its own
 * order. It is not re-sorted here: the ranking accounts for slab position and
 * re-ordering it by units would put a change that saves more units above one
 * that saves more money, which is not what was asked for.
 */
export function planToTarget(input: {
  targetBillPkr: number;
  currentBillPkr: number;
  currentUnits: number;
  actions: readonly RankedAction[];
}): TargetPlan {
  const { targetBillPkr, currentBillPkr, currentUnits } = input;

  if (!Number.isFinite(currentUnits) || currentUnits <= 0) {
    throw new RangeError('currentUnits must be a positive finite number');
  }
  if (!Number.isFinite(currentBillPkr) || currentBillPkr <= 0) {
    throw new RangeError('currentBillPkr must be a positive finite number');
  }
  if (!Number.isFinite(targetBillPkr) || targetBillPkr <= 0) {
    throw new RangeError('targetBillPkr must be a positive finite number');
  }

  const allInRate = currentBillPkr / currentUnits;
  const targetUnits = Math.round(targetBillPkr / allInRate);
  const unitsToCut = Math.max(0, Math.round(currentUnits - targetUnits));

  // Walk the ranked list, accumulating, and record what is still missing after
  // each step. That last figure is the one that makes the plan actionable: a
  // list of savings tells you what is available, a running shortfall tells you
  // when you can stop.
  const steps: TargetStep[] = [];
  let covered = 0;
  for (const a of input.actions) {
    if (a.unitsSavedPerMonth <= 0) continue;
    covered += a.unitsSavedPerMonth;
    steps.push({
      label: a.label,
      unitsSavedPerMonth: Math.round(a.unitsSavedPerMonth),
      monthlySavingPkr: Math.round(a.monthlySavingPkr),
      unitsStillNeeded: Math.max(0, Math.round(unitsToCut - covered)),
      costPkr: a.costPkr,
      kind: a.kind,
      crossesBoundaryDownward: a.crossesBoundaryDownward,
    });
    if (covered >= unitsToCut) break;
  }

  const caveats: string[] = [
    'The rate used here is your own bill divided by your own units, so it already includes the ' +
      'taxes and levies we do not model. It is the one figure in this plan taken straight off your ' +
      'paper rather than out of a table.',
    'It is held steady while the units move, which is an approximation. Using fewer units also ' +
      'moves you down the slab table, so the real rate falls a little too. That means the real ' +
      'bill should land at or below this estimate rather than above it.',
    'This is a plan for the units, not a promise about the amount. Fuel price adjustment and ' +
      'surcharges move month to month for reasons that have nothing to do with what you use.',
  ];

  if (unitsToCut === 0) {
    caveats.push('You are already at or under that target on this bill.');
  }
  if (covered < unitsToCut) {
    caveats.push(
      'The changes we can price do not close the whole gap. What is left would have to come from ' +
        'running things less rather than replacing them, and the appliance breakdown shows where ' +
        'the hours actually are.',
    );
  }

  return {
    targetBillPkr,
    currentBillPkr,
    currentUnits: Math.round(currentUnits),
    allInRatePkrPerUnit: allInRate,
    targetUnits,
    unitsToCut,
    cutPercent: Math.round((unitsToCut / currentUnits) * 100),
    steps,
    unitsCoveredBySteps: Math.round(covered),
    reachable: covered >= unitsToCut,
    shortfallUnits: Math.max(0, Math.round(unitsToCut - covered)),
    // Estimated, not derived. The step is measured and the tariff is notified,
    // but holding the all-in rate steady across a change in units is a model.
    provenance: 'estimated',
    caveats,
  };
}
