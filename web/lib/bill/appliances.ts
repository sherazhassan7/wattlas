import { DEFAULT_SUMMER_WEIGHT, type Monthly } from '../solar/types';
import { computeTariffCharges, savingFromReducingUnits, touSplit } from './rateEngine';
import type { ConsumerStatus, MeterType, Provenance, Tariff } from './types';

/**
 * Phase 4: where the units go, and what changing behaviour is worth.
 *
 * THE THING THIS MODULE EXISTS TO GET RIGHT:
 * every action is priced with `savingFromReducingUnits`, which differences two
 * bills. Multiplying kWh saved by a band rate is wrong under the settled
 * repricing interpretation, because dropping below a boundary reprices the
 * WHOLE month. An action that takes a household from 210 to 199 units is worth
 * far more than eleven units at Rs 33.10, and an action that takes them from
 * 260 to 240 is worth exactly twenty units at Rs 33.10. Only differencing gets
 * both right.
 *
 * DATA NOTE: wattages come from `appliance-wattages.json`, where sourcing is
 * now MIXED and each entry says which it is. Ceiling fans are SOURCED from
 * NEECA's notified fan standard; air conditioners are DERIVED from cooling
 * capacity and an assumed EER; everything else is still a PLACEHOLDER. Outputs
 * stay `estimated` overall, because a breakdown is only as good as its weakest
 * entry - but a household that reads a nameplate can override the assumption
 * per appliance, and that figure is labelled `measured`.
 */

/**
 * What the number the user types actually means.
 *
 * 'count' appliances all run: six bulbs is six bulbs' worth of electricity.
 * 'simultaneous' appliances do not. A house with six air conditioners that runs
 * two at a time uses two air conditioners' worth. Asking "how many do you have"
 * for those overstated the estimate threefold, and the user had no way to tell
 * which answer the form wanted.
 *
 * The arithmetic is identical either way. Only the question changes.
 */
export type UsageModel = 'simultaneous' | 'count';

export interface ApplianceSpec {
  readonly id: string;
  readonly label: string;
  readonly labelUr: string;
  readonly watts: number;
  readonly typicalHoursPerDay: number;
  readonly season: 'summer' | 'winter' | 'all';
  readonly usageModel: UsageModel;
}

export interface Upgrade {
  readonly from: string;
  readonly to: string;
  readonly costPkr: readonly [number, number];
  readonly label: string;
  readonly labelUr: string;
}

export interface ApplianceCount {
  readonly id: string;
  readonly count: number;
  /** Override the typical figure when the user tells us how long they run it. */
  readonly hoursPerDay?: number;
  /**
   * Rated input power off the nameplate, in watts.
   *
   * Every split air conditioner prints this, and one real number beats any
   * assumption we could make. The derived AC figures in the data file are only
   * as good as the EER assumed for them; this replaces the assumption with the
   * unit in front of the user.
   */
  readonly watts?: number;
}

export interface ApplianceUse {
  readonly id: string;
  readonly label: string;
  readonly labelUr: string;
  readonly count: number;
  readonly hoursPerDay: number;
  /** The wattage actually used: the nameplate figure if given, else the spec. */
  readonly watts: number;
  /** 'measured' only when the household read it off their own nameplate. */
  readonly wattsProvenance: Provenance;
  /** Already seasonally weighted. Zero when the appliance is out of season. */
  readonly monthlyKwh: number;
  readonly shareOfEstimate: number;
  /**
   * Share of the units actually billed, or null when we were not told them.
   *
   * Distinct from `shareOfEstimate`, which is a share of what the inventory
   * adds up to. The household asks "how much of MY BILL is the fans", and the
   * honest answer divides by the bill rather than by our own total. Provided
   * here so nothing downstream has to divide two numbers itself: a figure the
   * engine did not produce is a figure that cannot be checked.
   */
  readonly shareOfActual: number | null;
  readonly usageModel: UsageModel;
  readonly season: ApplianceSpec['season'];
  /** 0 to 1. Zero means this appliance does not run in the billed month. */
  readonly seasonFactor: number;
}

