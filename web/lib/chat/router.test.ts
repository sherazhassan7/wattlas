import { describe, expect, it } from 'vitest';

import { allCannedAnswers, route } from './router';
import { buildAllowed, guardReply } from './guard';
import { configNumbers } from './configNumbers';
import { findJargon } from './prompt';

describe('the regex router', () => {
  it('answers the commonest questions with no provider call', () => {
    expect(route('what is a unit')?.id).toBe('what-is-a-unit');
    expect(route('What does slab mean?')?.id).toBe('what-is-a-slab');
    expect(route('what is sanctioned load')?.id).toBe('sanctioned-load');
    expect(route('what is FPA on my bill')?.id).toBe('what-is-fpa');
    expect(route('what is MDI')?.id).toBe('mdi');
    expect(route('who do I contact about a billing problem')?.id).toBe('billing-problem');
  });

  it('matches Roman Urdu spelling variants', () => {
    // There is no correct spelling to match against, so stems and variants are
    // the whole design. All three of these are the same question.
    expect(route('unit ka kya matlab hai')?.id).toBe('what-is-a-unit');
    expect(route('bijli ka bill kaise kam karun')?.id).toBe('lower-my-bill');
    expect(route('bill kam karne ka tarika')?.id).toBe('lower-my-bill');
  });

  it('does not match "unit" inside another word', () => {
    // Naive substring search fires on "community". Stems are anchored to the
    // start of a token for exactly this reason.
    expect(route('community solar')).toBeNull();
  });

  it('sends the protected-status duration question to the unresolved answer', () => {
    // This must NOT land on the general protected-vs-unprotected explainer,
    // which would answer a question the notified documents do not settle.
    const hit = route('how many months do I lose protected status for');
    expect(hit?.id).toBe('lookback');
    expect(hit?.answer).toMatch(/not settled|will not guess/i);
    expect(hit?.answer).not.toMatch(/\b(six|three|two|one|twelve)\s+months?\b/i);
  });

  it('falls through to the provider on anything it does not recognise', () => {
    expect(route('should I buy a heat pump for my flat in Lahore')).toBeNull();
    expect(route('')).toBeNull();
  });

  it('does not hand a glossary entry to a long, specific question', () => {
    // Found live. This contains "unit" and "what", so every trigger group for
    // the what-is-a-unit entry matched, and a household asking where their
    // money goes was told what a kilowatt-hour is. Confidently off-topic is the
    // worst thing this layer can do, because it is also free and instant.
    expect(
      route(
        'I use about 271 units a month on a 3 kW connection in Lahore. ' +
          'Where is that money going and what should I do first?',
      ),
    ).toBeNull();
    expect(route('my bill went up a lot this month and I want to know what is using the units')).toBeNull();
  });

  it('still answers the longest questions that are genuinely definitional', () => {
    // The gate must not cost us the real ones. These are the longest canned
    // questions the suite knows about.
    expect(route('if I cross 200 units how long until I get protected back')?.id).toBe('lookback');
    expect(route('who do I contact about a billing problem')?.id).toBe('billing-problem');
    expect(route('how many months do I lose protected status for')?.id).toBe('lookback');
  });
});

describe('canned answers go through the guard like everything else', () => {
  // The router is not a bypass. A canned answer with a stale rate in it would
  // be exactly as damaging as a hallucinated one, and this is what catches it
  // the day someone edits the JSON.
  const allowed = buildAllowed({ config: configNumbers(), solarToolCalled: false });

  for (const entry of allCannedAnswers()) {
    it(`"${entry.id}" contains no figure outside the notified config`, () => {
      const r = guardReply(entry.answer, allowed);
      expect(
        r.ok,
        `rejected for ${r.reasons.join(', ')}: ${r.offending.map((f) => f.raw).join(', ')}`,
      ).toBe(true);
    });

    it(`"${entry.id}" is free of jargon`, () => {
      // The copy rules apply to the fixed answers as much as to generated ones.
      // These are the replies most users will see, so they are the ones least
      // able to afford a word the reader has to look up.
      expect(findJargon(entry.answer), `in: ${entry.answer.slice(0, 60)}`).toBeNull();
    });
  }
});
