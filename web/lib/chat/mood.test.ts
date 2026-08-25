import { describe, expect, it } from 'vitest';

import { moodFromSource, moodFromToolResults } from './mood';

describe('the face Bijli Baba wears', () => {
  it('rests when no tool ran', () => {
    expect(moodFromToolResults([])).toBe('rest');
  });

  it('is pleased when a target is reachable', () => {
    expect(moodFromToolResults([{ reachable: true, unitsToCut: 90 }])).toBe('pleased');
  });

  it('is concerned when the plan does not close the gap', () => {
    expect(moodFromToolResults([{ reachable: false, shortfallUnits: 40 }])).toBe('concerned');
  });

  it('finds the signal nested inside a tool result', () => {
    expect(moodFromToolResults([{ plan: { steps: [], reachable: true } }])).toBe('pleased');
  });

  /* Relative, because the real question is whether they will cross before the
     month is out, and that depends on how fast they use units. */
  it('is concerned when a slab boundary is close relative to the month', () => {
    expect(moodFromToolResults([{ unitsToBoundary: 12 }], { monthlyUnits: 271 })).toBe('concerned');
  });

  it('is more concerned by the same headroom on a heavier bill, not less', () => {
    expect(moodFromToolResults([{ unitsToBoundary: 12 }], { monthlyUnits: 900 })).toBe('concerned');
  });

  it('rests when the headroom is a comfortable share of the month', () => {
    expect(moodFromToolResults([{ unitsToBoundary: 120 }], { monthlyUnits: 271 })).toBe('rest');
  });

  it('needs the month to judge a boundary at all', () => {
    expect(moodFromToolResults([{ unitsToBoundary: 12 }])).toBe('rest');
  });

  it('is pleased when there is real money in the ranked actions', () => {
    expect(moodFromToolResults([{ combinedMonthlySavingPkr: 3912 }])).toBe('pleased');
  });

  it('rests when the ranked actions are worth nothing', () => {
    expect(moodFromToolResults([{ combinedMonthlySavingPkr: 0 }])).toBe('rest');
  });

  /* A plan outranks a saving: it is the answer to the question they asked. */
  it('lets a failed target outrank an available saving', () => {
    expect(
      moodFromToolResults([{ combinedMonthlySavingPkr: 3912 }, { reachable: false }]),
    ).toBe('concerned');
  });

  it('does not pull a face at a refusal', () => {
    expect(moodFromSource('refusal')).toBe('rest');
    expect(moodFromSource('canned')).toBe('rest');
  });

  it('is concerned when the chat itself has failed', () => {
    expect(moodFromSource('limit')).toBe('concerned');
    expect(moodFromSource('error')).toBe('concerned');
  });
});