export interface Breakdown {
  readonly items: readonly ApplianceUse[];
  readonly estimatedMonthlyKwh: number;
  /** The user's actual metered units, if they gave them. */
  readonly actualMonthlyUnits: number | null;
  /**
   * estimate / actual. Away from 1.0 means the inventory or the hours are
   * wrong. The Phase 4 gate is within roughly 20 percent.
   */
  readonly coverageRatio: number | null;
  /**
   * The same ratio the two ways a sentence actually puts it: "covering 38 per
   * cent of what you used" and "running 25 per cent high". Both are here
   * because the assistant was computing them itself and having the replies
   * discarded as invented figures - see the note on the return statement.
   */
  /** Running total of the top k items, and everything below them. See the return statement. */
  readonly cumulativeTopKKwh: readonly number[];
  readonly remainderAfterTopKKwh: readonly number[];
  /** Top-k subtotal measured against the bill's units rather than the model's. */
  readonly unitsBeyondTopKVsActual: readonly number[] | null;
  readonly coveragePercent: number | null;
  readonly overOrUnderPercent: number | null;
  /** Metered units the appliance list does not explain. Negative if it over-explains. */
  readonly unitsUnaccountedFor: number | null;
  /** Units this household's own panels supplied. Zero without solar. */
  readonly solarSelfConsumedKwh: number;
  /**
   * Metered units plus the solar offset - what the household actually used.
   *
   * Every ratio in this object is against this figure, not against the bill.
   * Without solar they are the same number.
   */
  readonly unitsUsedIncludingSolar: number | null;
  readonly provenance: Provenance;
  readonly caveats: readonly string[];
  /** The same caveats in Urdu, entry for entry. */
  readonly caveatsUr: readonly string[];
}

export type ActionKind = 'free' | 'cheap' | 'investment';

export interface RankedAction {
  readonly id: string;
  /**
   * The appliance this action spends, where there is one.
   *
   * The action `id` is the ACTION's identity - "upgrade_ac_1_5ton_ac_1_5ton_
   * inverter" - and anything trying to work out which appliance that touches
   * has to parse it. The target plan tried, silently failed, and offered to
   * replace an air conditioner AND cut its hours in the same plan, pricing the
   * same units twice. So the appliance says who it is.
   */
  readonly applianceId?: string;
  readonly kind: ActionKind;
  readonly label: string;
  /**
   * The same action in Urdu.
   *
   * Written here beside the English rather than in a dictionary, for the same
   * reason `ApplianceSpec.labelUr` is: the sentence is assembled from figures
   * this function has and a dictionary does not - which appliance is biggest,
   * how many of them there are. A translator handed "Run your {x} one hour
   * less" and nothing else cannot know that {x} needs to be a different
   * grammatical form in Urdu.
   */
  readonly labelUr: string;
  readonly unitsSavedPerMonth: number;
  readonly monthlySavingPkr: number;
  readonly costPkr: readonly [number, number] | null;
  readonly paybackMonths: readonly [number, number] | null;
  /** True when this action alone drops the household below a slab boundary. */
  readonly crossesBoundaryDownward: boolean;
  readonly provenance: Provenance;
}

const DAYS = 30;

export function monthlyKwh(watts: number, hoursPerDay: number, count: number): number {
  return (watts * hoursPerDay * count * DAYS) / 1000;
}

/**
 * How much of an appliance's year typically lands in the billed month.
 *
 * NO LONGER SCALES THE BREAKDOWN. `buildBreakdown` counts every appliance the
 * household listed in full, because listing one and typing its hours is a
 * deliberate statement that they run it and a national season curve is not
 * entitled to overrule it. See the note there.
 *
 * Every entry in `appliance-wattages.json` has carried a `season` field from the
 * start and nothing read it, so a 2 kW water geyser was being added to a June
 * bill and a ceiling fan to a January one. Both are large enough to wreck the
 * coverage check on their own.
 *
 * The weights are DEFAULT_SUMMER_WEIGHT, the same blend the solar load profiles
 * use, so the two halves of the product cannot drift apart on what counts as
 * summer. Shoulder months come out at 0.5 rather than being forced into one
 * bucket. The national default is wrong for Karachi, where March is already
 * hot; that is a property of the constant, and fixing it there fixes it here.
 */
