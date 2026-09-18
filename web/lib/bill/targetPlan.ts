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
  /** Rupees a month to find. The number the whole plan is answering. */
  readonly gapPkr: number;
  /**
   * The plan itself: three to five things to actually do, best first.
   *
   * This replaces `closingSteps` as the thing to read out. Those were hours and
   * only hours, uncapped, which is how a plan came to tell somebody to run
   * their air conditioner for 3.3 hours a day. See `buildLevers`.
   */
  readonly levers: readonly PlanLever[];
  readonly totalMonthlySavingPkr: number;
  /** What the bill lands at if they do all of it. */
  readonly reachedBillPkr: number;
  readonly reachesTarget: boolean;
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


/* -------------------------------------------------------------------------- */
/* The levers                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * WHY A PLAN IS NO LONGER A LIST OF HOURS.
 *
 * The old plan had exactly one instrument once the priced changes ran out: take
 * hours off whatever is biggest, as many as the target needs. For a household
 * whose air conditioner is most of the bill that produced "run it 10.7 fewer
 * hours a day, down from 14 to about 3.3" - arithmetically correct, and nobody
 * on earth is going to do it. A plan that cannot be followed is not a plan, and
 * quoting one costs the reader their trust in every other figure on the page.
 *
 * Two changes fix it. Hours are capped: no appliance loses more than a third of
 * what it runs, because beyond that the reader stops reading. And hours stop
 * being the only lever, because they never were. Setting the thermostat up,
 * moving the iron out of peak hours, putting the geyser on a timer and swapping
 * the worst fans are all real money, and several of them cost nothing.
 *
 * Every saving below is a MODEL of a behaviour change, so the whole plan is
 * `estimated`. What it must never be is absurd, because an absurd instruction
 * is indistinguishable from a broken tool.
 */

/** Nobody follows a bigger cut than this, so the engine will not print one. */
const MAX_HOURS_CUT_SHARE = 1 / 3;

/**
 * How much an air conditioner's consumption moves per degree of thermostat.
 *
 * Six percent per degree is the standard efficiency rule of thumb and it is
 * what every utility guidance note in the region quotes. It is a rule of thumb
 * rather than a measurement of THEIR unit, which is why the whole plan carries
 * `estimated`.
 */
const AC_PERCENT_PER_DEGREE = 0.06;

/**
 * What we assume the thermostat is set to now.
 *
 * Nobody is asked, and asking would be a question too many. 22 is the common
 * setting in Pakistani homes and 26 is the recommended one, so the step is
 * worth four degrees. Stated in the label so the reader can see the assumption
 * and correct it if their unit is already at 26.
 */
const AC_ASSUMED_SETPOINT_C = 22;
const AC_TARGET_SETPOINT_C = 26;

/** A geyser or pump on a timer, conservatively. */
const TIMER_SAVING_SHARE = 0.2;

/** How much of a shiftable appliance's load can realistically move its hour. */
const SHIFTABLE_SHARE = 0.6;

const isAc = (id: string) => id.startsWith('ac_');
const isFan = (id: string) => id.startsWith('fan_');
const isLight = (id: string) => id.startsWith('light_');
/** Heavy loads whose HOUR is a choice: they run when you decide to run them. */
/**
 * Appliances whose hours are not a choice.
 *
 * A refrigerator's "9 hours" is a duty cycle, not a decision: the compressor
 * runs when the thermostat says so and the door being shut all afternoon does
 * not turn it off. The plan offered "run the refrigerator for 8.5 hours a day
 * instead of 9", which is not an instruction anybody can carry out. These can
 * still be SWAPPED, which is the lever that actually applies to them.
 */
const isAlwaysOn = (id: string) =>
  id === 'fridge' || id === 'freezer' || id === 'dispenser';

const isShiftable = (id: string) =>
  id === 'iron' || id === 'washing_machine' || id === 'water_motor' || id === 'geyser_electric';
/** Things a cheap mechanical timer controls well. */
const isTimerable = (id: string) => id === 'geyser_electric' || id === 'water_motor';

