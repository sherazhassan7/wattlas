/**
 * Wattlas Bill Assistant - the tools the chat may call.
 *
 * THE MODEL ORCHESTRATES AND EXPLAINS. IT NEVER COMPUTES.
 *
 * Every function below is a thin wrapper over an engine that is already correct
 * and already tested. Nothing here recalculates, rounds, reinterprets or
 * summarises: the raw engine output goes back with its provenance and its
 * caveats intact, because the caveats are the part a model is most tempted to
 * drop and the part a consumer most needs.
 *
 * Each description says what the function does AND what it must not be used
 * for. The second half is load-bearing. A model that knows
 * `computeTariffCharges` excludes every tax will not offer its output as a bill
 * total, and that single sentence is worth more than a paragraph of prohibition
 * in the system prompt.
 */

import tariffJson from '@/data/2026-CY.json';
import resourceJson from '@/data/solar-resource.json';
import shapesJson from '@/data/household-load-shape.json';
import costsJson from '@/data/solar-costs.json';
import appliancesJson from '@/data/appliance-wattages.json';
import touWindowsJson from '@/data/tou-windows.json';

import { loadTariff } from '@/lib/bill/loadTariff';
import {
  computeTariffCharges,
  effectiveRate,
  marginalUnitCost,
  savingFromReducingUnits,
  slabHeadroom,
  touSplit,
} from '@/lib/bill/rateEngine';
import { buildBreakdown, rankedActions } from '@/lib/bill/appliances';
import { withCustom } from '@/lib/bill/customAppliances';
import { planToTarget } from '@/lib/bill/targetPlan';
import type { ApplianceCount, ApplianceSpec, Upgrade } from '@/lib/bill/appliances';
import type { ConsumerStatus } from '@/lib/bill/types';
import { toCityResource, toLoadShapes, toSolarCosts } from '@/lib/solar/loadSolarData';
import { adviseSolarBothPaths, assessExpansion } from '@/lib/solar/solarAdvisor';
import { trueConsumptionFromMeter } from '@/lib/solar/existingOffset';
import { assessBattery } from '@/lib/solar/battery';
import type {
  ConnectionPhase,
  DaytimeOccupancy,
  SolarAdvice,
  SolarPath,
} from '@/lib/solar/types';

import type { HouseholdContext } from './context';
import type { ToolDeclaration, ToolSchema } from './provider';

/**
 * Same loader options as the form. If these two ever drift, the chat and the
 * form would answer the same question differently, which is worse than either
 * being wrong on its own.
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

/**
 * Re-exported so call sites keep one import. The type itself lives in
 * `context.ts`, because the form, the photo reader and the chat all build it
 * and none of them should have to know about this file to do so.
 */
export type { HouseholdContext };

/** Solar tools, whose figures are modelled rather than derived. */
export const SOLAR_TOOLS = new Set(['adviseSolarBothPaths', 'assessExpansion', 'batteryAssessment']);

/**
 * Every tool that returns a payback figure, and therefore licences a claim
 * about one.
 *
 * `rankedActions` belongs here and was missed at first: it returns
 * `paybackMonths` for an appliance upgrade, so a reply saying a DC fan pays for
 * itself in eight months is quoting the engine, not guessing. Gating that on
 * the solar tools rejected correct replies about the most common recommendation
 * the tool makes.
 */
export const PAYBACK_TOOLS = new Set([...Array.from(SOLAR_TOOLS), 'rankedActions']);

const obj = (properties: Record<string, unknown>, required: string[] = []): ToolSchema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});

const units = {
  type: 'integer',
  description: 'Whole units (kWh) for the month. Omit to use the household figure on file.',
};

