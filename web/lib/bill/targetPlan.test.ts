import { describe, expect, it } from 'vitest';

import { planToTarget } from './targetPlan';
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
    expect(p.caveats.join(' ')).toMatch(/do not close the whole gap/i);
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
    expect(p.caveats.join(' ')).toMatch(/at or below this estimate/i);
    expect(p.caveats.join(' ')).toMatch(/plan for the units, not a promise/i);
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
    expect(p.caveats.join(' ')).toMatch(/running everything on the list to zero/i);
  });

  it('says which basis priced the hour-based steps', () => {
    // They are priced at the all-in rate and the ranked steps off the tariff,
    // and a reader comparing the two per unit deserves to know why they differ.
    const p = planToTarget(real);
    expect(p.closingSteps.every((c) => c.pricedAt === 'all-in rate')).toBe(true);
    expect(p.caveats.join(' ')).toMatch(/priced at your own all-in rate/i);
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