export type LeverKind =
  | 'thermostat'
  | 'hours'
  | 'shift_peak'
  | 'shift_solar'
  | 'swap'
  | 'timer';

export interface PlanLever {
  readonly kind: LeverKind;
  /**
   * Which appliances this lever spends, so the plan cannot spend them twice.
   *
   * "Run the geyser four hours instead of six" and "put the geyser on a timer"
   * are the same units counted twice, and a plan that claims both has quietly
   * inflated its own total. Selection takes at most one lever per appliance.
   */
  readonly claims: readonly string[];
  /** A plain instruction, already in the words the reply should use. */
  readonly label: string;
  readonly labelUr: string;
  readonly unitsSavedPerMonth: number;
  readonly monthlySavingPkr: number;
  /** Set on `swap` only. */
  readonly costPkr?: readonly [number, number];
  readonly paybackMonths?: readonly [number, number];
}

/** One appliance as the planner needs to see it. */
export interface PlanAppliance {
  readonly id: string;
  readonly label: string;
  readonly labelUr: string;
  readonly count: number;
  readonly monthlyKwh: number;
  readonly hoursPerDay: number;
}

/** Everything about the household that changes which levers are available. */
export interface PlanContext {
  /** Peak minus off-peak, per unit. Only a time-of-use meter has one. */
  readonly touShiftValuePkrPerUnit?: number;
  /** Their array, in kW. Midday running is only a lever if there is a roof. */
  readonly solarKwp?: number;
  /** What an exported unit is worth, so midday running can be priced. */
  readonly exportCreditPkrPerUnit?: number;
  /** Their own peak window, so the advice can name an hour. */
  readonly peakWindow?: { readonly start: string; readonly end: string };
}

/** The short name, without the "…, 1.5 ton inverter" tail. */
const shortName = (label: string) => label.split(',')[0]!.trim().toLowerCase();

