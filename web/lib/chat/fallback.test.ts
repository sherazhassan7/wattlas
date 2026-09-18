import { describe, expect, it } from 'vitest';

import { templateFromToolResults, tidyMarkup } from './fallback';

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

describe('tidyMarkup keeps only the markup the bubble can draw', () => {
  /* The bubble renders exactly two things now: **bold** and line breaks. This
     function is the other half of that contract - it takes out everything the
     renderer would otherwise hand to the reader as literal characters. */

  it('keeps bold, because the bubble renders it', () => {
    expect(tidyMarkup('Your bill is **Rs 8,970** this month.')).toBe(
      'Your bill is **Rs 8,970** this month.',
    );
  });

  it('leaves the figure inside the bold untouched', () => {
    // The chips are matched against the reply by literal token, so a figure
    // that changed shape here would silently lose its provenance label.
    expect(tidyMarkup('**Rs 8,970.10**')).toContain('Rs 8,970.10');
  });

  it('removes the emphasis forms the renderer does not know', () => {
    expect(tidyMarkup('__bold__ and *italic* both go')).toBe('bold and italic both go');
  });

  it('removes headings and bullets', () => {
    expect(tidyMarkup('# Summary\n- one\n* two')).toBe('Summary\none\ntwo');
  });

  it('keeps the line breaks that carry a list', () => {
    // The prompt tells him to write short lines instead of bullets, so the
    // breaks are the list. Collapsing them would collapse the answer.
    expect(tidyMarkup('Fan hours down.\nAC at 26.').split('\n')).toHaveLength(2);
  });
});

describe('tidyMarkup takes out dashes used as punctuation', () => {
  /* The prompt asks for none. The model complied in four replies out of five,
     which is exactly the kind of rule that needs a deterministic backstop. */

  it('replaces an em dash with a comma', () => {
    expect(tidyMarkup('Replace the AC—it pays back in a year.')).toBe(
      'Replace the AC, it pays back in a year.',
    );
  });

  it('replaces a spaced hyphen standing in for one', () => {
    expect(tidyMarkup('Start with the geyser - one hour less is easy.')).toBe(
      'Start with the geyser, one hour less is easy.',
    );
  });

  it('leaves a hyphenated word alone', () => {
    expect(tidyMarkup('Your time-of-use meter has two rates.')).toContain('time-of-use');
  });

  it('leaves a numeric range alone', () => {
    /* The dash rule must not touch a range. "6 - 12 months" becoming
       "6, 12 months" changes what the figure says, and these appear in every
       payback sentence the assistant writes. */
    expect(tidyMarkup('It pays back in 6 - 12 months.')).toContain('6 - 12 months');
    expect(tidyMarkup('Rs 120,000 - Rs 220,000 fitted.')).toContain('120,000 - Rs 220,000');
  });

  it('leaves a minus sign alone', () => {
    expect(tidyMarkup('The adjustment is -1.99 per unit.')).toContain('-1.99');
  });
});
