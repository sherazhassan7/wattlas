import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CONTEXT_KEY,
  CONTEXT_VERSION,
  handoffWasAskedFor,
  contextNumbers,
  contextSummaryMessage,
  greeting,
  ASSUMED,
  parseContext,
  readContext,
  summariseForPrompt,
  writeContext,
} from './context';
import type { HouseholdContext } from './context';
import { buildAllowed, guardReply } from './guard';
import { configNumbers } from './configNumbers';
import { setProvider } from './provider';
import type { ChatProvider, CompletionRequest, CompletionResult } from './provider';
import { resetLimits } from './limits';
import { runTurn } from './turn';

/** What the form writes after a full submission. */
const full: HouseholdContext = {
  source: 'form',
  assumed: [],
  capturedAt: '2026-08-08T09:30:00.000Z',
  household: {
    city: 'Lahore',
    monthlyUnits: 271,
    status: 'unprotected',
    sanctionedLoadKw: 3,
    occupancy: 'someone_home',
    connectionPhase: 'single',
    meterType: 'standard',
    existingSystem: { kwp: 5, path: 'grid_tied', agreementDate: '2025-06-01', monthlyExportKwh: 200 },
  },
  billMonth: 6,
  billAmountPkr: 15340,
  inventory: [
    { id: 'fan_ceiling_old', count: 4 },
    { id: 'ac_1_5ton', count: 1, watts: 1400 },
  ],
  hasTouMeter: false,
  daysElapsed: 20,
  daysInCycle: 30,
  consumptionHistory: [
    { month: 'JUN-26', units: 271 },
    { month: 'MAY-26', units: 244 },
  ],
};

/* A minimal session-storage stand-in. jsdom is not loaded for these tests and
   pulling it in for six lines of Map would be a heavier dependency than the
   thing under test. */
function stubSessionStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal('window', {
    sessionStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  });
  return store;
}

afterEach(() => {
  vi.unstubAllGlobals();
  setProvider(null);
});

/* -------------------------------------------------------------------------- */
/* 1. Round trip                                                               */
/* -------------------------------------------------------------------------- */

describe('1. context written by the form round-trips into the chat', () => {
  it('comes back unchanged', () => {
    stubSessionStorage();
    writeContext(full);
    expect(readContext()).toEqual(full);
  });

  it('survives the JSON crossing to the server unchanged', () => {
    // The chat posts it as JSON on every turn, so the route re-parses it. A
    // field lost here is a field the user gets asked for again.
    expect(parseContext(JSON.parse(JSON.stringify(full)))).toEqual(full);
  });
});

/* -------------------------------------------------------------------------- */
/* 2. Stale payloads                                                           */
/* -------------------------------------------------------------------------- */