export const TOOL_DECLARATIONS: readonly ToolDeclaration[] = [
  {
    name: 'computeTariffCharges',
    description:
      'Energy charge plus fixed charge for a month at a given number of units, priced off the notified Schedule of Tariff. ' +
      'PASS `units` TO ANSWER A HYPOTHETICAL. "What would my bill be without solar", "what if I used 300 units", ' +
      '"what does another 50 units cost me" are all this tool at a different unit count - buildBreakdown returns ' +
      'unitsUsedIncludingSolar, which is exactly the figure a no-solar question is asking about. Answer those ' +
      'questions with a number from here rather than saying it would "roughly double". ' +
      'MUST NOT be used as a bill total or compared with any figure printed on a bill: it deliberately excludes GST, ' +
      'electricity duty, the TV fee, meter rent, surcharges and arrears, so it is not the same quantity as the amount payable.',
    parameters: obj({ units }),
  },
  {
    name: 'marginalUnitCost',
    description:
      'What the very next single unit costs this household, obtained by differencing two full charge computations. ' +
      'MUST NOT be reported as the rate for all their units; it is the price of one more unit at their current position.',
    parameters: obj({ units }),
  },
  {
    name: 'savingFromReducingUnits',
    description:
      'Rupees saved per month by using n fewer units, differenced across two charge computations so it captures slab ' +
      'descent, the fixed-charge step and recovery of protected status. Use this for EVERY saving figure. ' +
      'MUST NOT be replaced by multiplying units by a band rate, which misprices a unit that crosses a boundary.',
    parameters: obj(
      { units, n: { type: 'integer', description: 'How many fewer units per month.' } },
      ['n'],
    ),
  },
  {
    name: 'slabHeadroom',
    description:
      'How many units remain before the next slab boundary or the protected threshold, what crossing it costs, and the ' +
      'daily budget to stay under. MUST NOT be used to state how long protected status is lost for once breached; that ' +
      'period is not settled in the notified documents.',
    parameters: obj({ units }),
  },
  {
    name: 'effectiveRate',
    description:
      "The household's own all-in rate, their bill amount divided by their units. The only figure here that reflects the " +
      'real tax layer, because it comes off their own bill. MUST NOT be used to check whether the bill is correct, and ' +
      'MUST NOT be compared with any engine figure.',
    parameters: obj({
      units,
      billAmountPkr: { type: 'number', description: 'Total payable as printed. Omit to use the figure on file.' },
    }),
  },
  {
    name: 'buildBreakdown',
    description:
      'Where the units go, appliance by appliance, weighted for the billed month so a geyser counts in January and not ' +
      'in June. MUST NOT be presented as measured: it is modelled from typical wattages, and the coverage ratio says how ' +
      'far off the total is. When the bill total is known each item also carries monthlyCostPkrAtAllInRate, which ' +
      'is what to quote for "which appliance costs me the most" - never multiply units by a rate yourself. It also ' +
      'returns coveragePercent, overOrUnderPercent, unitsUnaccountedFor, and running ' +
      'subtotals down the ranked list (cumulativeTopKKwh, remainderAfterTopKKwh) - quote those rather than adding ' +
      'or subtracting anything yourself. Grouping items and totalling them by hand produces a figure that cannot be ' +
      'traced back to the engine, and the whole reply is discarded.',
    parameters: obj({}),
  },
  {
    name: 'rankedActions',
    description:
      'The three highest-value things this household could do, ranked in rupees per month, each priced by differencing ' +
      'two bills. Time-of-use advice is withheld unless the household has a TOU meter. MUST NOT be reordered or ' +
      're-costed; the ranking already accounts for slab position. If the ranking includes moving load out of peak ' +
      'hours, call peakHourWindows too and say WHEN peak falls: ranking an action and not saying when to do it ' +
      'is not an answer.',
    parameters: obj({}),
  },
  {
    name: 'planToTarget',
    description:
      'How to get this household from the bill they have to a bill amount they name. Works from THEIR all-in rate ' +
      '- their bill divided by their units, which already contains the taxes we do not model - so it is the one ' +
      'honest way to answer "get my bill to 15000". Returns the units they would have to cut, the share of their ' +
      'use that is, and the ranked changes with a running shortfall and a rupee value after each. Requires the ' +
      'bill total. MUST NOT be presented as a promise about the amount: it is a plan for the units. CALL IT AGAIN ' +
      'for every new target - "what about 12 thousand?" is a new call, not a plan you can rescale in your head - ' +
      'and quote its monthlySavingPkr rather than multiplying units by a rate. Never do this arithmetic yourself.',
    parameters: obj(
      {
        targetBillPkr: {
          type: 'number',
          description: 'The monthly bill amount the household wants to get down to, in rupees.',
        },
      },
      ['targetBillPkr'],
    ),
  },
  {
    name: 'touSplit',
    description:
      'For a TIME-OF-USE household only: their peak and off-peak split, what each half costs, their own ' +
      'blended rate, and what moving one unit out of peak is worth. Does not carry the clock window - ' +
      'peakHourWindows is the tool for when peak is. Refuses for an ordinary meter, where the hour makes ' +
      'no difference to the bill.',
    parameters: obj({}),
  },
  {
    name: 'peakHourWindows',
    description:
      'When peak hours are for this household\'s DISCO and month, plus all four seasonal windows and the source. ' +
      'Published by PITC, which runs billing for every ex-WAPDA DISCO; K-Electric has its own table and is read ' +
      'from that. STATE THE WINDOW and name the source - do not hedge it and do not send them to ask their DISCO, ' +
      'the figure is published. The one thing it MUST NOT be used for is computing a saving from shifting load: ' +
      'the window is known, how many units they would actually move is not, and touSplit is the tool for what ' +
      'peak units cost. Refuses for an ordinary meter, where the hour makes no difference to the bill at all.',
    parameters: obj({}),
  },
  {
    name: 'adviseSolarBothPaths',
    description:
      'Full solar assessment on both paths - grid-tied (net billing, exports earn a credit, sanctioned load caps the ' +
      'system) and independent (no DISCO application, surplus is curtailed and worth nothing) - plus a plain verdict. ' +
      'Only the recommended size carries month-by-month figures; other candidate sizes give size, cost, annual benefit ' +
      'and payback only. MUST NOT have its payback figures quoted as a single number; they are always a range, and ' +
      'MUST NOT be asked for seasonal detail on a size other than the recommended one - say you do not have it.',
    parameters: obj({}),
  },
  {
    name: 'assessExpansion',
    description:
      'Whether adding to an array already on the roof is worth it, pricing only the increment against only the extra ' +
      'generation. Requires an existing system on file. MUST NOT count what they already spent; that money is sunk and ' +
      'does not change what the next panel earns.',
    parameters: obj({}),
  },
  {
    name: 'batteryAssessment',
    description:
      'What a battery of a given size is worth to this household, from daily surplus, evening load and usable capacity ' +
      'month by month. MUST NOT put a rupee value on outage coverage, and MUST NOT claim that storing power to use later ' +
      'saves money on its own.',
    parameters: obj(
      {
        kwp: { type: 'number', description: 'Array size the battery would sit behind, in kW.' },
        capacityKwh: { type: 'number', description: 'Battery size in kWh.' },
        path: { type: 'string', enum: ['grid_tied', 'independent'] },
      },
      ['kwp', 'capacityKwh'],
    ),
  },
];

