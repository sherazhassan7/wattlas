import { describe, expect, it } from 'vitest';

import { ToolError, executeTool } from './tools';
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

describe('peak hours are offered as tentative, never as fact', () => {
  /* The notified schedule does not carry peak windows - 2026-CY.json has an
     empty array with _confidence "none" - and the secondary sources that do
     publish them disagree about high summer. Silence was the old answer and it
     was not a good one: a household on a TOU meter genuinely needs to know
     roughly when peak falls. So the tool answers, and everything about the
     shape of what it returns is designed to stop that answer hardening into a
     fact on the way to the reader. */
  const tou: HouseholdContext = {
    ...household,
    hasTouMeter: true,
    household: { ...household.household, city: 'Lahore' },
  };

  it('refuses outright for an ordinary meter', () => {
    // Not a hedge, a refusal. On a flat tariff the hour makes no difference at
    // all, so time-shifting advice costs effort and saves nothing.
    expect(() => executeTool('peakHourWindows', {}, household)).toThrow(ToolError);
  });

  it('names the DISCO it resolved and the sources it used', () => {
    const r = executeTool('peakHourWindows', {}, tou) as Record<string, unknown>;
    expect(r.disco).toBe('LESCO');
    expect(r.confidence).toBe('low');
    expect(r.provenance).toBe('estimated');
    expect(Array.isArray(r.sources) && (r.sources as unknown[]).length).toBeGreaterThan(0);
    for (const src of r.sources as { publisher: string; primary: boolean }[]) {
      expect(src.publisher).toBeTruthy();
      // If a primary source ever turns up, this test should be revisited along
      // with the caveats - not silently left asserting the old caveat.
      expect(src.primary).toBe(false);
    }
  });

  it('says out loud that this is not in the notified schedule', () => {
    const r = executeTool('peakHourWindows', {}, tou) as { caveats: string[] };
    expect(r.caveats.join(' ')).toMatch(/not in the notified schedule/i);
    expect(r.caveats.join(' ')).toMatch(/DISCO is the only authority/i);
  });

  it('carries the disagreement into summer rather than picking a side', () => {
    const summer = { ...tou, billMonth: 7 };
    const r = executeTool('peakHourWindows', {}, summer) as Record<string, unknown>;
    expect(r.season).toBe('summer');
    expect(r.alternativeSummerWindow).toBeTruthy();
  });

  it('gives K-Electric its half hour', () => {
    const khi = { ...tou, household: { ...tou.household, city: 'Karachi' } };
    const r = executeTool('peakHourWindows', {}, khi) as { disco: string; peakStart: string };
    expect(r.disco).toBe('KE');
    expect(r.peakStart).toBe('18:30');
  });

  it('admits when a city is not mapped instead of guessing one', () => {
    const nowhere = { ...tou, household: { ...tou.household, city: 'Gilgit' } };
    const r = executeTool('peakHourWindows', {}, nowhere) as { disco: string };
    expect(r.disco).toBe('unknown');
  });
});