/** "a, b and c", not "a and b and c", which reads like a machine wrote it. */
function listOf(parts: readonly string[], and: string): string {
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} ${and} ${parts[parts.length - 1]}`;
}
const shortNameUr = (label: string) => label.split('،')[0]!.trim();

/* TWO AIR CONDITIONERS MUST NOT BOTH BE "THE AIR CONDITIONER".
   The short name drops everything after the comma, which reads well in a
   sentence right up until a house has a 1.5 ton and a 1 ton and the plan tells
   them to run "the air conditioner" for two different numbers of hours. Where
   the short name is not unique, the size comes back.

   Module scope because both lever builders name appliances, and a name that
   disambiguated in one list and not the other would be worse than neither. */
let shortCounts = new Map<string, number>();

function countNames(appliances: readonly PlanAppliance[]): void {
  shortCounts = new Map<string, number>();
  for (const a of appliances) {
    const n = shortName(a.label);
    shortCounts.set(n, (shortCounts.get(n) ?? 0) + 1);
  }
}

const nameOf = (a: PlanAppliance) =>
  (shortCounts.get(shortName(a.label)) ?? 0) > 1 ? a.label.toLowerCase() : shortName(a.label);
const nameUrOf = (a: PlanAppliance) =>
  (shortCounts.get(shortName(a.label)) ?? 0) > 1 ? a.labelUr : shortNameUr(a.labelUr);

/**
 * Build every lever this household actually has, priced, best first.
 *
 * Nothing is selected here and nothing is capped against the target: this is
 * the menu. `planToTarget` takes from it until the gap closes.
 */
function buildLevers(
  appliances: readonly PlanAppliance[],
  allInRate: number,
  ctx: PlanContext,
): { fixed: PlanLever[]; acResidual: number } {
  const out: PlanLever[] = [];
  const rs = (units: number) => Math.round(units * allInRate);
  countNames(appliances);


  /* 1. THERMOSTAT. The largest free saving in any house with an air
        conditioner, and the one nobody thinks of as a saving at all. */
  const acs = appliances.filter((a) => isAc(a.id) && a.monthlyKwh > 0);
  /* How much of an air conditioner survives the thermostat step.
     Turning it up and running it fewer hours are BOTH worth doing and they are
     not the same units twice, but they do not simply add either: an hour you
     no longer run is an hour at the new, cheaper setting. So the thermostat is
     applied first and the hours lever is priced on what is left. Adding them
     would overstate a big air-conditioned house by about eight points. */
  let acResidual = 1;
  if (acs.length > 0) {
    const acKwh = acs.reduce((s, a) => s + a.monthlyKwh, 0);
    const degrees = AC_TARGET_SETPOINT_C - AC_ASSUMED_SETPOINT_C;
    const share = Math.min(0.3, degrees * AC_PERCENT_PER_DEGREE);
    const saved = acKwh * share;
    if (saved >= 1) {
      acResidual = 1 - share;
      const many = acs.reduce((s, a) => s + a.count, 0) > 1;
      out.push({
        kind: 'thermostat',
        // Blocks nothing: `acResidual` is how the overlap is handled.
        claims: [],
        label:
          `Set ${many ? 'all your air conditioners' : 'the air conditioner'} to ` +
          `${AC_TARGET_SETPOINT_C}°C and run a fan with ${many ? 'them' : 'it'}. ` +
          `Most homes sit near ${AC_ASSUMED_SETPOINT_C}°C, and every degree up is worth about six percent`,
        labelUr:
          `${many ? 'اپنے سب AC' : 'AC'} کو ${AC_TARGET_SETPOINT_C}°C پر رکھیں اور ساتھ پنکھا چلائیں۔ ` +
          `زیادہ تر گھروں میں یہ ${AC_ASSUMED_SETPOINT_C}°C کے قریب ہوتا ہے، اور ہر ڈگری اوپر تقریباً چھ فیصد کی بچت ہے`,
        unitsSavedPerMonth: Math.round(saved),
        monthlySavingPkr: rs(saved),
      });
    }
  }

  /* 3. MOVING THE HOUR RATHER THAN CUTTING IT.

        On a time-of-use meter this is money without giving anything up: the
        same units at the off-peak rate. It saves no units at all, which is why
        it is priced on the rate gap and not on `allInRate`. */
  const shiftable = appliances.filter((a) => isShiftable(a.id) && a.monthlyKwh > 0);
  const shiftableKwh = shiftable.reduce((s, a) => s + a.monthlyKwh, 0) * SHIFTABLE_SHARE;
  if (ctx.touShiftValuePkrPerUnit && ctx.touShiftValuePkrPerUnit > 0 && shiftableKwh >= 1) {
    const names = listOf(shiftable.map((a) => shortName(a.label)), 'and');
    /* "late at night instead of the evening" is not an instruction, it is a
       mood. The window is published and we have it, so it gets named. */
    const w = ctx.peakWindow;
    const when = w ? `before ${w.start} or after ${w.end}` : 'late at night';
    const insteadOf = w ? `between ${w.start} and ${w.end}` : 'in the evening';
    out.push({
      kind: 'shift_peak',
      /* The two shift levers move the same load to two different times, so
         only one of them can be followed. Taking both told a household to run
         the washing machine at midday AND late at night, and counted the
         saving twice. They share a claim so `claims` picks one.
         Cutting hours on those appliances is still allowed alongside: moving
         the wash and doing less washing are different things. */
      claims: ['__shiftable'],
      label:
        `Run the ${names} ${when}, not ${insteadOf}. ` +
        `Same units, cheaper rate, so you give up nothing`,
      labelUr:
        `${shiftable.map((a) => shortNameUr(a.labelUr)).join(' اور ')} شام کے بجائے رات دیر سے چلائیں۔ ` +
        `اس سے وہی units سستے ریٹ پر آ جاتے ہیں، اور آپ کو کچھ چھوڑنا نہیں پڑتا`,
      // No units are saved. The saving is the gap between the two rates.
      unitsSavedPerMonth: 0,
      monthlySavingPkr: Math.round(shiftableKwh * ctx.touShiftValuePkrPerUnit),
    });
  }

  /* 4. THE SAME MOVE FOR A HOUSE WITH PANELS. A unit run at midday is a unit
        the roof covers instead of one sold back at a third of the price. */
  const exportCredit = ctx.exportCreditPkrPerUnit ?? 0;
  if ((ctx.solarKwp ?? 0) > 0 && shiftableKwh >= 1 && allInRate > exportCredit) {
    out.push({
      kind: 'shift_solar',
      claims: ['__shiftable'],
      label:
        `Run the ${listOf(shiftable.map((a) => shortName(a.label)), 'and')} in the middle of the day ` +
        `while your panels are making power, instead of after dark`,
      labelUr:
        `${listOf(shiftable.map((a) => shortNameUr(a.labelUr)), 'اور')} اندھیرے کے بعد کے بجائے ` +
        `دوپہر میں چلائیں، جب آپ کے پینل بجلی بنا رہے ہوتے ہیں`,
      unitsSavedPerMonth: 0,
      monthlySavingPkr: Math.round(shiftableKwh * (allInRate - exportCredit)),
    });
  }

  /* 5. TIMERS. A geyser that heats all night is the cheapest fix in the house. */
  for (const a of appliances) {
    if (!isTimerable(a.id) || a.monthlyKwh <= 0) continue;
    const saved = a.monthlyKwh * TIMER_SAVING_SHARE;
    if (saved < 1) continue;
    out.push({
      kind: 'timer',
      claims: [a.id],
      label:
        a.id === 'geyser_electric'
          ? `Put the ${nameOf(a)} on a timer so it is not heating all day`
          : `Put the ${nameOf(a)} on a timer so it is not running all day`,
      labelUr: `${nameUrOf(a)} پر ٹائمر لگا دیں تاکہ وہ سارا دن نہ چلے`,
      unitsSavedPerMonth: Math.round(saved),
      monthlySavingPkr: rs(saved),
    });
  }

  return { fixed: out, acResidual };
}

/**
 * Hours off the appliances, sized to what is still missing.
 *
 * THE BUG THIS REPLACES. Every hours lever used to take its maximum, a third
 * off whatever it touched, whether or not a third was needed. Against a
 * Rs 8,233 gap the plan came back with Rs 15,166 of savings, told the reader
 * their Rs 23,233 bill would land at Rs 8,067, and opened by asking them to run
 * their air conditioner for 12.7 hours instead of 19. Two of those three are
 * simply false and the third is an instruction nobody follows.
 *
 * So the cut is derived from the shortfall rather than from a constant. What is
 * still needed is spread across the appliances that actually run, in proportion
 * to what each one uses, and each one is capped so no single appliance carries
 * the whole plan. A small gap now produces "19 hours instead of 20" rather than
 * a third off the biggest thing in the house.
 */
function hoursLevers(
  appliances: readonly PlanAppliance[],
  allInRate: number,
  needPkr: number,
  acResidual: number,
  taken: ReadonlySet<string>,
): PlanLever[] {
  if (needPkr <= 0) return [];

  const movable = appliances
    .filter(
      (a) => a.hoursPerDay > 0 && a.monthlyKwh > 0 && !taken.has(a.id) && !isAlwaysOn(a.id),
    )
    .map((a) => {
      // An air conditioner is priced on what the thermostat step left behind.
      const effectiveKwh = a.monthlyKwh * (isAc(a.id) ? acResidual : 1);
      return {
        a,
        effectiveKwh,
        unitsPerHour: effectiveKwh / a.hoursPerDay,
        // The most this one appliance may ever give up.
        capPkr: effectiveKwh * MAX_HOURS_CUT_SHARE * allInRate,
      };
    })
    .filter((m) => m.unitsPerHour > 0)
    .sort((x, y) => y.effectiveKwh - x.effectiveKwh);

  const available = movable.reduce((sum, m) => sum + m.capPkr, 0);
  if (available <= 0) return [];

  /* Everybody gives up the same PROPORTION of what they can, which is what
     spreads the plan. Taking it greedily from the biggest first is what
     produced one huge cut and nothing else. */
  const share = Math.min(1, needPkr / available);

  const out: PlanLever[] = [];
  for (const m of movable) {
    const wantPkr = m.capPkr * share;
    // Half an hour is the smallest instruction worth giving somebody.
    const dropHours = Math.round((wantPkr / allInRate / m.unitsPerHour) * 2) / 2;
    if (dropHours < 0.5) continue;
    const saved = dropHours * m.unitsPerHour;
    const before = Math.round(m.a.hoursPerDay * 10) / 10;
    const after = Math.round((m.a.hoursPerDay - dropHours) * 10) / 10;
    if (after >= before) continue;
    out.push({
      kind: 'hours',
      claims: [m.a.id],
      label: `Run the ${nameOf(m.a)} for ${after} hours a day instead of ${before}`,
      labelUr: `${nameUrOf(m.a)} کو ${before} کے بجائے ${after} گھنٹے چلائیں`,
      unitsSavedPerMonth: Math.round(saved),
      monthlySavingPkr: Math.round(saved * allInRate),
    });
  }
  return out;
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
  /**
   * The appliances again, with everything the LEVERS need.
   *
   * `appliances` above is the old narrow shape and still drives `closingSteps`.
   * The levers need the id (to know an air conditioner from a geyser), the
   * count and the Urdu label, so they take their own list. Both come from the
   * same breakdown; nothing can disagree.
   */
  planAppliances?: readonly PlanAppliance[];
  /** Meter type, roof and export rate: which levers exist at all. */
  context?: PlanContext;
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

  /* THE PLAN THE READER ACTUALLY GETS.

     Built in rupees rather than units, because two of the levers save money
     without saving a single unit: moving the iron off peak, and running it at
     midday under your own panels. A plan denominated in units cannot see
     either of them, which is why the old one could only ever say "run it
     less". */
  const gapPkr = Math.max(0, Math.round(currentBillPkr - targetBillPkr));
  const built = buildLevers(input.planAppliances ?? [], allInRate, input.context ?? {});
  const menu = built.fixed;

  /* Swaps come from the ranked list, which already prices them against the
     real slab position and carries the real upgrade costs. Only the ones that
     cost money: its free step is "run your biggest thing an hour less", which
     is the same lever as `hours` above and would be counted twice. */
  for (const a of input.actions) {
    if (a.kind === 'free' || a.unitsSavedPerMonth <= 0 || !a.costPkr) continue;
    menu.push({
      kind: 'swap',
      /* An upgrade changes what the appliance draws; cutting its hours as well
         would price the same units twice over. `applianceId`, never `id`: the
         action id is the action's own identity and matches no appliance. */
      claims: a.applianceId ? [a.applianceId] : [],
      label: a.label,
      labelUr: a.labelUr,
      unitsSavedPerMonth: Math.round(a.unitsSavedPerMonth),
      monthlySavingPkr: Math.round(a.monthlySavingPkr),
      costPkr: a.costPkr,
      ...(a.paybackMonths ? { paybackMonths: a.paybackMonths } : {}),
    });
  }
  /* FREE THINGS FIRST, then the ones that cost money.

     Sorting the whole menu by rupees put "replace both air conditioners, about
     Rs 340,000" at the top of a plan whose entire purpose was to find Rs 23,000
     a month. Somebody asking how to get their bill down is not in the market
     for a 340,000 rupee answer as step one. Within each group the biggest
     saving still leads. */
  const isFree = (l: PlanLever) => l.kind !== 'swap';
  menu.sort((x, y) => {
    if (isFree(x) !== isFree(y)) return isFree(x) ? -1 : 1;
    return y.monthlySavingPkr - x.monthlySavingPkr;
  });

  /* STOP AT THE TARGET. Do not sail past it.

     Asked to reach Rs 15,000 from Rs 23,233, a gap of Rs 8,233, this returned
     Rs 15,166 of savings and announced the bill would land at Rs 8,067. It did
     that because it kept taking levers until it had three of them whether or
     not the gap had already closed, and because every hours lever took its
     maximum rather than what was needed. Somebody who asks to get to 15,000 is
     telling you where to stop. */
  const levers: PlanLever[] = [];
  const spent = new Set<string>();
  let thermostatTaken = false;
  let found = 0;
  /* Measured against what is STILL MISSING, not against the whole gap.
     Against the whole gap, a Rs 978 fan swap looked reasonable next to a
     Rs 8,233 target and was waved through to cover the last Rs 5. Some
     overshoot is unavoidable, since a DC fan cannot be bought by halves; what
     is avoidable is buying one to close a gap that is already closed. */
  const OVERSHOOT_TOLERANCE = 1.5;

  for (const lever of menu) {
    if (levers.length >= 5 || found >= gapPkr) break;
    if (lever.monthlySavingPkr <= 0) continue;
    /* Skip a lever that would carry them well past the target, IF the hours
       can still finish the job. `hoursLevers` sizes itself to whatever is
       left, so it can land on the number where a fixed step cannot. */
    const stillMissing = gapPkr - found;
    const canFillWithHours = (input.planAppliances ?? []).some(
      (a) => a.hoursPerDay > 0 && a.monthlyKwh > 0 && !spent.has(a.id) && !isAlwaysOn(a.id),
    );
    if (lever.monthlySavingPkr > stillMissing * OVERSHOOT_TOLERANCE && canFillWithHours) continue;
    // One lever per appliance. See `claims`.
    if (lever.claims.some((id) => spent.has(id))) continue;
    /* A swap and the thermostat cannot both be counted on the same unit.
       The swap's saving is priced on the air conditioner running as it runs
       today; once the thermostat step has already taken a quarter of that, the
       swap is being paid for the same units a second time. Hours are different
       and are handled by `acResidual`, which prices them on what is left. */
    if (lever.kind === 'swap' && thermostatTaken && lever.claims.some(isAc)) continue;
    levers.push(lever);
    for (const id of lever.claims) spent.add(id);
    if (lever.kind === 'thermostat') thermostatTaken = true;
    found += lever.monthlySavingPkr;
  }

  /* Whatever the fixed levers could not cover comes off the hours, sized to
     the shortfall and spread across everything that runs. This is what turns
     "run the air conditioner for 12.7 hours instead of 19" into a couple of
     hours off several things, which is a plan somebody might actually do. */
  if (found < gapPkr && levers.length < 5) {
    for (const lever of hoursLevers(
      input.planAppliances ?? [],
      allInRate,
      gapPkr - found,
      built.acResidual,
      spent,
    )) {
      if (levers.length >= 5) break;
      levers.push(lever);
      found += lever.monthlySavingPkr;
    }
  }

  const totalMonthlySavingPkr = Math.round(found);
  const reachedBillPkr = Math.max(0, Math.round(currentBillPkr - totalMonthlySavingPkr));

  /* ONE LINE, AND ONLY WHEN IT CHANGES THE ANSWER.

     There were five of these, and every reply carried all of them: the rate
     basis, the slab drift, fuel price adjustment, the hour-pricing basis, the
     shortfall. Together they were longer than the plan and they were identical
     every time, so the reader learned to skip the end of every answer - which
     is exactly where the plan's own limits were written. A caveat nobody reads
     protects nobody.

     What survives is the one fact that changes what they should DO: whether
     the plan actually gets there. */
  const caveats: string[] = [];

  if (unitsToCut === 0) {
    caveats.push('You are already at or under that target on this bill.');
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
    gapPkr,
    levers,
    totalMonthlySavingPkr,
    reachedBillPkr,
    /* Close enough IS there. Landing at Rs 15,005 against a Rs 15,000 target
       is reaching it, and a plan that opens by apologising for five rupees has
       misread what the number was for. Two percent, or fifty rupees, whichever
       is larger. */
    reachesTarget:
      totalMonthlySavingPkr >= gapPkr - Math.max(50, gapPkr * 0.02),
    reachable: coveredAll >= unitsToCut - 0.5,
    shortfallUnits: Math.max(0, Math.round(remaining)),
    // Estimated, not derived. The step is measured and the tariff is notified,
    // but holding the all-in rate steady across a change in units is a model.
    provenance: 'estimated',
    caveats,
  };
}