/* -------------------------------------------------------------------------- */
/* Execution                                                                   */
/* -------------------------------------------------------------------------- */

export class ToolError extends Error {}

function computeInput(ctx: HouseholdContext, override?: number) {
  const h = ctx.household;
  const units = Math.round(override ?? h.monthlyUnits);

  /* A time-of-use household has no slabs at all, so the whole slab path is the
     wrong tariff for them rather than an approximation of it: they are priced
     from the two meter registers.

     WHICH SILENTLY BROKE EVERY HYPOTHETICAL THEY ASKED. The registers were
     passed straight through from the context, so `units` was accepted and then
     ignored - "what would I pay at 661 units" came back priced at the 338 + 113
     they actually recorded, which is 451. The model was not wrong to ask the
     question and got a confidently wrong answer to it, every time, for the one
     group of households where the hour matters most.

     Scaling the two registers by the same factor keeps THEIR peak share, which
     is the only defensible assumption available: it is the split they actually
     run, and the alternative is inventing a different one. Stated in the
     result rather than left implicit. */
  if (h.meterType !== 'tou') {
    return { units, status: h.status, sanctionedLoadKw: h.sanctionedLoadKw, tariff };
  }

  const offPeak = Math.round(h.offPeakUnits ?? 0);
  const peak = Math.round(h.peakUnits ?? 0);
  const recorded = offPeak + peak;
  const scale = recorded > 0 && units > 0 ? units / recorded : 1;

  return {
    units,
    status: h.status,
    sanctionedLoadKw: h.sanctionedLoadKw,
    tariff,
    meterType: 'tou' as const,
    offPeakUnits: Math.round(offPeak * scale),
    // The remainder, so the two halves always add to the total asked for
    // rather than drifting by a rounding unit.
    peakUnits: Math.max(0, units - Math.round(offPeak * scale)),
    ...(h.mdiKw !== undefined ? { mdiKw: h.mdiKw } : {}),
  };
}

function advisorInputs(ctx: HouseholdContext) {
  return {
    tariff,
    resource: toCityResource(resourceJson, ctx.household.city),
    shapes,
    costs: solarCosts,
    slabModelPolicy: 'repricing' as const,
  };
}

/** The engine's own household shape is carried verbatim inside the context. */
function householdInput(ctx: HouseholdContext) {
  return ctx.household;
}

/** The peak window in words, for advice that has to name an hour. */
function peakWindowFor(ctx: HouseholdContext) {
  if (ctx.household.meterType !== 'tou') return undefined;
  try {
    const w = peakHourWindows(ctx) as { peakWindowSpoken?: string };
    const [start, end] = (w.peakWindowSpoken ?? '').split(' to ');
    return start && end ? { start, end } : undefined;
  } catch {
    // Not a time-of-use household after all. Nothing to name.
    return undefined;
  }
}

/**
 * The roof, in the shape `rankedActions` needs to reason about it.
 *
 * Absent for the great majority who have no panels, which is what makes the
 * solar advice appear only where it applies rather than being a paragraph
 * every household reads past.
 */
function solarFor(ctx: HouseholdContext, selfConsumedKwh: number) {
  const existing = ctx.household.existingSystem;
  if (!existing?.kwp) return undefined;
  return {
    kwp: existing.kwp,
    selfConsumedKwh,
    exportCreditPkrPerUnit: solarCosts.exportCreditPkrPerUnit,
    /* A system on the independent path sells nothing back, so a unit it cannot
       use is wasted rather than credited. That doubles the value of moving a
       load into daylight, and it is the difference between the two sentences
       this produces. */
    netMetered: (existing.path ?? 'grid_tied') === 'grid_tied',
  };
}