export function seasonFactor(
  season: ApplianceSpec['season'],
  billMonth: number,
  summerWeight: Monthly = DEFAULT_SUMMER_WEIGHT,
): number {
  if (!Number.isInteger(billMonth) || billMonth < 1 || billMonth > 12) {
    throw new RangeError(`billMonth must be 1-12, received ${billMonth}`);
  }
  const w = summerWeight[billMonth - 1];
  if (season === 'summer') return w;
  if (season === 'winter') return 1 - w;
  return 1;
}

export interface BreakdownOptions {
  /** 1-12. Printed on every bill as BILL MONTH, so the user can read it off. */
  readonly billMonth: number;
  readonly summerWeight?: Monthly;
  /**
   * Units this household's own panels supplied to it this month.
   *
   * THE COMPARISON THIS FIXES. Everything below used to measure the appliance
   * list against the units printed on the bill. For a household with solar
   * those are different quantities: the bill records what the GRID had to
   * supply after the roof supplied what it could. A house using 1,200 units
   * with a 5 kW system may be billed for 600, and this function would report
   * that the list "adds up to 1,200 but your bill says 600" and tell them to
   * distrust their own answers - when the list was right and the comparison
   * was wrong.
   *
   * So the inventory is measured against `actualMonthlyUnits + this`, which is
   * what the household actually used. Zero or absent for the great majority
   * who have no panels, where the two quantities are the same thing and none of
   * this changes a number.
   *
   * See lib/solar/existingOffset.ts, which computes it from the hour-by-hour
   * overlap of their load and their generation rather than from a flat share.
   */
  readonly solarSelfConsumedKwh?: number;
}