describe('2. a stale or wrong-version payload is discarded, not crashed on', () => {
  it('drops a payload from an older deploy', () => {
    const store = stubSessionStorage();
    store.set(
      CONTEXT_KEY,
      JSON.stringify({ version: CONTEXT_VERSION - 1, context: { whatever: true } }),
    );
    expect(readContext()).toBeNull();
    // And clears it, so the next read is not the same disappointment.
    expect(store.get(CONTEXT_KEY)).toBeUndefined();
  });

  it('drops unparseable text', () => {
    const store = stubSessionStorage();
    store.set(CONTEXT_KEY, 'not json at all');
    expect(readContext()).toBeNull();
  });

  it('drops a right-version payload whose shape is wrong', () => {
    const store = stubSessionStorage();
    store.set(
      CONTEXT_KEY,
      JSON.stringify({ version: CONTEXT_VERSION, context: { household: { city: 'Lahore' } } }),
    );
    expect(readContext()).toBeNull();
  });

  it('refuses only the one value the engine cannot do without', () => {
    /* Units is the whole engine: the slab, the rate, the breakdown and every
       saving are functions of it. Without one there is no answer to give, only
       a form to fill in. */
    for (const bad of [
      { ...full, household: { ...full.household, monthlyUnits: 0 } },
      { ...full, household: { ...full.household, monthlyUnits: -5 } },
      { ...full, household: { ...full.household, monthlyUnits: 99_999 } },
      { ...full, household: { ...full.household, monthlyUnits: 'lots' } },
    ]) {
      expect(parseContext(bad), JSON.stringify(bad).slice(0, 60)).toBeNull();
    }
  });

  it('fills in everything else rather than refusing, and says which', () => {
    /* This used to reject all four outright, which meant there was no way to
       represent "the household did not answer" - and therefore no way to let
       them skip a question. The form worked around it for the sanctioned load
       alone; the photo review screen simply refused to submit. */
    for (const [field, bad] of [
      ['sanctionedLoadKw', { ...full, household: { ...full.household, sanctionedLoadKw: -1 } }],
      ['status', { ...full, household: { ...full.household, status: 'gold' } }],
      ['occupancy', { ...full, household: { ...full.household, occupancy: 'sometimes' } }],
      ['billMonth', { ...full, billMonth: 13 }],
      ['city', { ...full, household: { ...full.household, city: '' } }],
    ] as const) {
      const ctx = parseContext(bad);
      expect(ctx, field).not.toBeNull();
      expect(ctx!.assumed, field).toContain(field);
    }
  });

  it('applies the assumption it documented, not some other number', () => {
    const ctx = parseContext({
      ...full,
      household: { ...full.household, sanctionedLoadKw: null, city: '' },
    })!;
    expect(ctx.household.sanctionedLoadKw).toBe(ASSUMED.sanctionedLoadKw);
    expect(ctx.household.city).toBe(ASSUMED.city);
    expect(ctx.assumed).toEqual(expect.arrayContaining(['sanctionedLoadKw', 'city']));
  });

  it('assumes nothing when the household answered everything', () => {
    expect(parseContext(full)!.assumed).toEqual([]);
  });

  it('does not forget an assumption on the round trip to the server', () => {
    // The chat POSTs the context and re-parses it on the other side. A field we
    // filled in must not come back looking like one they gave us.
    const once = parseContext({ ...full, household: { ...full.household, city: '' } })!;
    const twice = parseContext(JSON.parse(JSON.stringify(once)))!;
    expect(twice.assumed).toContain('city');
  });

  it('returns null rather than throwing on anything at all', () => {
    for (const junk of [null, undefined, 42, 'x', [], {}, { household: 'no' }]) {
      expect(() => parseContext(junk)).not.toThrow();
      expect(parseContext(junk)).toBeNull();
    }
  });
});

/* -------------------------------------------------------------------------- */
/* 3. Guard                                                                    */
/* -------------------------------------------------------------------------- */

describe('3. context numbers pass the guard', () => {
  it('lets a reply quote back what the household gave us', () => {
    // These are the household's own figures. That they arrived through a form
    // rather than a sentence is not a property of the number.
    const allowed = buildAllowed({
      config: configNumbers(),
      contextNumbers: contextNumbers(full),
      solarToolCalled: false,
    });
    const r = guardReply(
      'You gave us 271 units on a 3 kW connection, with a bill of Rs 15,340 and 4 ceiling fans.',
      allowed,
    );
    expect(r.ok, r.reasons.join(',')).toBe(true);
  });

  it('does not trace a figure the context does not contain', () => {
    // It ships now — the bar is realism, not provenance — but it does not get
    // to look like one of THEIR numbers.
    const allowed = buildAllowed({
      config: configNumbers(),
      contextNumbers: contextNumbers(full),
      solarToolCalled: false,
    });
    const r = guardReply('Your standing charge is Rs 862.', allowed);
    expect(r.ok).toBe(true);
    expect(r.untraced.map((f) => f.value)).toContain(862);
  });

  it('carries the appliance and history figures too', () => {
    const nums = contextNumbers(full);
    expect(nums).toContain(1400); // nameplate override
    expect(nums).toContain(244); // a month from the printed history
    expect(nums).toContain(5); // existing array size
  });
});

