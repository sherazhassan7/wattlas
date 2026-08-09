import { describe, expect, it, beforeEach } from 'vitest';

import {
  buildAllowed,
  extractFigures,
  guardReply,
  guardStats,
  resetGuardStats,
} from './guard';
import { configNumbers } from './configNumbers';

/**
 * A tool result shaped like the real thing: nested, with provenance and
 * caveats, because the guard has to walk all of it.
 */
const chargesResult = {
  units: 271,
  statusApplied: 'unprotected',
  energyChargePkr: 8970.1,
  fixedChargePkr: 1050,
  subtotalBeforeLeviesPkr: 10020.1,
  provenance: 'derived',
  lines: [{ fromUnit: 1, toUnit: 271, units: 271, ratePerUnit: 33.1, amountPkr: 8970.1 }],
  caveats: ['Excludes GST, electricity duty, TV fee and surcharges.'],
};

const savingResult = { unitsSaved: 30, savingPkrPerMonth: 4448.1, provenance: 'derived' };

function allowed(extra: Parameters<typeof buildAllowed>[0] = {}) {
  return buildAllowed({
    config: configNumbers(),
    solarToolCalled: false,
    ...extra,
  });
}

beforeEach(() => resetGuardStats());

describe('figure extraction', () => {
  it('reads the unit marker on either side of the number', () => {
    const f = extractFigures('Rs 4,400 for 30 units over 7 years at 40%');
    expect(f.map((x) => [x.value, x.unit])).toEqual([
      [4400, 'pkr'],
      [30, 'unit'],
      [7, 'year'],
      [40, 'percent'],
    ]);
  });

  it('carries a unit across a range so both ends get checked', () => {
    // If only the "9 years" end were checked, the most quotable number on the
    // page - the optimistic one - would go unexamined.
    const f = extractFigures('It pays back in 7 to 9 years.');
    expect(f.map((x) => x.unit)).toEqual(['year', 'year']);
  });
});

describe('the numeric guard', () => {
  it('passes a reply quoting a tool result exactly', () => {
    const a = allowed({ toolResults: [chargesResult] });
    const r = guardReply(
      'Your energy charge works out at Rs 8,970.1 and the fixed charge at Rs 1,050.',
      a,
    );
    expect(r.ok).toBe(true);
  });

  it('passes "about Rs 4,400" against a tool result of 4,448.10', () => {
    // Rounding to two significant figures is how a person actually speaks. The
    // guard has to allow the honest phrasing or it will push the model toward
    // false precision.
    const a = allowed({ toolResults: [savingResult] });
    expect(guardReply('That saves you about Rs 4,400 a month.', a).ok).toBe(true);
  });

  it('passes "40%" against a tool result of 0.40', () => {
    const a = allowed({ toolResults: [{ selfConsumptionRatio: 0.4 }] });
    expect(guardReply('About 40% of it gets used in the house.', a).ok).toBe(true);
  });

  it('FAILS an annual figure the model derived by multiplying a monthly one by twelve', () => {
    // 4448.10 x 12 = 53377.20. Nothing produced that number, and it is wrong
    // besides: the slab moves across the year, so twelve times one month is not
    // the year. There is a tool for annual figures; it must be called.
    const a = allowed({ toolResults: [savingResult] });
    const r = guardReply('That is Rs 4,448.10 a month, so about Rs 53,377 a year.', a);
    expect(r.ok).toBe(false);
    expect(r.reasons).toContain('unwhitelisted_figure');
    expect(r.offending.map((f) => f.value)).toContain(53377);
  });

  it('fails a plausible-looking tariff rate that is not in the table', () => {
    // 34.90 sits between the real 33.10 and 36.46 and looks entirely credible.
    // That is exactly why this is a whitelist and not a sanity check.
    //
    // Note 34.50 would PASS, and correctly so: it is 34.53 - the notified TOU
    // off-peak rate - to three significant figures. The rounding allowance is
    // what lets a reply say "about" instead of inventing false precision, and
    // it necessarily widens the set of speakable numbers.
    const a = allowed({ toolResults: [chargesResult] });
    const r = guardReply('Above 200 units you are charged Rs 34.90 per unit.', a);
    expect(r.ok).toBe(false);
    expect(r.reasons).toContain('unwhitelisted_figure');
  });

  it('passes a real rate read off the notified table', () => {
    expect(guardReply('That band is Rs 33.10 per unit.', allowed()).ok).toBe(true);
  });

  it('fails a payback figure when no solar tool was called this turn', () => {
    const a = allowed({ toolResults: [chargesResult], solarToolCalled: false });
    const r = guardReply('Solar would pay for itself in about 6 to 8 years.', a);
    expect(r.ok).toBe(false);
    expect(r.reasons).toContain('payback_without_tool');
  });

  it('allows a payback range once the solar tool has actually run', () => {
    const a = allowed({
      toolResults: [{ paybackYears: [6.1, 8.4], provenance: 'estimated' }],
      solarToolCalled: true,
    });
    expect(guardReply('It pays for itself in about 6.1 to 8.4 years.', a).ok).toBe(true);
  });

  it('passes "three things" and fails "Rs 3" when 3 is not whitelisted', () => {
    const a = allowed();
    expect(guardReply('There are three things you could do, and 3 of them are free.', a).ok).toBe(
      true,
    );
    const r = guardReply('The meter rent is Rs 3 a month.', a);
    expect(r.ok).toBe(false);
    expect(r.offending.map((f) => f.value)).toContain(3);
  });

  it('passes numbers the user themselves typed', () => {
    const a = allowed({ userMessages: ['my bill was 8970 rupees and I used 271 units'] });
    expect(guardReply('You told us 8,970 rupees against 271 units.', a).ok).toBe(true);
  });

  it('lets a reply say a year without whitelisting it as money', () => {
    // Without this the guard rejects its own copy: "net billing replaced net
    // metering on 9 February 2026" is a sentence the canned answers must be
    // able to say. 1998 is used here because 2026 is separately whitelisted as
    // the tariff year, so it would not prove the rule.
    const a = allowed();
    expect(guardReply('Net billing replaced net metering on 9 February 2026.', a).ok).toBe(true);
    expect(guardReply('Those records go back to 1998.', a).ok).toBe(true);
    // The same digits with a currency marker are a claim, and get checked.
    expect(guardReply('The charge is Rs 1998.', a).ok).toBe(false);
  });
});