function breakdownOf(ctx: HouseholdContext) {
  /* The household's own appliances become ordinary rows here, at the edge, so
     every tool below this point counts them without knowing they exist. */
  const merged = withCustom(ctx.inventory ?? [], specs, ctx.customAppliances);
  const inventory = merged.inventory;
  const allSpecs = merged.specs;
  if (inventory.length === 0) {
    throw new ToolError(
      'No appliance list on file for this household. Ask them which appliances they run, or send them to the form.',
    );
  }
  /* Two passes when the household has panels, so every ratio is measured
     against what they USED rather than against what the meter recorded. See
     lib/solar/existingOffset.ts: for a 1,200-unit house with a 5 kW system
     billed for 600, comparing against the bill reports the list as twice too
     big and tells them to distrust their own answers. */
  const kwp = ctx.household.existingSystem?.kwp ?? 0;
  const base = buildBreakdown(inventory, allSpecs, ctx.household.monthlyUnits, {
    billMonth: ctx.billMonth,
    ...(kwp > 0
      ? {
          solarSelfConsumedKwh: trueConsumptionFromMeter({
            meteredUnits: ctx.household.monthlyUnits,
            kwp,
            occupancy: ctx.household.occupancy,
            billMonth: ctx.billMonth,
            resource: toCityResource(resourceJson, ctx.household.city),
            shapes,
          }).selfConsumedKwh,
        }
      : {}),
  });

  /* REFUSE RATHER THAN PRICE THE IMPOSSIBLE.

     Every tool below this point works off the breakdown, so a list that cannot
     be reconciled with the meter poisons all of them at once. A reply once
     told a household their air conditioner used 523 units in a month the meter
     recorded 451, then ranked savings off that figure. The arithmetic was
     fine; the input was not, and a polite answer built on it is worse than
     asking one question.

     A ToolError reaches the model as a sentence, so it asks for the meter
     reading rather than crashing. See `inputsImplausible`. */
  if (base.inputsImplausible) {
    throw new ToolError(
      `${base.inputsImplausible} Ask them to check the hours on their heaviest appliance, or to ` +
        `read the UNITS figure off the bill again, and do not quote any saving until they have.`,
    );
  }

  /* A money column, when their bill total is on file.
     "Which appliance costs me the most" is a question about rupees, and the
     breakdown answered only in units - so the model multiplied the units by
     the all-in rate itself, which is arithmetic nobody can check and the reply
     was discarded. The rate is theirs: bill divided by units, measured off
     their paper, already carrying the taxes we do not model. Same bridge
     planToTarget uses, and it is the honest one.

     Absent when the bill total is not known. There is no rate to apply then,
     and inventing one from the tariff would drop every tax on the floor and
     understate what each appliance really costs them. */
  const bill = ctx.billAmountPkr;
  if (!bill || bill <= 0 || ctx.household.monthlyUnits <= 0) return base;
  const allInRate = bill / ctx.household.monthlyUnits;
  return {
    ...base,
    allInRatePkrPerUnit: allInRate,
    items: base.items.map((i) => ({
      ...i,
      monthlyCostPkrAtAllInRate: Math.round(i.monthlyKwh * allInRate),
    })),
    caveats: [
      ...base.caveats,
      'The rupee figure beside each appliance is its units multiplied by your own all-in rate - ' +
        'your bill divided by your units - so it already includes the taxes and levies we do not ' +
        'model. It is an estimate of what that appliance costs you, not a line on any bill.',
    ],
  };
}

/**
 * Cut the size sweep down to what a conversation needs.
 *
 * WHY. Measured against a real household: the untrimmed result was 104,161
 * characters, roughly 29,000 tokens, and 67,242 of those characters were the
 * twelve monthly flows attached to every candidate size. The independent path
 * alone carries 25 candidates, because nothing but the quotable ceiling caps it
 * once the sanctioned-load limit drops away. One solar question cost five
 * cents, which against a one-dollar daily cap is about twenty questions a day.
 *
 * WHAT SURVIVES. The recommended size keeps everything, including its month by
 * month figures - that is the system being discussed, and seasonal detail is a
 * fair question about it. Every other candidate keeps only what makes it worth
 * mentioning at all: how big, what it costs, what it returns, how long it takes
 * to pay back. Those four are enough to say "a bigger one pays back more slowly
 * and here is by how much", which is the only thing the alternatives are for.
 *
 * WHAT THIS COSTS. The guard whitelists numbers from tool results, so a figure
 * trimmed away here is a figure the model can no longer state. Asked for the
 * June generation of a size we are not recommending, it will now say it does
 * not have that rather than answer. That is the right trade: the question is
 * rare, and the alternative was paying for twenty-nine thousand tokens of
 * monthly flows on every solar question in case one of them came up.
 */