export function buildBreakdown(
  inventory: readonly ApplianceCount[],
  specs: readonly ApplianceSpec[],
  actualMonthlyUnits: number | null,
  options: BreakdownOptions,
): Breakdown {
  const byId = new Map(specs.map((s) => [s.id, s]));
  const items: ApplianceUse[] = [];

  /* What the household actually used, panels included. Every ratio below is
     against this rather than against the meter; for a house with no solar the
     two are identical and nothing changes. */
  const solarSelfConsumed = Math.max(0, options.solarSelfConsumedKwh ?? 0);
  const usedUnits =
    actualMonthlyUnits !== null && actualMonthlyUnits > 0
      ? actualMonthlyUnits + solarSelfConsumed
      : null;

  for (const entry of inventory) {
    const spec = byId.get(entry.id);
    if (!spec || entry.count <= 0) continue;
    const hours = entry.hoursPerDay ?? spec.typicalHoursPerDay;
    // A nameplate reading beats every assumption in the data file, so it wins
    // outright rather than being averaged with one. Guarded because a stray
    // zero or a negative would silently zero the appliance out.
    const nameplate =
      entry.watts !== undefined && Number.isFinite(entry.watts) && entry.watts > 0
        ? entry.watts
        : null;
    const watts = nameplate ?? spec.watts;
    /* THE HOUSEHOLD TOLD US THEY RUN IT, SO WE COUNT IT.

       `season` used to scale this, and at 0 it deleted the appliance from its
       own bill. That was defensible when the form did not ask for hours and
       the list was a guess we were sanity-checking. It is not defensible now,
       because adding an appliance and typing its hours is a deliberate act and
       the answer to "do you run this" is already on the screen.

       And the weighting was wrong on both ends. Hot water in Gilgit in July is
       ordinary. So is an air conditioner in Karachi in January. A national
       summer curve cannot know which house it is looking at, and when it
       guessed wrong it did not merely understate the appliance, it removed it,
       and then reported the reader's own list as not adding up.

       `season` survives in the data as what a thing is usually FOR, which is
       what picks the sensible default hours, and on the air conditioner it is
       what separates the cooling row from the heating one. It no longer
       decides whether something exists. */
    const factor = 1;
    items.push({
      id: spec.id,
      label: spec.label,
      labelUr: spec.labelUr,
      count: entry.count,
      hoursPerDay: hours,
      watts,
      wattsProvenance: nameplate === null ? 'estimated' : 'measured',
      monthlyKwh: monthlyKwh(watts, hours, entry.count) * factor,
      shareOfEstimate: 0,
      shareOfActual:
        usedUnits !== null ? (monthlyKwh(watts, hours, entry.count) * factor) / usedUnits : null,
      usageModel: spec.usageModel,
      season: spec.season,
      seasonFactor: factor,
    });
  }

  const total = items.reduce((s, i) => s + i.monthlyKwh, 0);
  const withShare = items
    .map((i) => ({ ...i, shareOfEstimate: total > 0 ? i.monthlyKwh / total : 0 }))
    .sort((a, b) => b.monthlyKwh - a.monthlyKwh);

  const caveats = [
    'Every appliance figure is an estimate from typical power ratings, not a measurement of your ' +
      'own appliances. Two fans of the same size can differ by a third.',
  ];
  const caveatsUr = [
    'ہر چیز کا ہندسہ عام پاور ریٹنگ سے لگایا گیا اندازہ ہے، آپ کی اپنی چیزوں کی پیمائش نہیں۔ ایک ہی ' +
      'سائز کے دو پنکھوں میں ایک تہائی تک فرق ہو سکتا ہے۔',
  ];

  const coverage = usedUnits !== null ? total / usedUnits : null;

  /* Said before the coverage warning, and often instead of it. Without this the
     household reads "adds up to 1,200 but your bill says 600" and concludes the
     tool is broken, when the gap IS their solar and is the whole reason they
     bought it. */
  if (solarSelfConsumed > 0 && actualMonthlyUnits !== null) {
    caveats.push(
      `Your panels supplied about ${Math.round(solarSelfConsumed)} of these units to the house, ` +
        `so the meter only recorded ${actualMonthlyUnits}. The list below is everything you used, ` +
        'not everything you were billed for, and that is why it adds up to more than your bill.',
    );
    caveatsUr.push(
      `ان میں سے تقریباً ${Math.round(solarSelfConsumed)} units آپ کے پینلوں نے گھر کو دیے، اس لیے میٹر ` +
        `نے صرف ${actualMonthlyUnits} گنے۔ نیچے کی فہرست وہ سب ہے جو آپ نے استعمال کیا، وہ نہیں جس کا ` +
        'بل آیا، اور اسی لیے یہ آپ کے بل سے زیادہ بنتی ہے۔',
    );
  }

  if (coverage !== null && (coverage < 0.7 || coverage > 1.3)) {
    caveats.push(
      `This adds up to ${Math.round(total)} units against the ${Math.round(usedUnits!)} you used` +
        (solarSelfConsumed > 0 ? ' once your solar is counted' : '') +
        '. Something is missing from the list, or an appliance runs for different hours than ' +
        'assumed. Trust your bill, not this breakdown.',
    );
    caveatsUr.push(
      `یہ ${Math.round(total)} units بنتے ہیں جبکہ آپ نے ${Math.round(usedUnits!)} استعمال کیے` +
        (solarSelfConsumed > 0 ? '، سولر گننے کے بعد' : '') +
        '۔ یا تو فہرست میں سے کچھ رہ گیا ہے، یا کوئی چیز فرض کیے گئے گھنٹوں سے مختلف چل رہی ہے۔ اپنے ' +
        'بل پر بھروسا کریں، اس تفصیل پر نہیں۔',
    );
  }

  return {
    items: withShare,
    estimatedMonthlyKwh: total,
    actualMonthlyUnits,
    coverageRatio: coverage,
    /* Stated, not left to be worked out.
       The gap between the modelled total and the bill is the first thing any
       reader asks about, so the assistant reached for it every time - and,
       having no tool that returned it, computed it in its head. The guard threw
       those replies away as invented figures, correctly, and the household got
       a stonewall on the most natural question about their own appliances. Both
       forms are here because both get written: "covering 38 per cent of what
       you used" and "running 25 per cent high" are the same fact and a reply
       may reasonably use either. */
    /* Running totals down the ranked list, and what is left after each.
       These exist because the model kept needing a subtotal and, having none,
       kept adding the per-appliance figures in its head - "your two computers,
       iron, television and lights together account for 57 units". The guard
       cannot trace a figure the model computed, so it discarded reply after
       reply, and the household saw a stonewall on the most natural question
       about their own appliances.

       Grouping is what a person does when reading a list of thirteen things,
       so it is the engine's job to have grouped it. Linear, not every possible
       subset: `cumulative[k]` is the top k items and `remainderAfter[k]` is
       everything below them, which between them cover "the top three are most
       of it" and "the rest is small change". Any other grouping is still
       arithmetic and still correctly refused.

       Note these are kWh, which add. That is why summing them is safe in a way
       that multiplying a monthly figure by twelve is not: the slab a household
       sits in moves across the year, so annual money is not monthly money times
       twelve, and the guard must keep refusing that. */
    cumulativeTopKKwh: withShare.map((_, k) =>
      Math.round(withShare.slice(0, k + 1).reduce((sum, i) => sum + i.monthlyKwh, 0)),
    ),
    remainderAfterTopKKwh: withShare.map((_, k) =>
      Math.round(withShare.slice(k + 1).reduce((sum, i) => sum + i.monthlyKwh, 0)),
    ),
    /* The same remainder measured against the BILL rather than against the
       model. "The top five are 282 of your 451 units, leaving 169" is the
       sentence people write, and 169 is actual minus a modelled subtotal -
       two different lists, which the general subtotal rule deliberately will
       not add across. Providing it is cheaper and safer than loosening that. */
    unitsBeyondTopKVsActual:
      usedUnits !== null
        ? withShare.map((_, k) =>
            Math.round(
              usedUnits - withShare.slice(0, k + 1).reduce((sum, i) => sum + i.monthlyKwh, 0),
            ),
          )
        : null,
    coveragePercent: coverage === null ? null : Math.round(coverage * 100),
    overOrUnderPercent: coverage === null ? null : Math.round((coverage - 1) * 100),
    unitsUnaccountedFor: usedUnits !== null ? Math.round(usedUnits - total) : null,
    /** What the panels took off the meter, or zero. Quotable by the assistant. */
    solarSelfConsumedKwh: Math.round(solarSelfConsumed),
    /** Metered units plus the solar offset: what the inventory is measured against. */
    unitsUsedIncludingSolar: usedUnits === null ? null : Math.round(usedUnits),
    provenance: 'estimated',
    caveats,
    caveatsUr,
  };
}