/* -------------------------------------------------------------------------- */
/* 4. Prompt summary size                                                      */
/* -------------------------------------------------------------------------- */

describe('4. the system prompt summary stays small', () => {
  it('is under 160 tokens for a fully populated context', () => {
    // The system prompt goes out on EVERY turn, so a fat summary taxes the
    // whole conversation rather than one call. Four characters per token is the
    // conservative English estimate; the real count is lower.
    const summary = summariseForPrompt(full);
    const tokens = Math.ceil(summary.length / 4);
    // Raised from 100 when the appliance list and the household's own bill
    // figures moved into the prompt. Still a budget, and still the reason a
    // computed result must never land here.
    expect(tokens, `${tokens} tokens: ${summary}`).toBeLessThan(160);
  });

  it('says the things a tool cannot infer, and nothing else', () => {
    const s = summariseForPrompt(full);
    expect(s).toContain('271 units');
    expect(s).toContain('Lahore');
    expect(s).toContain('unprotected');
    expect(s).toContain('3 kW');
    expect(s).toContain('June');
    expect(s).toMatch(/already has 5 kW/);
    // Not the engine result. That is what produced the 48,000-token turn.
    expect(s).not.toMatch(/payback|annualNetBenefit|monthly/i);
    expect(s.length).toBeLessThan(640);
  });

  it('says plainly when there is no solar and no TOU meter', () => {
    const s = summariseForPrompt({
      ...full,
      household: { ...full.household, existingSystem: undefined },
    });
    expect(s).toContain('no solar yet');
    expect(s).toContain('no time-of-use meter');
  });

  /* The appliance list gets a clause of its own because its ABSENCE was doing
     the damage. With nothing said either way the model could not tell an empty
     list from one it had not looked at, so it hedged by asking for everything.
     Observed live: someone with results on screen was told to go and fill in
     the form. */
  it('names the appliances in words, not in ids', () => {
    /* The count alone was not enough - "8 appliance types listed" tells the
       model something exists without telling it what. Naming them is a handful
       of tokens and removes the hedge.
       The ids went too. "4 fan_ceiling_old" is not something anyone can say to
       a household, so the model paraphrased it into "your fans" and the answer
       lost the one detail that made it theirs. The label from the data file is
       the same string the form showed them. */
    const s = summariseForPrompt(full);
    expect(s).toContain('appliances:');
    expect(s).toMatch(/ceiling fan/i);
    expect(s).not.toMatch(/fan_ceiling_old|ac_1_5ton/);
    expect(summariseForPrompt({ ...full, inventory: [] })).toContain('no appliance list yet');
  });

  it('carries the hours a household set, because two lists are not one house', () => {
    // The form asks for hours per appliance now. A fan run for four hours and
    // one run for sixteen are the same row and a different bill.
    const withHours = {
      ...full,
      inventory: [{ id: 'fan_ceiling_old', count: 4, hoursPerDay: 16 }],
    };
    expect(summariseForPrompt(withHours)).toMatch(/16h a day/);
  });

  it('carries every figure the household typed, not just the ones tools want', () => {
    /* The reported bug, generalised: the assistant could not repeat back a
       figure sitting in its own context. Inputs belong in the prompt; results
       stay behind a tool. */
    const s = summariseForPrompt({
      ...full,
      billAmountPkr: 15340,
      daysElapsed: 12,
      daysInCycle: 31,
      household: { ...full.household, mdiKw: 4.2 },
    });
    expect(s).toContain('15340');
    expect(s).toContain('MDI 4.2 kW');
    expect(s).toContain('12 of 31 days');
  });

  it('still leaves computed results out', () => {
    const s = summariseForPrompt(full);
    expect(s).not.toMatch(/payback|breakdown|headroom|marginal/i);
  });
});

