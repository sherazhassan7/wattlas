import { describe, expect, it } from 'vitest';

import { templateFromToolResults } from './fallback';

const charges = (units: number) => ({
  name: 'computeTariffCharges',
  result: { units, energyChargePkr: 16965, fixedChargePkr: 1688, provenance: 'derived' },
});

describe('the fallback template says each thing once', () => {
  it('does not repeat a paragraph when a tool ran more than once', () => {
    /* Reported as the assistant "hallucinating at the end": four identical
       paragraphs in a row. The cause was one paragraph per TOOL RESULT, and a
       tool can legitimately run several times in a turn - the preflight runs
       computeTariffCharges before the model speaks and the model then calls it
       again itself. */
    const out = templateFromToolResults([charges(451), charges(451), charges(451), charges(451)]);
    const occurrences = out.text.split('your energy charge is').length - 1;
    expect(occurrences).toBe(1);
  });

  it('does not repeat it even when the runs differ', () => {
    // Two different unit counts render two different sentences, and printing
    // both side by side without explanation is worse than printing one.
    const out = templateFromToolResults([charges(451), charges(798)]);
    expect(out.text.split('your energy charge is').length - 1).toBe(1);
  });

  it('still carries the other tools alongside it', () => {
    const out = templateFromToolResults([
      charges(451),
      charges(451),
      { name: 'slabHeadroom', result: { unitsToBoundary: 49, costOfCrossingPkr: 1200 } },
    ]);
    expect(out.substantive).toBe(true);
    expect(out.text).toMatch(/energy charge/);
    expect(out.text).toMatch(/49 units below/);
  });

  it('is honest when there is nothing to render', () => {
    const out = templateFromToolResults([{ name: 'peakHourWindows', result: { peakStart: '19:00' } }]);
    expect(out.substantive).toBe(false);
  });
});