export interface ActionContext {
  readonly monthlyUnits: number;
  readonly status: ConsumerStatus;
  readonly sanctionedLoadKw: number;
  readonly tariff: Tariff;
  /**
   * Derived from the meter, not asked separately. The bill answers it: two
   * meter registers and an A-1b tariff code mean a time-of-use connection.
   */
  readonly meterType?: MeterType;
  readonly offPeakUnits?: number;
  readonly peakUnits?: number;
  readonly mdiKw?: number;
  /** @deprecated Derived from `meterType`. Kept so old callers still compile. */
  readonly hasTouMeter?: boolean;
}

const isTou = (ctx: ActionContext) => ctx.meterType === 'tou';

function priceAction(ctx: ActionContext, unitsSaved: number): {
  saving: number;
  crosses: boolean;
} {
  const units = Math.max(1, Math.round(unitsSaved));
  const input = {
    units: Math.round(ctx.monthlyUnits),
    status: ctx.status,
    sanctionedLoadKw: ctx.sanctionedLoadKw,
    tariff: ctx.tariff,
    ...(isTou(ctx)
      ? {
          meterType: 'tou' as const,
          offPeakUnits: Math.round(ctx.offPeakUnits ?? 0),
          peakUnits: Math.round(ctx.peakUnits ?? 0),
          ...(ctx.mdiKw !== undefined ? { mdiKw: ctx.mdiKw } : {}),
        }
      : {}),
  };
  const saving = savingFromReducingUnits(input, units);
  if (isTou(ctx)) {
    // No bands, so nothing to cross. The saving is the household's own blended
    // rate, already computed above.
    return { saving, crosses: false };
  }
  const before = computeTariffCharges(input);
  const after = computeTariffCharges({ ...input, units: Math.max(0, input.units - units) });
  return {
    saving,
    // A time-of-use household has no bands, so nothing can cross one. Guarded
    // rather than compared, because `null < null` is false in a way that reads
    // like an answer.
    crosses:
      before.bandIndex !== null && after.bandIndex !== null
        ? after.bandIndex < before.bandIndex || after.statusApplied !== before.statusApplied
        : false,
  };
}