describe('the summary the reader can see', () => {
  /* Inserted as a USER turn, not an assistant one, and worded to match. As a
     user turn it reads as "here is what I told it", which is true and can be
     checked against the form on the left. As an assistant turn it would read
     as the tool announcing what it knows about you, which is a different and
     worse thing to put on a screen. It also means its figures reach the guard
     through userMessages, on the same footing as anything else typed. */
  it('is written in the first person and carries the figures', () => {
    const s = contextSummaryMessage(full);
    expect(s).toMatch(/^Here are my figures\./);
    expect(s).toContain('271 units');
    expect(s).toContain('3 kW sanctioned load');
    expect(s).toContain('Lahore');
  });

  /* The reported bug, in the reader's words: "it still doesn't have the
     appliances info". The message said "13 appliance types listed", which told
     them a number and nothing about whether the right things had crossed over.
     Naming them makes the handoff checkable against the form still on screen. */
  it('names every appliance rather than counting them', () => {
    const s = contextSummaryMessage(full);
    expect(s).toContain('Appliances I run:');
    for (const item of full.inventory) {
      // Readable, not the raw id: "1 x ac 1.5 ton inverter".
      expect(s).toContain(String(item.count));
      expect(s).toContain(item.id.split('_')[0]!);
    }
  });

  it('carries the bill total and the meter split', () => {
    const s = contextSummaryMessage({
      ...full,
      billAmountPkr: 23223,
      hasTouMeter: true,
      household: { ...full.household, offPeakUnits: 338, peakUnits: 113 },
    });
    expect(s).toContain('23223');
    expect(s).toContain('338 off-peak');
    expect(s).toContain('113 peak');
  });

  it('passes the guard as a user message', () => {
    // The whole handoff depends on this: a summary the guard would strip would
    // be worse than no summary, because the reply to it would be a refusal.
    const message = contextSummaryMessage(full);
    const allowed = buildAllowed({
      config: configNumbers(),
      userMessages: [message],
      contextNumbers: contextNumbers(full),
      solarToolCalled: false,
    });
    const r = guardReply(message, allowed);
    expect(r.ok, `rejected for ${r.reasons.join(', ')}`).toBe(true);
  });

  it('says what is missing rather than staying quiet about it', () => {
    /* Reversed deliberately. This used to assert that an empty appliance list
       produced no mention of appliances, on the reasoning that a message should
       carry only what exists. That reasoning was wrong here: silence about the
       list is exactly what left the model unable to tell an empty one from one
       it had not been shown, and hedging by asking for everything. Naming the
       absence costs six words and removes the ambiguity. */
    const s = contextSummaryMessage({
      ...full,
      inventory: [],
      household: { ...full.household, existingSystem: undefined },
    });
    expect(s).toContain('not listed any appliances');
    expect(s).toContain('No solar yet');
  });
});

/* -------------------------------------------------------------------------- */
/* 5 and 6. What the provider actually sees                                    */
/* -------------------------------------------------------------------------- */

/** Records every request the chat layer makes, so the tests can inspect them. */
function recorder(script: (string | CompletionResult)[]): {
  provider: ChatProvider;
  seen: CompletionRequest[];
} {
  const seen: CompletionRequest[] = [];
  const queue = [...script];
  return {
    seen,
    provider: {
      name: 'recorder',
      supportsVision: true,
    supportsPdf: true,
      async complete(req) {
        seen.push(req);
        const next = queue.shift() ?? '';
        return typeof next === 'string'
          ? { text: next, toolCalls: [], usage: { inputTokens: 10, outputTokens: 5 } }
          : next;
      },
    },
  };
}