/**
 * Drop every `*Ur` twin from a tool result.
 *
 * The engine now writes its prose twice, English and Urdu, so the results page
 * can be read in either. The MODEL needs neither copy translated: it is told
 * which language to answer in and writes its own sentences, so shipping the
 * Urdu doubled the payload of every solar question and bought nothing. This is
 * what the size test at tools.test.ts caught.
 *
 * Keyed on the suffix rather than a list of field names on purpose: a new twin
 * added to the engine is dropped here automatically, which is the failure mode
 * worth defending against - nobody adding `caveatsUr` to a new caveat list will
 * think to come and edit a trimmer in the chat layer.
 *
 * Applied once at the boundary in `executeTool`, so it covers every tool rather
 * than the one that happened to trip the size test.
 */
function withoutUrdu<T>(value: T): T {
  if (Array.isArray(value)) return value.map(withoutUrdu) as unknown as T;
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const key in value as Record<string, unknown>) {
    if (/Ur$/.test(key)) continue;
    out[key] = withoutUrdu((value as Record<string, unknown>)[key]);
  }
  return out as unknown as T;
}

function trimAdvice(advice: SolarAdvice) {
  return {
    ...advice,
    // `recommended` already carries the chosen size in full, so `sizes` holds
    // the compact form of every candidate including that one. Sending it at
    // full detail in both places cost 6,180 characters a call and, worse, put
    // the same system in front of the model twice, which reads like two.
    sizes: advice.sizes.map((s) => ({
      kwp: s.kwp,
      upfrontCostPkr: s.upfrontCostPkr,
      annualNetBenefitPkr: s.annualNetBenefitPkr,
      paybackYears: s.paybackYears,
    })),
  };
}

type Args = Record<string, unknown>;

const num = (a: Args, k: string): number | undefined => {
  const v = a[k];
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
};

/**
 * Run one tool. Throws `ToolError` for anything the household context cannot
 * answer, which the route feeds back to the model as a plain sentence rather
 * than as a crash.
 */
export function executeTool(name: string, args: unknown, ctx: HouseholdContext): unknown {
  /* Every result leaves here without its Urdu twins. They exist for the results
     page, which renders one language or the other; the model is told which
     language to answer in and writes its own prose, so carrying both through
     the context window is paying twice for something used zero times. */
  return withoutUrdu(runTool(name, args, ctx));
}

