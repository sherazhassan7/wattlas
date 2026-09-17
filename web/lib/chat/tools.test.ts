import { describe, expect, it } from 'vitest';

import { ToolError, executeTool } from './tools';
import type { HouseholdContext } from './context';

const household: HouseholdContext = {
  source: 'form',
  assumed: [],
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

  it('does not ship the engine\'s Urdu twins to the model', () => {
    /* The engine writes its prose twice so the results page can be read in
       either language. Sending both to the model doubled the payload of every
       solar question and bought nothing: it is told which language to answer
       in and writes its own sentences. This is what caught it - the size test
       above went from 12k to 17k characters the moment the twins landed. */
    const json = JSON.stringify(solar());
    expect(json).not.toMatch(/"[a-zA-Z]+Ur"\s*:/);
    // And nothing Urdu reached it by another name either.
    expect(json).not.toMatch(/[؀-ۿ]/);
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

  /* These three used to assert the opposite: that the tool hedged every field,
     called the window tentative and sent the household off to ask their DISCO.
     That was correct while the only evidence was two bill sites that disagreed
     with each other. A primary source exists now - PITC publishes the timing
     table on the portal that serves the bills, for every ex-WAPDA DISCO - so
     the contract is the one the old test asked for in its own comment: "if a
     primary source ever turns up, this test should be revisited along with the
     caveats, not silently left asserting the old caveat." */
  it('names the DISCO and the source it took the window from', () => {
    const r = executeTool('peakHourWindows', {}, tou) as Record<string, unknown>;
    expect(r.disco).toBe('LESCO');
    expect(r.provenance).toBe('derived');
    const src = r.source as { publisher: string; url: string | null; primary: boolean };
    expect(src.publisher).toMatch(/PITC/i);
    expect(src.primary).toBe(true);
    expect(src.url).toBeTruthy();
  });

  it('states the window plainly, in words a reply can use', () => {
    const summer = { ...tou, billMonth: 7 };
    const r = executeTool('peakHourWindows', {}, summer) as Record<string, unknown>;
    expect(r.peakStart).toBe('19:00');
    expect(r.peakEnd).toBe('23:00');
    expect(r.peakWindowSpoken).toBe('7pm to 11pm');
    expect(String(r.sayThis)).toMatch(/7pm to 11pm/);
    expect(String(r.sayThis)).toMatch(/PITC/i);
    // No hedge left anywhere in what it hands the model.
    const blob = JSON.stringify(r);
    expect(blob).not.toMatch(/tentative|only authority|no primary source/i);
  });

  it('still refuses to price a load shift off these times', () => {
    // The window is published; how many units a household would actually move
    // is not. That distinction is the whole reason touSplit exists.
    const r = executeTool('peakHourWindows', {}, tou) as { caveats: string[] };
    expect(r.caveats.join(' ')).toMatch(/do not put a rupee figure/i);
    expect(r.caveats.join(' ')).toMatch(/touSplit/);
  });

  it('gives all four seasons, so "when does this change" needs no second call', () => {
    const r = executeTool('peakHourWindows', {}, tou) as {
      allSeasons: { months: number[]; window: string }[];
    };
    expect(r.allSeasons).toHaveLength(4);
    expect(r.allSeasons.flatMap((s) => s.months).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    ]);
  });

  it('reads K-Electric off its own published table, not an offset', () => {
    // Karachi is outside the PITC billing system, so it is a different source
    // as well as a different window.
    const khi = { ...tou, household: { ...tou.household, city: 'Karachi' } };
    // Both of K-Electric's bands, stated rather than inherited from the fixture.
    const july = executeTool('peakHourWindows', {}, { ...khi, billMonth: 7 }) as {
      disco: string;
      peakStart: string;
      peakEnd: string;
      source: { publisher: string };
    };
    expect(july.disco).toBe('KE');
    expect(july.peakStart).toBe('18:30');
    expect(july.peakEnd).toBe('22:30');
    expect(july.source.publisher).toMatch(/K-Electric/i);

    const january = executeTool('peakHourWindows', {}, { ...khi, billMonth: 1 }) as {
      peakStart: string;
    };
    expect(january.peakStart).toBe('18:00');

    // And it is genuinely a different window from the ex-WAPDA table in July,
    // which is 7pm there. A regression that dropped the KE table would land
    // Karachi on 19:00 and this is what would catch it.
    const lhr = executeTool('peakHourWindows', {}, { ...tou, billMonth: 7 }) as {
      peakStart: string;
    };
    expect(lhr.peakStart).toBe('19:00');
  });

  it('admits when a city is not mapped instead of guessing one', () => {
    const nowhere = { ...tou, household: { ...tou.household, city: 'Gilgit' } };
    const r = executeTool('peakHourWindows', {}, nowhere) as { disco: string };
    expect(r.disco).toBe('unknown');
  });
});

describe('a hypothetical unit count is honoured, time-of-use included', () => {
  /* THE BUG THIS PINS. `computeInput` passed a TOU household's two meter
     registers straight through, so the `units` override was accepted and then
     ignored: "what would I pay at 820 units" came back priced at the 338 + 113
     they actually recorded. The model asked the right question and got a
     confidently wrong answer to it, every time, for exactly the households
     where the hour matters most. */
  const tou: HouseholdContext = {
    ...household,
    hasTouMeter: true,
    household: {
      ...household.household,
      city: 'Lahore',
      monthlyUnits: 451,
      meterType: 'tou',
      offPeakUnits: 338,
      peakUnits: 113,
    },
  };

  it('prices the number it was given, not the one on the meter', () => {
    const asked = executeTool('computeTariffCharges', { units: 820 }, tou) as {
      units: number;
      energyChargePkr: number;
    };
    const actual = executeTool('computeTariffCharges', {}, tou) as {
      units: number;
      energyChargePkr: number;
    };
    expect(asked.units).toBe(820);
    expect(actual.units).toBe(451);
    expect(asked.energyChargePkr).toBeGreaterThan(actual.energyChargePkr);
  });

  it('keeps their own peak share, and says that it did', () => {
    const r = executeTool('computeTariffCharges', { units: 820 }, tou) as {
      hypothetical: boolean;
      assumedOffPeakUnits: number;
      assumedPeakUnits: number;
      note: string;
    };
    expect(r.hypothetical).toBe(true);
    // 338 of 451 is 74.9 per cent off-peak; the same share of 820.
    expect(r.assumedOffPeakUnits + r.assumedPeakUnits).toBe(820);
    expect(r.assumedOffPeakUnits / 820).toBeCloseTo(338 / 451, 2);
    expect(r.note).toMatch(/same peak-to-off-peak split/i);
  });

  it('says nothing about assumptions when no override was given', () => {
    const r = executeTool('computeTariffCharges', {}, tou) as Record<string, unknown>;
    expect(r.hypothetical).toBeUndefined();
  });

  it('still honours an override on an ordinary meter', () => {
    const r = executeTool('computeTariffCharges', { units: 300 }, household) as { units: number };
    expect(r.units).toBe(300);
  });
});
