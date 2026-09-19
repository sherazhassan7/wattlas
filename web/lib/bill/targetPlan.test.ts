import { describe, expect, it } from 'vitest';

import { planToTarget } from './targetPlan';
import { renderTargetPlan } from '@/lib/chat/fallback';
import type { RankedAction } from './appliances';

const action = (over: Partial<RankedAction>): RankedAction => ({
  id: 'x',
  kind: 'free',
  label: 'do a thing',
  labelUr: 'کوئی کام کریں',
  unitsSavedPerMonth: 0,
  monthlySavingPkr: 0,
  costPkr: null,
  paybackMonths: null,
  crossesBoundaryDownward: false,
  provenance: 'estimated',
  ...over,
});

/* The bill this was built against: 451 units, Rs 23,223 payable, so Rs 51.49 a
   unit all in. Asking to get to Rs 15,000 is the question that used to be
   refused outright. */
const base = { targetBillPkr: 15_000, currentBillPkr: 23_223, currentUnits: 451 };

describe('a target on the bill is answered, not refused', () => {
  it('converts the target through the household own all-in rate', () => {
    /* The whole idea. 23,223 / 451 is measured - it is on their paper, and it
       already contains GST, duty, surcharges and the TV fee at the proportion
       those actually appear on THEIR bill. Nothing about the tax layer has to
       be assumed, which is what made this answerable at all. */
    const p = planToTarget({ ...base, actions: [] });
    expect(p.allInRatePkrPerUnit).toBeCloseTo(51.49, 2);
    expect(p.targetUnits).toBe(291);
    expect(p.unitsToCut).toBe(160);
    expect(p.cutPercent).toBe(35);
  });

  it('reports a running shortfall, not just a list of savings', () => {
    // A list of savings tells you what is available. A running shortfall tells
    // you when you can stop, which is the thing actually being asked for.
    const p = planToTarget({
      ...base,
      actions: [
        action({ label: 'AC one hour less', unitsSavedPerMonth: 29, monthlySavingPkr: 1100 }),
        action({ label: 'DC fan', unitsSavedPerMonth: 26, monthlySavingPkr: 900, kind: 'investment', costPkr: [6000, 12000] }),
      ],
    });
    expect(p.steps.map((s) => s.unitsStillNeeded)).toEqual([131, 105]);
    // The money is carried through, so "and how much is that in rupees" is
    // answerable by quoting rather than by multiplying units by a rate.
    expect(p.steps.map((s) => s.monthlySavingPkr)).toEqual([1100, 900]);
    expect(p.reachable).toBe(false);
    expect(p.shortfallUnits).toBe(105);
    /* The plan used to say so in a caveat paragraph. It says so in the shape
        of the answer now: `reachesTarget` is what the reply is built from, and
        a plan that falls short reports how close it gets instead of
        apologising at length. */
    expect(p.reachesTarget).toBe(false);
  });

  it('stops walking the list once the target is met', () => {
    const p = planToTarget({
      ...base,
      actions: [
        action({ label: 'big one', unitsSavedPerMonth: 200 }),
        action({ label: 'not needed', unitsSavedPerMonth: 50 }),
      ],
    });
    expect(p.steps).toHaveLength(1);
    expect(p.reachable).toBe(true);
    expect(p.shortfallUnits).toBe(0);
  });

  it('says plainly when they are already under the target', () => {
    const p = planToTarget({ ...base, targetBillPkr: 30_000, actions: [] });
    expect(p.unitsToCut).toBe(0);
    expect(p.caveats.join(' ')).toMatch(/already at or under/i);
  });

  it('is estimated, and says why it errs low rather than high', () => {
    /* Holding the all-in rate steady while the units move is the one modelled
       step. It errs in the safe direction - fewer units also means a lower
       slab, so the real bill lands at or below this - and that has to be
       stated rather than left for the household to discover. */
    const p = planToTarget({ ...base, actions: [] });
    expect(p.provenance).toBe('estimated');
    /* It no longer SAYS this in every reply. Five identical caveats on every
       answer taught the reader to skip the end of every answer, which is where
       the plan's real limits were written. The direction of the error is
       unchanged and is documented on `allInRatePkrPerUnit`; what changed is
       that it stopped being boilerplate. */
    expect(p.caveats).toEqual([]);
  });

  it('spreads the plan instead of gutting one appliance', () => {
    /* The reply that caused this: "run the air conditioner 10.7 fewer hours a
       day, down from 14 to about 3.3". Arithmetically fine, and nobody alive
       will do it. No lever may now take more than about a third of what an
       appliance runs, and the plan reaches for other levers instead. */
    const p = planToTarget({
      ...base,
      currentBillPkr: 83_000,
      targetBillPkr: 60_000,
      currentUnits: 1600,
      actions: [],
      planAppliances: [
        { id: 'ac_1_5ton', label: 'Air conditioner, 1.5 ton', labelUr: 'اے سی', count: 1, monthlyKwh: 600, hoursPerDay: 14 },
        { id: 'ac_1ton', label: 'Air conditioner, 1 ton', labelUr: 'اے سی', count: 1, monthlyKwh: 380, hoursPerDay: 12 },
        { id: 'fan_ceiling_old', label: 'Ceiling fan, older type', labelUr: 'پنکھا', count: 4, monthlyKwh: 180, hoursPerDay: 16 },
        { id: 'light_bulb', label: 'Light bulb', labelUr: 'بلب', count: 8, monthlyKwh: 90, hoursPerDay: 17 },
        { id: 'geyser_electric', label: 'Geyser', labelUr: 'گیزر', count: 1, monthlyKwh: 120, hoursPerDay: 6 },
      ],
    });

    expect(p.levers.length).toBeGreaterThanOrEqual(3);
    expect(p.levers.length).toBeLessThanOrEqual(5);

    // No hours lever cuts more than a third.
    for (const lever of p.levers) {
      if (lever.kind !== 'hours') continue;
      const m = /for ([\d.]+) hours a day instead of ([\d.]+)/.exec(lever.label);
      expect(m, `unparsable hours label: ${lever.label}`).not.toBeNull();
      const after = Number(m![1]);
      const before = Number(m![2]);
      expect(after / before, lever.label).toBeGreaterThanOrEqual(0.66);
    }

    // And it is not four variations on one idea.
    expect(new Set(p.levers.map((l) => l.kind)).size).toBeGreaterThan(1);
  });

  it('reaches for the free levers a house with air conditioning has', () => {
    const p = planToTarget({
      ...base,
      currentBillPkr: 83_000,
      targetBillPkr: 60_000,
      currentUnits: 1600,
      actions: [],
      planAppliances: [
        { id: 'ac_1_5ton', label: 'Air conditioner, 1.5 ton', labelUr: 'اے سی', count: 3, monthlyKwh: 900, hoursPerDay: 12 },
        { id: 'geyser_electric', label: 'Geyser', labelUr: 'گیزر', count: 1, monthlyKwh: 120, hoursPerDay: 6 },
      ],
    });
    const kinds = p.levers.map((l) => l.kind);
    expect(kinds).toContain('thermostat');
    // More than one idea, not four variations on cutting hours.
    expect(new Set(kinds).size).toBeGreaterThan(1);
  });

  it('will not replace an appliance and cut its hours in the same plan', () => {
    /* Seen live: "replace the 1.5 ton air conditioner" as step one and "run the
       1.5 ton air conditioner 9.3 hours instead of 14" as step four, in one
       plan, with both savings added into the total. The claim was being made
       against the ACTION's id rather than the appliance's, so it matched
       nothing and blocked nothing. */
    const p = planToTarget({
      ...base,
      currentBillPkr: 83_000,
      targetBillPkr: 20_000,
      currentUnits: 1600,
      actions: [
        {
          id: 'upgrade_ac_1_5ton_ac_1_5ton_inverter',
          applianceId: 'ac_1_5ton',
          kind: 'investment',
          label: 'Replace a non-inverter AC with an inverter model',
          labelUr: 'انورٹر AC',
          unitsSavedPerMonth: 200,
          monthlySavingPkr: 18_000,
          costPkr: [120_000, 220_000],
          paybackMonths: [7, 13],
          crossesBoundaryDownward: false,
          provenance: 'estimated',
        },
      ],
      planAppliances: [
        { id: 'ac_1_5ton', label: 'Air conditioner, 1.5 ton', labelUr: 'اے سی', count: 1, monthlyKwh: 600, hoursPerDay: 14 },
      ],
    });
    const acLevers = p.levers.filter((l) => l.claims.includes('ac_1_5ton'));
    expect(acLevers.length, acLevers.map((l) => l.kind).join(',')).toBeLessThanOrEqual(1);
  });

  it('puts the free changes before the ones that cost six figures', () => {
    // "Replace both air conditioners, about Rs 340,000" is not step one of a
    // plan to find Rs 23,000 a month.
    const p = planToTarget({
      ...base,
      currentBillPkr: 83_000,
      targetBillPkr: 60_000,
      currentUnits: 1600,
      actions: [
        {
          id: 'upgrade_ac_1ton_ac_1ton_inverter',
          applianceId: 'ac_1ton',
          kind: 'investment',
          label: 'Replace a non-inverter AC with an inverter model',
          labelUr: 'انورٹر AC',
          unitsSavedPerMonth: 300,
          monthlySavingPkr: 30_000,
          costPkr: [100_000, 180_000],
          paybackMonths: [4, 6],
          crossesBoundaryDownward: false,
          provenance: 'estimated',
        },
      ],
      planAppliances: [
        { id: 'ac_1_5ton', label: 'Air conditioner, 1.5 ton', labelUr: 'اے سی', count: 1, monthlyKwh: 600, hoursPerDay: 14 },
        { id: 'ac_1ton', label: 'Air conditioner, 1 ton', labelUr: 'اے سی', count: 1, monthlyKwh: 380, hoursPerDay: 12 },
      ],
    });
    // Even though the swap saves the most, something free leads.
    expect(p.levers[0]!.kind).not.toBe('swap');
  });

  it('never spends the same appliance twice', () => {
    /* "Run the geyser four hours instead of six" and "put the geyser on a
       timer" are the same units counted twice, and a plan claiming both has
       inflated its own total. */
    const p = planToTarget({
      ...base,
      currentBillPkr: 83_000,
      targetBillPkr: 20_000,
      currentUnits: 1600,
      actions: [],
      planAppliances: [
        { id: 'geyser_electric', label: 'Geyser', labelUr: 'گیزر', count: 1, monthlyKwh: 300, hoursPerDay: 8 },
        { id: 'water_motor', label: 'Water motor', labelUr: 'موٹر', count: 1, monthlyKwh: 60, hoursPerDay: 2 },
      ],
    });
    const claimed = p.levers.flatMap((l) => l.claims);
    expect(claimed.length, claimed.join(',')).toBe(new Set(claimed).size);
  });

  it('offers moving the hour, not only cutting it, on a time-of-use meter', () => {
    /* The lever that saves money without saving a single unit. A plan
       denominated in units cannot see it, which is why the plan is built in
       rupees now. */
    const appliances = [
      { id: 'iron', label: 'Iron', labelUr: 'استری', count: 1, monthlyKwh: 60, hoursPerDay: 1 },
      { id: 'washing_machine', label: 'Washing machine', labelUr: 'واشنگ مشین', count: 1, monthlyKwh: 40, hoursPerDay: 1 },
    ];
    const flat = planToTarget({ ...base, actions: [], planAppliances: appliances });
    const tou = planToTarget({
      ...base,
      actions: [],
      planAppliances: appliances,
      context: { touShiftValuePkrPerUnit: 12.32 },
    });
    expect(flat.levers.map((l) => l.kind)).not.toContain('shift_peak');
    expect(tou.levers.map((l) => l.kind)).toContain('shift_peak');
    // It moves units rather than removing them, so it saves none.
    expect(tou.levers.find((l) => l.kind === 'shift_peak')!.unitsSavedPerMonth).toBe(0);
  });

  it('offers midday running only to a house with panels', () => {
    const appliances = [
      { id: 'washing_machine', label: 'Washing machine', labelUr: 'واشنگ مشین', count: 1, monthlyKwh: 60, hoursPerDay: 1 },
    ];
    const none = planToTarget({ ...base, actions: [], planAppliances: appliances });
    const solar = planToTarget({
      ...base,
      actions: [],
      planAppliances: appliances,
      context: { solarKwp: 5, exportCreditPkrPerUnit: 11 },
    });
    expect(none.levers.map((l) => l.kind)).not.toContain('shift_solar');
    expect(solar.levers.map((l) => l.kind)).toContain('shift_solar');
  });

  it('stops at the target instead of sailing past it', () => {
    /* Reported from a real bill. Asked to reach Rs 15,000 from Rs 23,233, a
       gap of Rs 8,233, the plan returned Rs 15,166 of savings and announced
       the bill would land at Rs 8,067. Somebody who names a target is telling
       you where to stop. */
    const p = planToTarget({
      ...base,
      currentBillPkr: 23_233,
      targetBillPkr: 15_000,
      currentUnits: 451,
      actions: [],
      planAppliances: [
        { id: 'ac_1_5ton_inverter', label: 'Air conditioner, 1.5 ton inverter', labelUr: 'اے سی', count: 1, monthlyKwh: 552, hoursPerDay: 19 },
        { id: 'fan_ceiling_old', label: 'Ceiling fan, older type', labelUr: 'پنکھا', count: 1, monthlyKwh: 45, hoursPerDay: 12 },
        { id: 'iron', label: 'Iron', labelUr: 'استری', count: 1, monthlyKwh: 30, hoursPerDay: 1 },
      ],
    });
    // Never more than a whisker past the number they asked for.
    expect(p.totalMonthlySavingPkr).toBeLessThanOrEqual(p.gapPkr * 1.2);
    expect(p.reachedBillPkr).toBeGreaterThan(14_000);
  });

  it('never cuts an appliance to a figure nobody would follow', () => {
    // 19 hours of air conditioning down to 12.7 is arithmetic, not advice.
    const p = planToTarget({
      ...base,
      currentBillPkr: 23_233,
      targetBillPkr: 20_000,
      currentUnits: 451,
      actions: [],
      planAppliances: [
        { id: 'ac_1_5ton_inverter', label: 'Air conditioner, 1.5 ton inverter', labelUr: 'اے سی', count: 1, monthlyKwh: 552, hoursPerDay: 19 },
      ],
    });
    for (const lever of p.levers) {
      if (lever.kind !== 'hours') continue;
      const m = /for ([\d.]+) hours a day instead of ([\d.]+)/.exec(lever.label)!;
      expect(Number(m[1]) / Number(m[2]), lever.label).toBeGreaterThanOrEqual(0.66);
    }
  });

  it('does not tell anybody to run their fridge fewer hours', () => {
    /* A refrigerator's hours are a duty cycle, not a decision. The plan was
       offering "run the refrigerator for 8.5 hours a day instead of 9". */
    const p = planToTarget({
      ...base,
      currentBillPkr: 23_233,
      targetBillPkr: 20_000,
      currentUnits: 451,
      actions: [],
      planAppliances: [
        { id: 'fridge', label: 'Refrigerator', labelUr: 'فرج', count: 1, monthlyKwh: 120, hoursPerDay: 9 },
        { id: 'freezer', label: 'Deep freezer', labelUr: 'فریزر', count: 1, monthlyKwh: 110, hoursPerDay: 9 },
      ],
    });
    for (const lever of p.levers) {
      expect(lever.kind, lever.label).not.toBe('hours');
    }
  });

  it('will not tell them to run the same load at midday AND at midnight', () => {
    /* Both shift levers move the same appliances to different times, and the
       plan was taking both and adding the savings together. */
    const p = planToTarget({
      ...base,
      currentBillPkr: 23_233,
      targetBillPkr: 12_000,
      currentUnits: 451,
      actions: [],
      context: { touShiftValuePkrPerUnit: 12.32, solarKwp: 5, exportCreditPkrPerUnit: 11 },
      planAppliances: [
        { id: 'iron', label: 'Iron', labelUr: 'استری', count: 1, monthlyKwh: 60, hoursPerDay: 1 },
        { id: 'washing_machine', label: 'Washing machine', labelUr: 'واشنگ مشین', count: 1, monthlyKwh: 40, hoursPerDay: 1 },
      ],
    });
    const shifts = p.levers.filter((l) => l.kind === 'shift_peak' || l.kind === 'shift_solar');
    expect(shifts.length, shifts.map((l) => l.kind).join(',')).toBeLessThanOrEqual(1);
  });

  it('names the peak window when it knows it', () => {
    const p = planToTarget({
      ...base,
      currentBillPkr: 23_233,
      targetBillPkr: 12_000,
      currentUnits: 451,
      actions: [],
      context: { touShiftValuePkrPerUnit: 12.32, peakWindow: { start: '7pm', end: '11pm' } },
      planAppliances: [
        { id: 'iron', label: 'Iron', labelUr: 'استری', count: 1, monthlyKwh: 60, hoursPerDay: 1 },
      ],
    });
    const shift = p.levers.find((l) => l.kind === 'shift_peak');
    // "late at night" is a mood. The window is published and we have it.
    expect(shift?.label).toContain('7pm');
    expect(shift?.label).toContain('11pm');
  });

  it('writes the plan out so the steps add up to the total', () => {
    /* The reply quoted the planner's correct total over a list of steps it had
       invented. The steps are the part a household acts on, so the plan is
       rendered from the levers rather than described to a model. */
    const p = planToTarget({
      ...base,
      currentBillPkr: 23_233,
      targetBillPkr: 15_000,
      currentUnits: 451,
      actions: [],
      planAppliances: [
        { id: 'ac_1_5ton_inverter', label: 'Air conditioner, 1.5 ton inverter', labelUr: 'اے سی', count: 1, monthlyKwh: 552, hoursPerDay: 19 },
        { id: 'iron', label: 'Iron', labelUr: 'استری', count: 1, monthlyKwh: 30, hoursPerDay: 1 },
      ],
    });
    const written = renderTargetPlan(p)!;
    expect(written).not.toBeNull();

    // Every rupee figure printed as a step saving must sum to the stated total.
    // Array.from, not a spread: this project targets ES5 and an iterator
    // spread does not survive the downlevel.
    const steps = Array.from(written.matchAll(/^\d+\..*?Saves about Rs ([\d,]+)/gm)).map((m) =>
      Number(m[1]!.replace(/,/g, '')),
    );
    // "That cuts about Rs N off, bringing your bill to about Rs M."
    const total = Number(/cuts about Rs ([\d,]+) off/.exec(written)![1].replace(/,/g, ''));
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.reduce((a, b) => a + b, 0)).toBe(total);

    /* And both numbers are named. "Total saving" was read by a household as
       their new bill, so the line has to say which is which. */
    expect(written).toMatch(/cuts about Rs [\d,]+ off/);
    expect(written).toMatch(/bringing your bill to about Rs [\d,]+/);
  });

  it('says how close it gets when the target is out of reach', () => {
    const p = planToTarget({
      ...base,
      currentBillPkr: 83_000,
      targetBillPkr: 20_000,
      currentUnits: 1600,
      actions: [],
      planAppliances: [
        { id: 'fan_ceiling_old', label: 'Ceiling fan, older type', labelUr: 'پنکھا', count: 2, monthlyKwh: 90, hoursPerDay: 14 },
      ],
    });
    expect(p.reachesTarget).toBe(false);
    // The useful half: not "cannot", but "here is where you land".
    expect(p.reachedBillPkr).toBeLessThan(83_000);
    expect(p.reachedBillPkr).toBeGreaterThan(20_000);
    expect(p.totalMonthlySavingPkr).toBeGreaterThan(0);
  });

  it('refuses nonsense rather than returning a nonsense plan', () => {
    expect(() => planToTarget({ ...base, currentUnits: 0, actions: [] })).toThrow(RangeError);
    expect(() => planToTarget({ ...base, targetBillPkr: -1, actions: [] })).toThrow(RangeError);
  });
});