function runTool(name: string, args: unknown, ctx: HouseholdContext): unknown {
  const a = (args && typeof args === 'object' ? args : {}) as Args;

  switch (name) {
    case 'computeTariffCharges': {
      const override = num(a, 'units');
      const input = computeInput(ctx, override);
      const out = computeTariffCharges(input) as unknown as Record<string, unknown>;
      /* Say that the split was assumed, when it was. A household reading "at
         661 units your charge is X" deserves to know the peak share came from
         their own meter rather than from somewhere else. */
      if (override !== undefined && 'offPeakUnits' in input) {
        return {
          ...out,
          hypothetical: true,
          assumedOffPeakUnits: input.offPeakUnits,
          assumedPeakUnits: input.peakUnits,
          note:
            `This prices ${input.units} units at the same peak-to-off-peak split this household ` +
            `actually runs. Their own month was ${ctx.household.offPeakUnits} off-peak and ` +
            `${ctx.household.peakUnits} peak.`,
        };
      }
      return out;
    }

    case 'marginalUnitCost': {
      const input = computeInput(ctx, num(a, 'units'));
      return {
        units: input.units,
        marginalUnitCostPkr: marginalUnitCost(input),
        provenance: 'derived',
        caveats: ['The price of one more unit at this position, not the rate for every unit.'],
      };
    }

    case 'savingFromReducingUnits': {
      const n = num(a, 'n');
      if (n === undefined || n < 1) throw new ToolError('Tell me how many fewer units, as a whole number.');
      const input = computeInput(ctx, num(a, 'units'));
      return {
        unitsSaved: Math.round(n),
        savingPkrPerMonth: savingFromReducingUnits(input, Math.round(n)),
        provenance: 'derived',
      };
    }

    case 'planToTarget': {
      const target = num(a, 'targetBillPkr');
      if (!target || target <= 0) {
        throw new ToolError('Tell me the monthly amount you want to get down to, in rupees.');
      }
      const bill = ctx.billAmountPkr;
      if (!bill || bill <= 0) {
        throw new ToolError(
          'I need the total payable printed on their bill first. Without it there is no honest way to ' +
            'connect what we compute to what they actually pay, because we do not model the taxes. Ask ' +
            'them for the bill total.',
        );
      }
      const forPlan = breakdownOf(ctx);
      return planToTarget({
        targetBillPkr: target,
        currentBillPkr: bill,
        currentUnits: ctx.household.monthlyUnits,
        /* So the plan can close a gap the ranked list cannot. Out-of-season
           rows are dropped: telling someone to run their geyser less in July
           is not a saving, it is a rounding error dressed as advice. */
        appliances: forPlan.items
          .filter((i) => i.monthlyKwh > 0 && i.hoursPerDay > 0)
          .map((i) => ({
            label: i.label,
            monthlyKwh: i.monthlyKwh,
            hoursPerDay: i.hoursPerDay,
          })),
        /* The same rows again, with the id and the count, for the levers.
           Out-of-season rows stay out for the same reason as above: a plan
           that saves a household money on their geyser in July is not a plan. */
        planAppliances: forPlan.items
          .filter((i) => i.monthlyKwh > 0)
          .map((i) => ({
            id: i.id,
            label: i.label,
            labelUr: i.labelUr,
            count: i.count,
            monthlyKwh: i.monthlyKwh,
            hoursPerDay: i.hoursPerDay,
          })),
        /* Which levers this household has at all. A flat-tariff house cannot
           shift its way to a saving and a house with no roof cannot run the
           washing machine under its own panels; offering either would be the
           chat contradicting the results page, which is the one thing it must
           never do. */
        context: {
          ...(ctx.household.meterType === 'tou'
            ? {
                touShiftValuePkrPerUnit: touSplit(computeInput(ctx)).shiftValuePkrPerUnit,
                // So the plan can say "before 7pm or after 11pm" rather than
                // "late at night", which is not an instruction.
                ...(() => {
                  /* `peakWindowSpoken` is already "7pm to 11pm": the model is
                     writing to a household, and 19:00 is a field rather than a
                     sentence. Split rather than reformat, so there is one
                     clock formatter in this file and not two. */
                  const w = peakHourWindows(ctx) as { peakWindowSpoken?: string };
                  const [start, end] = (w.peakWindowSpoken ?? '').split(' to ');
                  return start && end ? { peakWindow: { start, end } } : {};
                })(),
              }
            : {}),
          ...(ctx.household.existingSystem?.kwp
            ? {
                solarKwp: ctx.household.existingSystem.kwp,
                exportCreditPkrPerUnit: solarCosts.exportCreditPkrPerUnit,
              }
            : {}),
        },
        actions: rankedActions(forPlan, upgrades, withCustom(ctx.inventory ?? [], specs, ctx.customAppliances).specs, {
          monthlyUnits: ctx.household.monthlyUnits,
          status: ctx.household.status,
          sanctionedLoadKw: ctx.household.sanctionedLoadKw,
          tariff,
          ...(ctx.household.meterType === 'tou'
            ? {
                meterType: 'tou' as const,
                offPeakUnits: Math.round(ctx.household.offPeakUnits ?? 0),
                peakUnits: Math.round(ctx.household.peakUnits ?? 0),
                ...(ctx.household.mdiKw !== undefined ? { mdiKw: ctx.household.mdiKw } : {}),
              }
            : {}),
          ...(() => {
            const solar = solarFor(ctx, forPlan.solarSelfConsumedKwh);
            const peakWindow = peakWindowFor(ctx);
            return { ...(solar ? { solar } : {}), ...(peakWindow ? { peakWindow } : {}) };
          })(),
        }),
      });
    }

    case 'touSplit':
      return touSplit(computeInput(ctx));

    case 'peakHourWindows':
      return peakHourWindows(ctx);

    case 'slabHeadroom':
      return slabHeadroom({
        ...computeInput(ctx, num(a, 'units')),
        ...(ctx.daysElapsed != null
          ? { daysElapsed: ctx.daysElapsed, daysInCycle: ctx.daysInCycle ?? 30 }
          : {}),
      });

    case 'effectiveRate': {
      const bill = num(a, 'billAmountPkr') ?? ctx.billAmountPkr ?? null;
      if (!bill || bill <= 0) {
        throw new ToolError('I need the total payable printed on the bill before I can work that out.');
      }
      return effectiveRate(Math.round(num(a, 'units') ?? ctx.household.monthlyUnits), bill);
    }

    case 'buildBreakdown':
      return breakdownOf(ctx);

    case 'rankedActions': {
      const top = rankedActions(breakdownOf(ctx), upgrades, withCustom(ctx.inventory ?? [], specs, ctx.customAppliances).specs, {
        monthlyUnits: ctx.household.monthlyUnits,
        status: ctx.household.status,
        sanctionedLoadKw: ctx.household.sanctionedLoadKw,
        tariff,
        ...(ctx.household.meterType === 'tou'
          ? {
              meterType: 'tou' as const,
              offPeakUnits: Math.round(ctx.household.offPeakUnits ?? 0),
              peakUnits: Math.round(ctx.household.peakUnits ?? 0),
              ...(ctx.household.mdiKw !== undefined ? { mdiKw: ctx.household.mdiKw } : {}),
            }
          : {}),
        ...(() => {
          const solar = solarFor(ctx, breakdownOf(ctx).solarSelfConsumedKwh);
          const peakWindow = peakWindowFor(ctx);
          return { ...(solar ? { solar } : {}), ...(peakWindow ? { peakWindow } : {}) };
        })(),
      }).slice(0, 3);
      /* The sum, given rather than left to be added.
         "Help me get my bill to 15k" is a natural thing to ask and the reply
         needs a total. The model was adding the three figures itself and, on a
         real run, got 5,451 for 3,912 + 1,091 + 348. The guard caught it, which
         is the system working - but the household got a stonewall instead of
         an answer, and the fix for arithmetic the model keeps needing is a tool
         that returns it, not a better prompt about being careful. */
      /* TWO NUMBERS, BOTH LABELLED.

         "Total saving" was read by a household as their new bill. They are
         different quantities and only one of them is the thing somebody wants
         to know, so both are named and neither is left to be inferred.

         Capped at the bill, because a plan cannot save more than the bill
         costs. Uncapped, a list of overlapping suggestions could produce a
         negative bill, which is how the arithmetic announces that the inputs
         were wrong. */
      const rawCombined = top.reduce((sum, x) => sum + x.monthlySavingPkr, 0);
      const bill = ctx.billAmountPkr ?? null;
      const goesDownBy = bill ? Math.min(rawCombined, bill) : rawCombined;

      return {
        actions: top,
        combinedMonthlySavingPkr: goesDownBy,
        /* Named so a reply cannot confuse them. These are the two figures the
           answer is required to state. */
        billGoesDownByPkr: Math.round(goesDownBy),
        newBillPkr: bill ? Math.round(bill - goesDownBy) : null,
        howToSayIt: bill
          ? `cuts about Rs ${Math.round(goesDownBy).toLocaleString('en-PK')} off, bringing the ` +
            `bill to about Rs ${Math.round(bill - goesDownBy).toLocaleString('en-PK')}`
          : 'no bill total on file, so only the saving can be stated, not the new bill',
        /* Already deduplicated to one per appliance, so these may be added.
           Before that they could not: "run the AC an hour less" and "cut the AC
           from 18 hours to 15" were both on the list and the second contained
           the first. */
        savingsAreNonOverlapping: true,
        provenance: 'estimated',
        caveats: [
          /* Worded around the guard, deliberately. The obvious phrasing here is
             "does not reduce the printed total", and the bill-comparison rule
             matches "printed total" on sight - so this caveat, whose entire job
             is to STOP a comparison, was getting the reply that quoted it
             thrown away. Saying "the amount printed on the bill" carries the
             same meaning and reads the same to a household. The alternative was
             widening a safety rule to accommodate our own copy, which is the
             wrong way round. */
          'These savings are on the ENERGY CHARGE and the FIXED CHARGE only. A real bill also ' +
            'carries GST, duty, surcharges and the TV fee, several of which scale with the charge, ' +
            'so saving this many rupees of tariff does not reduce the amount printed on the bill by ' +
            'the same amount. Do not subtract these from a bill total to hit a target.',
        ],
      };
    }

    case 'adviseSolarBothPaths': {
      const both = adviseSolarBothPaths(householdInput(ctx), advisorInputs(ctx));
      return {
        gridTied: trimAdvice(both.gridTied),
        independent: trimAdvice(both.independent),
        comparison: both.comparison,
      };
    }

    case 'assessExpansion': {
      if (!ctx.household.existingSystem) {
        throw new ToolError('There is no existing solar system on file, so there is nothing to expand.');
      }
      const inputs = advisorInputs(ctx);
      const both = adviseSolarBothPaths(householdInput(ctx), inputs);
      const path = ctx.household.existingSystem.path;
      const result = assessExpansion(
        householdInput(ctx),
        { ...inputs, path },
        path === 'grid_tied' ? both.gridTied : both.independent,
      );
      if (!result) throw new ToolError('The existing system size is not usable for an expansion estimate.');
      return result;
    }

    case 'batteryAssessment': {
      const kwp = num(a, 'kwp');
      const capacityKwh = num(a, 'capacityKwh');
      if (!kwp || !capacityKwh) throw new ToolError('I need both the array size and the battery size.');
      const path = (a.path === 'independent' ? 'independent' : 'grid_tied') as SolarPath;
      const result = assessBattery({
        household: householdInput(ctx),
        inputs: { ...advisorInputs(ctx), path },
        kwp,
        capacityKwh,
        path,
      });
      if (!result) throw new ToolError('A battery of that size cannot be assessed.');
      return result;
    }

    default:
      throw new ToolError(`No such tool: ${name}`);
  }
}

