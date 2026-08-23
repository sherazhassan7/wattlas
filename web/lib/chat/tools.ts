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
import { planToTarget } from '@/lib/bill/targetPlan';
import type { ApplianceCount, ApplianceSpec, Upgrade } from '@/lib/bill/appliances';
import type { ConsumerStatus } from '@/lib/bill/types';
import { toCityResource, toLoadShapes, toSolarCosts } from '@/lib/solar/loadSolarData';
import { adviseSolarBothPaths, assessExpansion } from '@/lib/solar/solarAdvisor';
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
      'hours, call peakHourWindows too and say roughly when peak falls, with its caveats: ranking an action and ' +
      'refusing to say when to do it is not an answer.',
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
      'blended rate, and what moving one unit out of peak is worth. MUST NOT be used to state when peak ' +
      'hours are - those are not in the notified schedule, sources conflict, and only their DISCO can say. ' +
      'Refuses for an ordinary meter, where the hour makes no difference to the bill.',
    parameters: obj({}),
  },
  {
    name: 'peakHourWindows',
    description:
      'The commonly published peak-hour window for this household\'s DISCO and month, WITH its sources and the ' +
      'disagreement between them. These are not in the notified Schedule of Tariff and no source is primary, so the ' +
      'result is explicitly tentative: state it as roughly-when, name where it came from, and tell them their DISCO ' +
      'is the only authority. MUST NOT be used to compute a saving from shifting load - the data is not precise ' +
      'enough to put a rupee figure on and touSplit is the tool for what peak units cost. Refuses for an ordinary ' +
      'meter, where the hour makes no difference to the bill at all.',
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
  return {
    units: Math.round(override ?? h.monthlyUnits),
    status: h.status,
    sanctionedLoadKw: h.sanctionedLoadKw,
    tariff,
    // A time-of-use household has no slabs at all, so the whole slab path is
    // the wrong tariff for them rather than an approximation of it.
    ...(h.meterType === 'tou'
      ? {
          meterType: 'tou' as const,
          offPeakUnits: Math.round(h.offPeakUnits ?? 0),
          peakUnits: Math.round(h.peakUnits ?? 0),
          ...(h.mdiKw !== undefined ? { mdiKw: h.mdiKw } : {}),
        }
      : {}),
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

function breakdownOf(ctx: HouseholdContext) {
  const inventory = ctx.inventory ?? [];
  if (inventory.length === 0) {
    throw new ToolError(
      'No appliance list on file for this household. Ask them which appliances they run, or send them to the form.',
    );
  }
  const base = buildBreakdown(inventory, specs, ctx.household.monthlyUnits, {
    billMonth: ctx.billMonth,
  });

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
  const a = (args && typeof args === 'object' ? args : {}) as Args;

  switch (name) {
    case 'computeTariffCharges':
      return computeTariffCharges(computeInput(ctx, num(a, 'units')));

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
      return planToTarget({
        targetBillPkr: target,
        currentBillPkr: bill,
        currentUnits: ctx.household.monthlyUnits,
        actions: rankedActions(breakdownOf(ctx), upgrades, specs, {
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
      const top = rankedActions(breakdownOf(ctx), upgrades, specs, {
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
      }).slice(0, 3);
      /* The sum, given rather than left to be added.
         "Help me get my bill to 15k" is a natural thing to ask and the reply
         needs a total. The model was adding the three figures itself and, on a
         real run, got 5,451 for 3,912 + 1,091 + 348. The guard caught it, which
         is the system working - but the household got a stonewall instead of
         an answer, and the fix for arithmetic the model keeps needing is a tool
         that returns it, not a better prompt about being careful. */
      return {
        actions: top,
        combinedMonthlySavingPkr: top.reduce((sum, x) => sum + x.monthlySavingPkr, 0),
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

interface TouWindow {
  readonly months: readonly number[];
  readonly startTime: string;
  readonly endTime: string;
  readonly _contested?: string;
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
  readonly _disagreement: string;
  readonly agreed: {
    windowLengthHours: number;
    winter: TouWindow;
    shoulder: TouWindow;
    summer: TouWindow;
  };
  readonly discos: Record<string, { offsetMinutes: number; cities: readonly string[] }>;
}

const TOU_WINDOWS = touWindowsJson as unknown as TouWindowsFile;

/** Shift "18:00" by K-Electric's half hour. Returns the same string at zero. */
function shift(time: string, minutes: number): string {
  if (!minutes) return time;
  const [h, m] = time.split(':').map(Number);
  const total = (h! * 60 + m! + minutes + 1440) % 1440;
  const hh = String(Math.floor(total / 60)).padStart(2, '0');
  return `${hh}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Roughly when peak is, for a household on a time-of-use meter.
 *
 * Every field on the way out is hedged, because the underlying data is. The
 * notified Schedule of Tariff does not carry peak windows at all - it says they
 * are seasonal and set per DISCO - and the secondary sources that do publish
 * them disagree about high summer. What this returns is therefore not "the
 * window" but "what is commonly published, who published it, and where they
 * differ", which is the most that can honestly be said and is still worth far
 * more to a household than silence.
 *
 * Note what it does NOT return: a rupee figure. Multiplying an uncertain window
 * by a certain rate produces a confident-looking number built on a guess, and a
 * household would reasonably make a decision on it. `touSplit` prices peak units
 * from their own meter registers, which are measured; that is the tool for what
 * peak costs.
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

  const offset = disco ? TOU_WINDOWS.discos[disco]!.offsetMinutes : 0;
  const month = ctx.billMonth;
  const a = TOU_WINDOWS.agreed;
  const season = a.winter.months.includes(month)
    ? 'winter'
    : a.summer.months.includes(month)
      ? 'summer'
      : 'shoulder';
  const win = a[season];

  return {
    provenance: 'estimated',
    confidence: 'low',
    disco: disco ?? 'unknown',
    // Named so the model can be specific about whose figure this is, and so a
    // household in a city we have not mapped is told that rather than being
    // quietly given Lahore's.
    discoResolvedFrom: disco ? `city "${city}"` : `city "${city}" is not mapped to a DISCO here`,
    month,
    season,
    peakStart: shift(win.startTime, offset),
    peakEnd: shift(win.endTime, offset),
    offPeak: 'Every other hour of the day.',
    ...(season === 'summer'
      ? {
          alternativeSummerWindow: {
            peakStart: shift('19:00', offset),
            peakEnd: shift('23:00', offset),
            note: win._contested,
          },
        }
      : {}),
    sources: TOU_WINDOWS.sources.map((sc) => ({
      publisher: sc.publisher,
      url: sc.url,
      claims: sc.claims,
      confidence: sc.confidence,
      primary: sc.primary,
    })),
    disagreement: TOU_WINDOWS._disagreement,
    checkedOn: TOU_WINDOWS.checkedOn,
    caveats: [
      'These windows are NOT in the notified Schedule of Tariff. It states that peak windows are ' +
        'seasonal and set by each DISCO, and does not list them.',
      'No primary source was found. Both sources above are third-party bill sites, and they ' +
        'disagree about high summer.',
      'Say this is roughly when peak falls, name where it came from, and tell the household that ' +
        'their own DISCO is the only authority. The number to call is printed on the bill.',
      'Do not put a rupee figure on shifting load using these times. Use touSplit for what their ' +
        'own peak units actually cost, which is measured off their meter.',
    ],
  };
}
