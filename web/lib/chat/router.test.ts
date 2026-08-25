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

describe('a known household outranks a stock definition', () => {
  /* The bug this pins down, in the words it was reported in: "the pre-made
     answers do not take into account that the user has already read or
     uploaded their bill". The router ran before anything looked at the
     context, so someone who had just typed in their units, city and appliance
     list and asked how much solar would save them got a generic paragraph
     about watching the slab. It read exactly like the tool had forgotten them,
     because from the reader's side that is indistinguishable from what
     happened. */
  const personal = [
    'How much will solar save me?',
    'What can I do to lower my bill?',
    'Am I close to 200 units?',
  ];

  for (const q of personal) {
    it(`"${q}" is canned when we know nothing`, () => {
      // Still free, still instant, still correct for a stranger.
      expect(route(q)).not.toBeNull();
    });

    it(`"${q}" falls through once we know the household`, () => {
      expect(route(q, { hasHousehold: true })).toBeNull();
    });
  }

  /* The flag alone was not enough. It needs somebody to have foreseen which
     entries would be asked personally, and the first thing past it was "what
     was my bill amount and my sanctioned load", which matched the
     sanctioned-load glossary entry and handed its definition to a household
     whose sanctioned load we were holding at that moment. Whether a stock
     answer fits is a property of how the question was asked, not of the entry,
     so it is checked per question. */
  const firstPerson = [
    'What is my sanctioned load?',
    'What is my MDI?',
    'Mera bill kitna hai?',
    'Am I on a TOU meter?',
  ];

  for (const q of firstPerson) {
    it(`"${q}" falls through when we know the household`, () => {
      expect(route(q, { hasHousehold: true })).toBeNull();
    });
  }

  it('a stranger asking in the first person still gets the definition', () => {
    // There is no better answer available. Falling through would spend money
    // to produce "I do not know your sanctioned load", which the canned text
    // already implies while also saying where to find it.
    expect(route('What is my sanctioned load?')?.id).toBe('sanctioned-load');
  });

  /* The other half of the rule, and the more important half to hold: a
     definition does not become personal just because we know who is asking.
     Sending these to a model would cost money for a worse answer. */
  const definitions: [string, string][] = [
    ['What is a unit?', 'what-is-a-unit'],
    ['What is FPA?', 'what-is-fpa'],
    ['What is a TOU meter?', 'tou-meter'],
    ['What is a DISCO?', 'what-is-a-disco'],
  ];

  for (const [q, id] of definitions) {
    it(`"${q}" stays canned either way`, () => {
      expect(route(q)?.id).toBe(id);
      expect(route(q, { hasHousehold: true })?.id).toBe(id);
    });
  }

  /* A specific stem beats a generic one, however short it is.
     This shipped: "What happens if I go over 200 units?" is one of the
     suggestion pills in the chat, and it was answered with the definition of a
     kilowatt-hour. Under length scoring the unit glossary took it 8-7 - "unit"
     and "what" are four characters each, "200" is three - so the most
     informative token in the sentence lost for being short. Matches are now
     weighted by how many entries share the stem. */
  describe('specificity beats stem length', () => {
    it('sends the 200-unit question to the threshold answer, not the glossary', () => {
      expect(route('What happens if I go over 200 units?')?.id).toBe('two-hundred-threshold');
    });

    it('still sends a bare definition to the glossary', () => {
      expect(route('What is a unit?')?.id).toBe('what-is-a-unit');
      expect(route('kya hai unit')?.id).toBe('what-is-a-unit');
    });

    it('keeps the lookback question on the lookback answer', () => {
      expect(route('if I cross 200 units how long until I get protected back')?.id).toBe('lookback');
    });
  });

  it('the unresolved lookback stays canned even for a known household', () => {
    /* This one must never reach the model. How long protected status is lost
       for is genuinely unsettled in the notified documents; the canned answer
       says so, and `protected_lookback_duration` in the guard exists to catch
       a model that improvises a figure. Flagging it generalOnly would route it
       straight at the thing the guard is there to stop. */
    expect(route('How long do I lose protected status for?')?.id).toBe('lookback');
    expect(route('How long do I lose protected status for?', { hasHousehold: true })?.id).toBe(
      'lookback',
    );
  });
});
