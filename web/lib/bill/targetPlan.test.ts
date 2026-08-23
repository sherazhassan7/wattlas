import { describe, expect, it } from 'vitest';

import { planToTarget } from './targetPlan';
import type { RankedAction } from './appliances';

const action = (over: Partial<RankedAction>): RankedAction => ({
  id: 'x',
  kind: 'free',
  label: 'do a thing',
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