/**
 * Actions ranked by rupees saved per month.
 *
 * The TOU gate: no time-shifting advice unless the household actually has a
 * time-of-use meter. Most do not, and telling someone to run the washing
 * machine at night when their meter cannot tell the difference is advice that
 * costs them effort and saves them nothing.
 */
/** Close a comma-qualified name so it can sit inside a sentence. */
function appositive(label: string): string {
  return label.includes(',') ? `${label},` : label;
}

export function rankedActions(
  breakdown: Breakdown,
  upgrades: readonly Upgrade[],
  specs: readonly ApplianceSpec[],
  ctx: ActionContext,
): RankedAction[] {
  const byId = new Map(specs.map((s) => [s.id, s]));
  const owned = new Map(breakdown.items.map((i) => [i.id, i]));
  const actions: RankedAction[] = [];

  // Free: run the largest single consumer one hour less per day. Every saving
  // below is seasonally weighted, or the tool would offer to save a household
  // money in June by running its geyser less.
  const biggest = breakdown.items[0];
  if (biggest && biggest.hoursPerDay > 1 && biggest.seasonFactor > 0) {
    // `biggest.watts`, not the spec's: if they gave us a nameplate reading the
    // saving must be priced off the appliance they actually own.
    const saved = monthlyKwh(biggest.watts, 1, biggest.count) * biggest.seasonFactor;
    const { saving, crosses } = priceAction(ctx, saved);
    actions.push({
      id: `reduce_${biggest.id}`,
      applianceId: biggest.id,
      kind: 'free',
      // Several labels are now of the form "Ceiling fan, older type", and
      // dropping one into the middle of a sentence leaves it hanging: "run your
      // ceiling fan, older type one hour less". The trailing comma closes the
      // appositive and the sentence reads properly again.
      label: `Run your ${appositive(biggest.label.toLowerCase())} one hour less each day`,
      /* No appositive comma in the Urdu. The English needs one because the
         qualifier trails the noun - "your ceiling fan, older type," - and the
         sentence has to be closed before it continues. The Urdu label puts the
         qualifier where it does not interrupt, so a comma there would be
         punctuating nothing. */
      labelUr: `اپنا ${biggest.labelUr} روزانہ ایک گھنٹہ کم چلائیں`,
      unitsSavedPerMonth: saved,
      monthlySavingPkr: saving,
      costPkr: null,
      paybackMonths: null,
      crossesBoundaryDownward: crosses,
      provenance: 'estimated',
    });
  }

  /* ONE UPGRADE PER PHYSICAL UNIT.

     An air conditioner that also heats appears as two rows, `ac_1_5ton` and
     `ac_1_5ton_heat`, because the two jobs draw for different hours in
     different seasons. They are one machine. The season factor used to zero
     one of them and the question never arose; now that a heating row counts in
     every month, both rows are live at once and both carry the same upgrade
     path, so the household was being offered the same air conditioner to
     replace twice and the savings counted twice with it.

     The suffix is the only thing that distinguishes them, so it is what gets
     stripped. */
  const baseUnit = (id: string) => id.replace(/_heat$/, '');
  const upgraded = new Set<string>();

  // Cheap and investment: swap an appliance for a more efficient one.
  for (const up of upgrades) {
    if (upgraded.has(baseUnit(up.from))) continue;
    const have = owned.get(up.from);
    const to = byId.get(up.to);
    const from = byId.get(up.from);
    if (!have || !to || !from) continue;
    // The old side uses the household's own figure where they gave one; the new
    // side has to use the spec, because they do not own it yet and there is no
    // nameplate to read.
    const saved =
      (monthlyKwh(have.watts, have.hoursPerDay, have.count) -
        monthlyKwh(to.watts, have.hoursPerDay, have.count)) *
      have.seasonFactor;
    if (saved <= 0) continue;
    const { saving, crosses } = priceAction(ctx, saved);
    if (saving <= 0) continue;
    const cost: [number, number] = [up.costPkr[0] * have.count, up.costPkr[1] * have.count];
    upgraded.add(baseUnit(up.from));
    actions.push({
      id: `upgrade_${up.from}_${up.to}`,
      applianceId: up.from,
      kind: cost[1] <= 15000 ? 'cheap' : 'investment',
      label: `${up.label}${have.count > 1 ? ` (you have ${have.count})` : ''}`,
      labelUr: `${up.labelUr}${have.count > 1 ? ` (آپ کے پاس ${have.count} ہیں)` : ''}`,
      unitsSavedPerMonth: saved,
      monthlySavingPkr: saving,
      costPkr: cost,
      paybackMonths: [cost[0] / saving, cost[1] / saving],
      crossesBoundaryDownward: crosses,
      provenance: 'estimated',
    });
  }

  // The one case where time-shifting advice is real rather than useless. For a
  // standard meter the hour makes no difference to the bill; for this household
  // it is worth the gap between the two rates on every unit moved.
  //
  // The label still names no hour, and now for one reason rather than two. It
  // used to be that nobody knew the window; that is no longer true, since PITC
  // publishes it per season - see data/tou-windows.json. What remains true is
  // that THIS function has no city, and the window differs between the ex-WAPDA
  // table and K-Electric's. peakHourWindows takes the city and answers with the
  // times and their source; the engine defers to it rather than guessing.
  if (isTou(ctx)) {
    const split = touSplit({
      units: Math.round(ctx.monthlyUnits),
      status: ctx.status,
      sanctionedLoadKw: ctx.sanctionedLoadKw,
      tariff: ctx.tariff,
      meterType: 'tou',
      offPeakUnits: Math.round(ctx.offPeakUnits ?? 0),
      peakUnits: Math.round(ctx.peakUnits ?? 0),
    });
    if (split.peakUnits > 0) {
      // A quarter of the peak block is a cautious, achievable target: it is
      // roughly one heavy appliance's worth, not a lifestyle change.
      const shiftable = split.peakUnits * 0.25;
      actions.push({
        id: 'shift_to_offpeak',
        kind: 'free',
        /* This used to end "we will not guess it", written when nothing in the
           system could say when peak was. peakHourWindows can now give a
           tentative window with its sources, so a flat refusal here is both
           out of date and, worse, contradicts the assistant in the same reply:
           it was ranking the action and declining to say when in one breath.
           The engine still names no times - it has no city and the windows are
           per-DISCO - it just stops slamming the door on the tool that does. */
        label:
          'Move heavy jobs, the washing machine and the iron, out of your peak hours',
        labelUr: 'بھاری کام، واشنگ مشین اور استری، مہنگے اوقات سے باہر کریں',
        unitsSavedPerMonth: 0,
        monthlySavingPkr: shiftable * split.shiftValuePkrPerUnit,
        costPkr: null,
        paybackMonths: null,
        crossesBoundaryDownward: false,
        provenance: 'estimated',
      });
    }
  }

  return actions.sort((a, b) => b.monthlySavingPkr - a.monthlySavingPkr);
}