/* -------------------------------------------------------------------------- */
/* Peak hours                                                                  */
/* -------------------------------------------------------------------------- */

interface TouSeason {
  readonly id: string;
  readonly months: readonly number[];
  readonly startTime: string;
  readonly endTime: string;
}

interface TouWindowsFile {
  readonly checkedOn: string;
  readonly sources: readonly {
    id: string;
    title: string;
    url: string | null;
    publisher: string;
    claims: string;
    confidence: string;
    primary: boolean;
  }[];
  readonly seasons: readonly TouSeason[];
  readonly _keSeasons: readonly TouSeason[];
  readonly windowLengthHours: number;
  readonly discos: Record<string, { cities: readonly string[]; ownSchedule?: string }>;
}

const TOU_WINDOWS = touWindowsJson as unknown as TouWindowsFile;

/** "19:00" -> "7pm", "18:30" -> "6:30pm". How a person says a time. */
function clock(time: string): string {
  const [h, m] = time.split(':').map(Number);
  const hour = h! % 12 === 0 ? 12 : h! % 12;
  const suffix = h! < 12 ? 'am' : 'pm';
  return m ? `${hour}:${String(m).padStart(2, '0')}${suffix}` : `${hour}${suffix}`;
}

/**
 * When peak is, for a household on a time-of-use meter.
 *
 * This used to hedge every field on the way out and end with "your DISCO is the
 * only authority, go and ask them". That was the right answer while the only
 * evidence was two bill-checking sites that disagreed with each other. It is the
 * wrong answer now: PITC publishes the timing table on the same portal that
 * serves the bill, and PITC operates billing for every ex-WAPDA DISCO. Telling
 * someone to go and find out a figure we have from the operator is not caution,
 * it is a worse product.
 *
 * So it states the window and names the source. What it still does NOT return is
 * a rupee figure for shifting load: the window is published, but how many units
 * a household would actually move is not something this engine knows, and
 * multiplying a published window by a certain rate would produce a confident
 * number resting on a guess about behaviour. `touSplit` prices the peak units
 * they really recorded, off their own meter. That is the tool for what peak
 * costs them.
 */
