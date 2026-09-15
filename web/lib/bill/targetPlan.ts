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

/**
 * The gap closed by running something less, when buying things is not enough.
 *
 * WHY THIS EXISTS. The plan used to walk the ranked list, stop when it ran out,
 * and say "the changes we can price do not close the whole gap". For a
 * household whose air conditioner is most of their bill that is the usual
 * outcome - a DC fan and an LED tube are worth 36 units between them against a
 * 160-unit target - and it left the reader with a plan that admitted it did not
 * work and no instruction for the remaining 95 units.
 *
 * The remaining units are hours. The breakdown already knows what each
 * appliance costs and how long it runs, so the number of hours to drop is
 * division, and "run the air conditioner 3.3 fewer hours a day, from 16 down to
 * about 12.7" is a real instruction someone can follow and check. Answering
 * with it is strictly better than declining to answer, and it is still honest
 * about being an estimate.
 */
export interface ClosingStep {
  readonly label: string;
  readonly applianceLabel: string;
  /** Hours a day to come off this appliance. */
  readonly hoursPerDayToDrop: number;
  /** What it would run for afterwards. */
  readonly hoursPerDayAfter: number;
  readonly unitsSavedPerMonth: number;
  readonly monthlySavingPkr: number;
  /**
   * Which basis priced it, because the two lists do not share one.
   *
   * Ranked steps are priced by the tariff engine, which differences two bills.
   * Closing steps are priced at the household's own all-in rate, because that
   * is the rate the TARGET was set in - the whole plan is denominated in it.
   * The all-in rate is the higher of the two, since it carries the taxes, so
   * saying which is which stops a reader wondering why an hour of air
   * conditioning appears to beat a DC fan per unit.
   */
  readonly pricedAt: 'all-in rate';
  readonly unitsStillNeeded: number;
}

export interface ApplianceHours {
  readonly label: string;
  readonly monthlyKwh: number;
  readonly hoursPerDay: number;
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
  /** Hours to drop, when the ranked steps alone do not get there. */
  readonly closingSteps: readonly ClosingStep[];
  readonly reachable: boolean;
  /** What is left after the ranked steps AND the closing steps. */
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
  /**
   * The breakdown's items, for closing the gap the ranked list cannot.
   *
   * Optional: without it the plan behaves as it always did and simply reports
   * the shortfall. With it, the remaining units are converted into hours off
   * the appliances that actually run, which is the instruction the household
   * needed and was not getting.
   */
  appliances?: readonly ApplianceHours[];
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

  /* THE GAP THE RANKED LIST CANNOT CLOSE, turned into hours.

     Walked largest-first, taking as many hours off each appliance as the target
     still needs or the appliance has left, whichever is smaller. Nothing is
     driven below zero hours, and an appliance the household cannot sensibly
     turn off is still listed - the judgement about whether four fewer hours of
     air conditioning is liveable is theirs, not ours, and refusing to do the
     arithmetic does not help them make it. */
  const closingSteps: ClosingStep[] = [];
  let remaining = Math.max(0, unitsToCut - covered);
  if (remaining > 0 && input.appliances?.length) {
    const byUse = [...input.appliances]
      .filter((a) => a.monthlyKwh > 0 && a.hoursPerDay > 0)
      .sort((x, y) => y.monthlyKwh - x.monthlyKwh);

    for (const a of byUse) {
      if (remaining <= 0.5) break;
      // Units this appliance costs per hour a day it runs. Linear in hours,
      // which is what monthlyKwh is: watts x hours x count x days.
      const unitsPerHour = a.monthlyKwh / a.hoursPerDay;
      if (!(unitsPerHour > 0)) continue;
      const hoursNeeded = remaining / unitsPerHour;
      const hoursDropped = Math.min(hoursNeeded, a.hoursPerDay);
      const saved = hoursDropped * unitsPerHour;
      if (saved < 0.5) continue;

      remaining = Math.max(0, remaining - saved);
      const drop = Math.round(hoursDropped * 10) / 10;
      /* "Air conditioner, 1.5 ton inverter" is the breakdown's label and it has
         the variant after a comma, which reads badly mid-sentence: "run the air
         conditioner, 1.5 ton inverter 3.3 fewer hours". The household has one
         air conditioner and knows which one it is. */
      const shortName = a.label.split(',')[0]!.trim().toLowerCase();
      closingSteps.push({
        label:
          `Run the ${shortName} ${drop} fewer hours a day, ` +
          `down from ${Math.round(a.hoursPerDay * 10) / 10} to about ` +
          `${Math.round((a.hoursPerDay - hoursDropped) * 10) / 10}`,
        applianceLabel: a.label,
        hoursPerDayToDrop: drop,
        hoursPerDayAfter: Math.round((a.hoursPerDay - hoursDropped) * 10) / 10,
        unitsSavedPerMonth: Math.round(saved),
        monthlySavingPkr: Math.round(saved * allInRate),
        pricedAt: 'all-in rate',
        unitsStillNeeded: Math.round(remaining),
      });
    }
  }

  const coveredAll = covered + closingSteps.reduce((sum, c) => sum + c.unitsSavedPerMonth, 0);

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
  if (closingSteps.length > 0) {
    caveats.push(
      'The steps that cost money do not close the gap on their own, so the rest is stated as hours ' +
        'off the appliances that actually run. Those hours are arithmetic, not a judgement about ' +
        'whether the household can live with them - that part is theirs.',
    );
    caveats.push(
      'The hour-based steps are priced at your own all-in rate, because that is the rate the target ' +
        'was set in. The steps above them are priced off the tariff, which is the lower of the two ' +
        'because it carries none of the taxes.',
    );
  }
  if (remaining > 0.5) {
    /* Two different shortfalls, and saying the wrong one is worse than saying
       nothing. Without an appliance list we do not know whether the gap is
       closeable - only that the priced changes do not close it. With one, we
       have checked every hour the household runs and it genuinely is not
       enough, which is a different and much stronger statement. */
    caveats.push(
      input.appliances?.length
        ? 'Even running everything on the list to zero does not reach that target. It is below what ' +
            'this household can get to by using less, and the answer is a smaller cut or more solar, ' +
            'not a longer list.'
        : 'The changes we can price do not close the whole gap. What is left would have to come from ' +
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
    closingSteps,
    reachable: coveredAll >= unitsToCut - 0.5,
    shortfallUnits: Math.max(0, Math.round(remaining)),
    // Estimated, not derived. The step is measured and the tariff is notified,
    // but holding the all-in rate steady across a change in units is a model.
    provenance: 'estimated',
    caveats,
  };
}
