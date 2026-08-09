import { describe, expect, it } from 'vitest';

import { executeTool } from './tools';
import type { HouseholdContext } from './context';

const household: HouseholdContext = {
  source: 'form',
  capturedAt: '2026-08-08T00:00:00.000Z',
  household: {
    city: 'Lahore',
    monthlyUnits: 420,
    status: 'unprotected',
    sanctionedLoadKw: 5,
    occupancy: 'someone_home',
    connectionPhase: 'three',
  },
  billMonth: 6,
  billAmountPkr: null,
  hasTouMeter: false,
  daysElapsed: null,
  inventory: [],
};

interface TrimmedSize {
  kwp: number;
  upfrontCostPkr: [number, number];
  annualNetBenefitPkr: number;
  paybackYears: [number | null, number | null];
  monthly?: unknown;
  annualGenerationKwh?: number;
}

function solar() {
  return executeTool('adviseSolarBothPaths', {}, household) as {
    gridTied: { recommended: TrimmedSize | null; sizes: TrimmedSize[] };
    independent: { recommended: TrimmedSize | null; sizes: TrimmedSize[] };
    comparison: { verdict: string; headline: string };
  };
}

describe('the solar tool result is trimmed for the conversation', () => {
  it('keeps every field on the recommended size', () => {
    // This is the system being discussed. A question about how it does in
    // January is a fair one, and answering it needs the monthly flows.
    const { gridTied, independent } = solar();
    for (const rec of [gridTied.recommended, independent.recommended]) {
      if (!rec) continue;
      expect(rec.monthly).toBeDefined();
      expect((rec.monthly as unknown[]).length).toBe(12);
      expect(rec.annualGenerationKwh).toBeDefined();
    }
  });

  it('reduces every candidate in the sweep to the four fields worth mentioning', () => {
    // Including the recommended one, which is carried in full under
    // `recommended`. Sending it at full detail twice cost 6,180 characters a
    // call and put the same system in front of the model as if it were two.
    const { gridTied, independent } = solar();
    for (const path of [gridTied, independent]) {
      for (const s of path.sizes) {
        expect(Object.keys(s).sort()).toEqual([
          'annualNetBenefitPkr',
          'kwp',
          'paybackYears',
          'upfrontCostPkr',
        ]);
      }
    }
  });

  it('leaves the verdict untouched, because that is the answer', () => {
    const { comparison } = solar();
    expect(comparison.verdict).toBeTruthy();
    expect(comparison.headline).toBeTruthy();
  });

  it('stays small enough to ask more than once a day', () => {
    // Measured before trimming: 104,161 characters, about 29,000 tokens, of
    // which 67,242 characters were monthly flows on sizes we were not
    // recommending. One solar question cost five cents against a one-dollar
    // daily cap. The ceiling here is generous but it is the thing that stops
    // this quietly growing back.
    const chars = JSON.stringify(solar()).length;
    expect(chars).toBeLessThan(16_000);
  });

  it('still gives the model enough numbers to compare sizes', () => {
    // The trim must not go so far that the model cannot say "a bigger one pays
    // back more slowly, and here is by how much".
    const { independent } = solar();
    expect(independent.sizes.length).toBeGreaterThan(3);
    for (const s of independent.sizes) {
      expect(typeof s.kwp).toBe('number');
      expect(typeof s.annualNetBenefitPkr).toBe('number');
      expect(s.upfrontCostPkr).toHaveLength(2);
      expect(s.paybackYears).toHaveLength(2);
    }
  });
});