function peakHourWindows(ctx: HouseholdContext): unknown {
  if (!ctx.hasTouMeter) {
    throw new ToolError(
      'This household is on an ordinary meter, so peak hours do not apply to them: every unit costs ' +
        'the same whatever time it is used. Telling them to shift load to the evening would cost them ' +
        'effort and save them nothing.',
    );
  }

  const city = ctx.household.city;
  let disco: string | null = null;
  for (const [code, row] of Object.entries(TOU_WINDOWS.discos)) {
    if (row.cities.some((c) => c.toLowerCase() === city.toLowerCase())) {
      disco = code;
      break;
    }
  }

  /* Karachi is not on the PITC billing system and K-Electric publishes its own
     windows, so it reads a different table rather than an offset from this one.
     An unmapped city falls back to the ex-WAPDA table, which is what every
     DISCO except one uses. */
  const usesOwn = disco !== null && TOU_WINDOWS.discos[disco]?.ownSchedule === '_keSeasons';
  const table = usesOwn ? TOU_WINDOWS._keSeasons : TOU_WINDOWS.seasons;
  const month = ctx.billMonth;
  const win = table.find((w) => w.months.includes(month)) ?? table[0]!;

  const source = TOU_WINDOWS.sources.find((sc) => (usesOwn ? sc.id === 'ke-published' : sc.primary))
    ?? TOU_WINDOWS.sources[0]!;

  return {
    provenance: 'derived',
    confidence: source.confidence,
    disco: disco ?? 'unknown',
    // Named so the model can be specific about whose figure this is, and so a
    // household in a city we have not mapped is told that rather than being
    // quietly given Lahore's.
    discoResolvedFrom: disco
      ? `city "${city}"`
      : `city "${city}" is not mapped to a DISCO here, so this is the schedule every ex-WAPDA DISCO uses`,
    month,
    season: win.id,
    peakStart: win.startTime,
    peakEnd: win.endTime,
    /* Said in words as well as in 24-hour time. The model is writing to a
       household, and "7pm to 11pm" is the sentence; "19:00" is a field. */
    peakWindowSpoken: `${clock(win.startTime)} to ${clock(win.endTime)}`,
    windowLengthHours: TOU_WINDOWS.windowLengthHours,
    offPeak: 'Every other hour of the day, all twenty of them.',
    /* The whole year, so "when does this change" is answerable without a second
       call. It is four rows. */
    allSeasons: table.map((w) => ({
      months: w.months,
      window: `${clock(w.startTime)} to ${clock(w.endTime)}`,
    })),
    source: {
      publisher: source.publisher,
      url: source.url,
      primary: source.primary,
    },
    checkedOn: TOU_WINDOWS.checkedOn,
    sayThis: `Peak is ${clock(win.startTime)} to ${clock(win.endTime)} this month${
      disco ? ` on ${disco}` : ''
    }, published by ${source.publisher}.`,
    caveats: [
      'State the window and name the source. This is the operator\'s own published schedule, not a guess.',
      'The tariff line on their own bill is the final authority for their connection, and a household ' +
        'that wants to be certain can check it there.',
      'Do not put a rupee figure on shifting load using these times. Use touSplit for what their own ' +
        'peak units actually cost, which is measured off their meter.',
    ],
  };
}