describe('5. an image is sent on the extraction turn and never again', () => {
  beforeEach(() => resetLimits());

  it('rides along on the first provider call of a turn and no later one', async () => {
    const { provider, seen } = recorder([
      { text: null, toolCalls: [{ name: 'slabHeadroom', args: {} }], usage: { inputTokens: 10, outputTokens: 5 } },
      'Here is what I read.',
    ]);
    setProvider(provider);
    await runTurn({
      message: 'read this',
      household: full,
      ip: '10.20.0.1',
      attachments: [{ mediaType: 'image/jpeg', base64: 'AAAA' }],
    });
    expect(seen).toHaveLength(2);
    expect(seen[0].attachments).toHaveLength(1);
    // The follow-up call inside the same turn already carries the tool result.
    // Re-sending the picture with it would pay for the image twice.
    expect(seen[1].attachments ?? []).toHaveLength(0);
  });

  it('is absent on turn two', async () => {
    const { provider, seen } = recorder(['first', 'second']);
    setProvider(provider);
    await runTurn({
      message: 'read this',
      household: full,
      ip: '10.20.0.2',
      attachments: [{ mediaType: 'image/jpeg', base64: 'AAAA' }],
    });
    await runTurn({
      message: 'and what should I do about it',
      household: full,
      ip: '10.20.0.2',
      history: [{ role: 'user', content: 'read this' }, { role: 'assistant', content: 'first' }],
    });
    expect(seen).toHaveLength(2);
    expect(seen[0].attachments).toHaveLength(1);
    expect(seen[1].attachments ?? []).toHaveLength(0);
  });

  it('has no route by which the browser can attach one to a chat turn', async () => {
    // The photograph is read once by /bill/photo/api and turned into a context.
    // The chat endpoint has no image parameter at all, so this cannot regress
    // by someone adding a field to the client.
    const { POST } = await import('@/app/api/bill/chat/route');
    const { provider, seen } = recorder(['fine']);
    setProvider(provider);
    const res = await POST(
      new Request('http://localhost/bill/chat/api', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.20.0.3' },
        body: JSON.stringify({
          message: 'am I near the next boundary',
          context: full,
          attachments: [{ mediaType: 'image/jpeg', base64: 'AAAA' }],
        }),
      }),
    );
    expect(res.status).toBe(200);
    expect(seen.length).toBeGreaterThan(0);
    for (const call of seen) expect(call.attachments ?? []).toHaveLength(0);
  });
});

describe('6. a chat opened with context does not ask for what it already has', () => {
  beforeEach(() => resetLimits());

  it('calls a tool without asking for units, city, load or occupancy', async () => {
    const { provider, seen } = recorder([
      { text: null, toolCalls: [{ name: 'slabHeadroom', args: {} }], usage: { inputTokens: 10, outputTokens: 5 } },
      'You have room before the next boundary.',
    ]);
    setProvider(provider);
    const r = await runTurn({
      // Phrased to miss the regex router, which would answer "what is a slab"
      // for free and never reach the provider - correct behaviour, but not what
      // this test is about.
      message: 'am I near the next boundary',
      household: full,
      ip: '10.20.0.4',
    });

    expect(r.toolsCalled).toContain('slabHeadroom');
    // The tool ran off the context alone: the model passed no arguments, and
    // the result is about this household rather than an error asking for input.
    expect(r.source).not.toBe('unavailable');

    const system = seen[0].system;
    expect(system).toContain('271 units');
    expect(system).toContain('Do not ask for them again');
  });

  it('tells the model it knows nothing when there is no context', async () => {
    const { provider, seen } = recorder(['What are your units?']);
    setProvider(provider);
    await runTurn({ message: 'is solar worth it', ip: '10.20.0.5' });
    expect(seen[0].system).toContain('Nothing yet');
  });
});