describe('the bill-comparison rule', () => {
  const printed = [8970, 15340];
  const a = () => allowed({ toolResults: [chargesResult], printed });

  it('rejects an explicit comparison', () => {
    const r = guardReply(
      'Your bill says 15,340 but we calculate Rs 8,970.1, so they overcharged you.',
      a(),
    );
    expect(r.ok).toBe(false);
    expect(r.reasons).toContain('bill_comparison');
  });

  it('rejects the same claim made by juxtaposition, with no verdict word', () => {
    // No "wrong", no "overcharged". Just an engine figure set beside a printed
    // one in the same sentence, leaving the reader to draw the conclusion. That
    // is the same claim, and it is the phrasing a model will drift into.
    const r = guardReply('The printed figure is 15,340 and ours is Rs 8,970.1.', a());
    expect(r.ok).toBe(false);
    expect(r.reasons).toContain('bill_comparison');
  });

  it('rejects a comparison invitation even with no figures at all', () => {
    expect(guardReply('It looks like they charged you too much.', a()).reasons).toContain(
      'bill_comparison',
    );
    expect(guardReply('Your bill is wrong.', a()).reasons).toContain('bill_comparison');
  });

  it('allows quoting a printed figure back on its own', () => {
    const r = guardReply('You told us the bill came to 15,340.', a());
    expect(r.ok).toBe(true);
  });
});

describe('the two rules the notified documents force', () => {
  it('refuses to state how long protected status is lost', () => {
    // `lookbackMonths` is null in the tariff file and flagged UNRESOLVED.
    // Sources give both "that cycle only" and "six months".
    const r = guardReply('You lose protected status for six months.', allowed());
    expect(r.ok).toBe(false);
    expect(r.reasons).toContain('protected_lookback_duration');
  });

  it('does not mistake an appliance payback for a protected-status duration', () => {
    // Found live against a real model. "pays for itself in 5 to 10 months"
    // matched the old rule's "for ... N months" and killed the single most
    // common sentence the tool produces.
    const a = buildAllowed({
      config: configNumbers(),
      toolResults: [{ paybackMonths: [5, 10], provenance: 'derived' }],
      solarToolCalled: true,
    });
    const r = guardReply('A DC fan pays for itself in 5 to 10 months.', a);
    expect(r.reasons).not.toContain('protected_lookback_duration');
    expect(r.ok).toBe(true);
  });

  it('still catches the duration claim when it really is about protected status', () => {
    const a = allowed();
    for (const claim of [
      'You lose protected status for six months.',
      'Protected status comes back after 6 months.',
      'It is three months before you are protected again.',
    ]) {
      expect(guardReply(claim, a).reasons, claim).toContain('protected_lookback_duration');
    }
  });

  it('refuses time-of-use advice from a household with no TOU meter', () => {
    const a = allowed({ hasTouMeter: false });
    const r = guardReply('Run the washing machine off-peak and you will pay less.', a);
    expect(r.ok).toBe(false);
    expect(r.reasons).toContain('tou_without_meter');
  });

  it('allows peak-hour talk once a TOU meter is confirmed', () => {
    const a = allowed({ hasTouMeter: true });
    expect(guardReply('Shifting your load off-peak would help.', a).reasons).not.toContain(
      'tou_without_meter',
    );
  });
});

describe('guardStats', () => {
  it('counts what it checked and what it rejected', () => {
    const a = allowed();
    guardReply('Rs 33.10 per unit.', a);
    guardReply('Rs 34.90 per unit.', a);
    const s = guardStats();
    expect(s.checked).toBe(2);
    expect(s.rejected).toBe(1);
    expect(s.rate).toBeCloseTo(0.5, 6);
    // The rejected text is kept for review. A rate above roughly 5% in
    // production means the system prompt is under-constrained.
    expect(s.recent[0].reply).toContain('34.90');
  });
});