describe('the plan closes the gap instead of giving up on it', () => {
  /* The reported failure, with the household's own figures: 451 units, a bill
     of Rs 23,223, a target of Rs 15,000. The ranked changes are worth 65 units
     against a 160-unit target, and the plan used to stop there and say so -
     leaving the reader with a plan that admitted it did not work and no
     instruction for the remaining 95 units. */
  const real = {
    targetBillPkr: 15000,
    currentBillPkr: 23223,
    currentUnits: 451,
    actions: [
      action({ label: 'Run the air conditioner one hour less', unitsSavedPerMonth: 29, monthlySavingPkr: 1091 }),
      action({ label: 'Replace the old ceiling fan with a DC fan', unitsSavedPerMonth: 26, monthlySavingPkr: 978, kind: 'cheap', costPkr: [6000, 12000] }),
      action({ label: 'Replace the old tube light with LED', unitsSavedPerMonth: 10, monthlySavingPkr: 376, kind: 'cheap', costPkr: [400, 900] }),
    ],
    appliances: [
      { label: 'Air conditioner, 1.5 ton inverter', monthlyKwh: 465, hoursPerDay: 16 },
      { label: 'Ceiling fan, older type', monthlyKwh: 43, hoursPerDay: 12 },
      { label: 'Refrigerator', monthlyKwh: 41, hoursPerDay: 9 },
    ],
  };

  it('turns the leftover units into hours off the biggest consumer', () => {
    const p = planToTarget(real);
    expect(p.closingSteps.length).toBeGreaterThan(0);
    const first = p.closingSteps[0]!;
    expect(first.applianceLabel).toMatch(/air conditioner/i);
    // 95 units left, and the AC costs 465/16 = 29.06 units per hour a day.
    expect(first.hoursPerDayToDrop).toBeCloseTo(3.3, 1);
    expect(first.hoursPerDayAfter).toBeCloseTo(12.7, 1);
  });

  it('actually reaches the target, and says so', () => {
    const p = planToTarget(real);
    expect(p.reachable).toBe(true);
    expect(p.shortfallUnits).toBe(0);
    const total =
      p.unitsCoveredBySteps + p.closingSteps.reduce((s, c) => s + c.unitsSavedPerMonth, 0);
    expect(total).toBeGreaterThanOrEqual(p.unitsToCut - 1);
  });

  it('never drives an appliance below zero hours', () => {
    // A target so deep that one appliance cannot absorb it spills onto the next
    // and stops at zero rather than inventing negative hours.
    const p = planToTarget({ ...real, targetBillPkr: 1000 });
    for (const c of p.closingSteps) {
      expect(c.hoursPerDayAfter).toBeGreaterThanOrEqual(0);
      expect(c.hoursPerDayToDrop).toBeLessThanOrEqual(
        real.appliances.find((a) => a.label === c.applianceLabel)!.hoursPerDay + 0.05,
      );
    }
  });

  it('admits when even zero hours does not get there', () => {
    /* A target below what this household can reach by using less. The
       appliances on file are worth ~90 units against a cut of 432, so turning
       every one of them off still misses - and saying that plainly is the
       honest answer, where a list of steps that quietly stops short is not. */
    const p = planToTarget({
      ...real,
      targetBillPkr: 1000,
      appliances: [
        { label: 'Ceiling fan, older type', monthlyKwh: 43, hoursPerDay: 12 },
        { label: 'Refrigerator', monthlyKwh: 41, hoursPerDay: 9 },
      ],
    });
    expect(p.reachable).toBe(false);
    expect(p.shortfallUnits).toBeGreaterThan(0);
    expect(p.reachesTarget).toBe(false);
  });

  it('says which basis priced the hour-based steps', () => {
    // They are priced at the all-in rate and the ranked steps off the tariff,
    // and a reader comparing the two per unit deserves to know why they differ.
    const p = planToTarget(real);
    expect(p.closingSteps.every((c) => c.pricedAt === 'all-in rate')).toBe(true);
  });

  it('leaves a plan the ranked steps already close alone', () => {
    const p = planToTarget({
      ...real,
      targetBillPkr: 22000,
      appliances: real.appliances,
    });
    expect(p.reachable).toBe(true);
    expect(p.closingSteps).toHaveLength(0);
  });
});