describe('a time-of-use household round-trips its split', () => {
  const tou: HouseholdContext = {
    ...full,
    household: {
      ...full.household,
      meterType: 'tou',
      offPeakUnits: 338,
      peakUnits: 113,
      mdiKw: 2.501,
      monthlyUnits: 451,
    },
    hasTouMeter: true,
  };

  it('keeps both registers and the MDI', () => {
    const back = parseContext(JSON.parse(JSON.stringify(tou)))!;
    expect(back.household.offPeakUnits).toBe(338);
    expect(back.household.peakUnits).toBe(113);
    expect(back.household.mdiKw).toBe(2.501);
  });

  it('derives hasTouMeter from the meter rather than trusting the flag', () => {
    // Two fields that can disagree is how a household ends up being told about
    // peak hours it does not have.
    const lying = parseContext({ ...JSON.parse(JSON.stringify(tou)), hasTouMeter: false })!;
    expect(lying.hasTouMeter).toBe(true);
    const other = parseContext({ ...JSON.parse(JSON.stringify(full)), hasTouMeter: true })!;
    expect(other.hasTouMeter).toBe(false);
  });

  it('tells the model there are no slabs, in the terse summary', () => {
    const s = summariseForPrompt(tou);
    expect(s).toMatch(/338 off-peak and 113 peak/);
    expect(s).toMatch(/no slabs/);
    expect(Math.ceil(s.length / 4)).toBeLessThan(100);
  });

  it('whitelists both registers for the guard', () => {
    const nums = contextNumbers(tou);
    expect(nums).toContain(338);
    expect(nums).toContain(113);
    expect(nums).toContain(2.501);
  });
});

describe('the greeting', () => {
  it('names the figures it already has', () => {
    expect(greeting(full)).toBe('271 units in Lahore. I have your bill in front of me. Ask.');
  });
});

describe('the prompt is told which figures are ours, not theirs', () => {
  it('names the assumed fields and says not to quote them back', () => {
    /* Handing an assumed figure to a household as if they had given it is the
       fastest way to lose them, and a list of numbers alone cannot tell the
       model which is which. */
    const ctx = parseContext({
      ...full,
      household: { ...full.household, sanctionedLoadKw: null, city: '' },
    })!;
    const s = summariseForPrompt(ctx);
    expect(s).toMatch(/NOT FROM THEM/);
    expect(s).toMatch(/sanctionedLoadKw/);
    expect(s).toMatch(/city/);
    expect(s).toMatch(/never quote one of these back/i);
  });

  it('says nothing about assumptions when there are none', () => {
    expect(summariseForPrompt(parseContext(full)!)).not.toMatch(/NOT FROM THEM/);
  });
});

describe('the chat panel opens only when somebody asked it to', () => {
  /* Reported: pressing "Show me where my units go" threw the chat over the
     results before the reader had seen a figure of their own. The results page
     hands over its figures and a worked-out opening line the moment it
     renders, and that was being treated as a request to open.

     The figures still travel automatically. Only the opening waits. */

  it('opens when the reader pressed something', () => {
    expect(handoffWasAskedFor({ message: 'Here are my figures.' })).toBe(true);
    expect(handoffWasAskedFor({ prefill: 'Why is my AC costing so much?' })).toBe(true);
  });

  it('does NOT open for the automatic handoff from the results page', () => {
    // This is the exact shape Results.tsx sends on render.
    expect(
      handoffWasAskedFor({
        opening: { text: '451 units in Lahore this month.', questions: ['Is solar worth it?'] },
      }),
    ).toBe(false);
  });

  it('does not open on an empty or missing handoff either', () => {
    expect(handoffWasAskedFor({})).toBe(false);
    expect(handoffWasAskedFor(null)).toBe(false);
    expect(handoffWasAskedFor(undefined)).toBe(false);
  });

  it('treats an empty string as not asked', () => {
    // A blank prefill is a bug upstream, not a request to open a panel.
    expect(handoffWasAskedFor({ message: '' })).toBe(false);
    expect(handoffWasAskedFor({ prefill: '' })).toBe(false);
  });
});
