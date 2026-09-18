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

  it('MARKS an annual figure the model derived by multiplying a monthly one by twelve', () => {
    /* 4448.10 x 12 = 53377.20. Nothing produced that number, and it is wrong
       besides: the slab moves across the year, so twelve times one month is not
       the year. There is a tool for annual figures.
       This used to be DISCARDED along with the whole reply. It now ships with
       the label that says no calculation here produced it, because refusing
       every untraceable figure also refused every honest answer to a general
       question — see the note on `plausible`. The monthly figure beside it
       keeps its own chip, so the two are visibly different kinds of fact. */
    const a = allowed({ toolResults: [savingResult] });
    const r = guardReply('That is Rs 4,448.10 a month, so about Rs 53,377 a year.', a);
    expect(r.ok).toBe(true);
    expect(r.untraced.map((f) => f.value)).toContain(53377);
    expect(r.untraced.map((f) => f.value)).not.toContain(4448.1);
  });

  it('marks a plausible-looking tariff rate that is not in the table', () => {
    /* 34.90 sits between the real 33.10 and 36.46 and looks entirely credible.
       Under the whitelist that was the point: a credible wrong number is the
       dangerous one. Under the sanity check it ships labelled, and the label is
       what a reader now has instead. This is the clearest example of what the
       change costs, and it is recorded here on purpose. */
    const a = allowed({ toolResults: [chargesResult] });
    const r = guardReply('Above 200 units you are charged Rs 34.90 per unit.', a);
    expect(r.ok).toBe(true);
    expect(r.untraced.map((f) => f.value)).toContain(34.9);
  });

  it('still refuses a figure that is not a number anyone could mean', () => {
    // The bar that replaced the whitelist. Wide, but not absent.
    const a = allowed({ toolResults: [chargesResult] });
    for (const bad of [
      'Your bill this month is Rs 84,000,000.',
      'It pays for itself in about 450 years.',
      'You used 90,000 units.',
      'Your sanctioned load is 900 kW.',
    ]) {
      const r = guardReply(bad, a);
      expect(r.ok, bad).toBe(false);
      expect(r.reasons, bad).toContain('implausible_figure');
    }
  });

  it('passes a real rate read off the notified table', () => {
    expect(guardReply('That band is Rs 33.10 per unit.', allowed()).ok).toBe(true);
  });

  it('marks a payback figure when no solar tool was called this turn', () => {
    /* `payback_without_tool` is gone with the other topic bans. A payback the
       solar advisor did not produce is no longer discarded — it is labelled as
       not having come from the calculator, which tells the reader the true
       thing and leaves them able to ask for the real one. */
    const a = allowed({ toolResults: [chargesResult], solarToolCalled: false });
    const r = guardReply('Solar would pay for itself in about 6 to 8 years.', a);
    expect(r.ok).toBe(true);
    expect(r.untraced.map((f) => f.value)).toContain(6);
  });

  it('allows a payback range once the solar tool has actually run', () => {
    const a = allowed({
      toolResults: [{ paybackYears: [6.1, 8.4], provenance: 'estimated' }],
      solarToolCalled: true,
    });
    expect(guardReply('It pays for itself in about 6.1 to 8.4 years.', a).ok).toBe(true);
  });

  it('chips "Rs 3" but leaves "three things" alone', () => {
    // A bare small integer is a count, not a claim, and gets no label at all.
    // The same digits with a currency marker are a claim about money, and carry
    // one even though nothing here produced the figure.
    const a = allowed();
    const plain = guardReply('There are three things you could do, and 3 of them are free.', a);
    expect(plain.ok).toBe(true);
    expect(plain.untraced).toHaveLength(0);

    /* Rs 7, not Rs 3. The catalogue now carries a 3 ton and a 4 ton air
       conditioner, and the appliance LABELS are whitelisted so that "your 1.5
       ton unit" is not treated as an untraced claim. That whitelists the bare
       values 3 and 4 as a side effect, which is the value-collision limit this
       guard has always had, documented on `matchesWhitelist`. It costs a chip
       label, never a rejection. */
    const money = guardReply('The meter rent is Rs 7 a month.', a);
    expect(money.ok).toBe(true);
    expect(money.untraced.map((f) => f.value)).toContain(7);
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
    // The same digits with a currency marker are a claim. It ships, because a
    // 1,998-rupee charge is a real thing to say, and it ships labelled.
    const money = guardReply('The charge is Rs 1998.', a);
    expect(money.ok).toBe(true);
    expect(money.untraced.map((f) => f.value)).toContain(1998);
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

describe('the two topic bans that were removed', () => {
  /* Both of these used to be guard rejections and both are now prompt rules.
     The tests are kept, inverted, because "we deliberately stopped discarding
     this" is exactly the kind of decision that gets silently undone by someone
     reading the old comments and assuming a bug. */

  it('no longer discards a protected-status duration', () => {
    /* `lookbackMonths` is still null in the tariff file and still flagged
       UNRESOLVED, and the prompt still tells the model to say the period is not
       settled. What changed is the penalty for getting it wrong: deleting the
       whole reply taught the reader nothing at all, where a sentence about the
       period being unsettled tells them the true state of the world. */
    const r = guardReply('You lose protected status for six months.', allowed());
    expect(r.reasons).not.toContain('protected_lookback_duration' as never);
    expect(r.ok).toBe(true);
  });

  it('does not mistake an appliance payback for a protected-status duration', () => {
    // Found live against a real model. "pays for itself in 5 to 10 months"
    // matched the old rule's "for ... N months" and killed the single most
    // common sentence the tool produces. Kept as a regression guard in case
    // anything like that rule ever comes back.
    const a = buildAllowed({
      config: configNumbers(),
      toolResults: [{ paybackMonths: [5, 10], provenance: 'derived' }],
      solarToolCalled: true,
    });
    const r = guardReply('A DC fan pays for itself in 5 to 10 months.', a);
    expect(r.ok).toBe(true);
  });

  it('no longer discards peak-hour talk from a household with no TOU meter', () => {
    /* The rule could not tell advice from explanation. "Peak hours are 7pm to
       11pm, but on your meter it makes no difference to what you pay" is the
       correct answer to one of the most common questions anyone asks here, and
       it was being thrown away for containing the words "peak hours". */
    const a = allowed({ hasTouMeter: false });
    const r = guardReply(
      'Peak hours are 7pm to 11pm, but you are on an ordinary meter so it makes no difference to your bill.',
      a,
    );
    expect(r.ok).toBe(true);
  });

  it('labels an invented figure in that same sentence', () => {
    // The topic ban went and so did the whitelist; what is left says where a
    // figure came from rather than whether it may be said.
    const a = allowed({ hasTouMeter: false });
    const r = guardReply('Shifting to off-peak would save you Rs 4,812 a month.', a);
    expect(r.ok).toBe(true);
    expect(r.untraced.map((f) => f.value)).toContain(4812);
  });
});

describe('guardStats', () => {
  it('counts what it checked and what it rejected', () => {
    const a = allowed();
    guardReply('Rs 33.10 per unit.', a);
    guardReply('Your bill is Rs 84,000,000.', a);
    const s = guardStats();
    expect(s.checked).toBe(2);
    expect(s.rejected).toBe(1);
    expect(s.rate).toBeCloseTo(0.5, 6);
    // The rejected text is kept for review. Rejections should now be rare: the
    // bar is realism, so anything here is a malfunction rather than an
    // untraceable figure.
    expect(s.recent[0].reply).toContain('84,000,000');
  });
});

describe('a conversation may quote its own earlier replies', () => {
  /* The multi-turn hole. Turn two ran buildBreakdown and said "your AC takes
     174 units"; turn four ran only planToTarget and referred back to that 174.
     No tool this turn produced it, so the guard binned the reply - and every
     follow-up question about any earlier answer hit the same wall. The second
     question about your own results is the most natural thing to ask, and it
     was the one guaranteed to fail. */
  const allowed = buildAllowed({
    config: configNumbers(),
    userMessages: ['tell me how to reduce my bill to 15000 per month'],
    assistantMessages: [
      'Your air conditioner takes about 174 units a month, estimated. Moving all 113 peak units would save 1392 rupees.',
    ],
    solarToolCalled: false,
  });

  it('accepts a figure that appeared in an earlier assistant turn', () => {
    const r = guardReply(
      'Your air conditioner is still the place to look: it takes about 174 units a month.',
      allowed,
    );
    expect(r.ok, r.offending.map((f) => f.raw).join(',')).toBe(true);
  });

  it('marks new arithmetic on old figures rather than passing it off as traced', () => {
    // 174 + 1392 licenses neither their sum nor any other invention. Quoting an
    // approved figure is not a claim; combining two of them is — and the label
    // is now what says so.
    const r = guardReply('Together that is 1566 rupees of opportunity.', allowed);
    expect(r.ok).toBe(true);
    expect(r.untraced.map((f) => f.value)).toContain(1566);
  });

  it('does not let history smuggle a figure past the structural rules', () => {
    // The lexical bill-comparison rule fires on phrasing, not on provenance,
    // so a history whitelist must not soften it.
    const r = guardReply('Your bill is too high by 174 rupees.', allowed);
    expect(r.ok).toBe(false);
    expect(r.reasons).toContain('bill_comparison');
  });
});

describe('subtotals of an additive list are quotable', () => {
  /* Every rejection left over after the earlier fixes was this same shape: the
     engine returns thirteen appliances, a person reading thirteen things groups
     them, and the group total matched nothing. Naming one more total each time
     it happened was whack-a-mole. These lists add, so their subtotals are the
     same claim with a bracket round part of it. */
  const breakdown = {
    items: [
      { id: 'ac', monthlyKwh: 174 },
      { id: 'fan', monthlyKwh: 43 },
      { id: 'fridge', monthlyKwh: 41 },
      { id: 'motor', monthlyKwh: 23 },
      { id: 'tv', monthlyKwh: 12 },
      { id: 'iron', monthlyKwh: 12 },
    ],
    estimatedMonthlyKwh: 305,
  };
  const allowed = buildAllowed({
    config: configNumbers(),
    toolResults: [breakdown],
    solarToolCalled: false,
  });

  it('accepts an arbitrary grouping the engine never named', () => {
    // 43 + 41 + 23 = 107. No field returns it; a sentence reasonably might.
    const r = guardReply('The fan, fridge and motor together take about 107 units.', allowed);
    expect(r.ok, r.offending.map((f) => f.raw).join(',')).toBe(true);
  });

  it('accepts the top-few total and the remainder', () => {
    const r = guardReply('The top two account for 217 units, and the rest come to 88.', allowed);
    expect(r.ok, r.offending.map((f) => f.raw).join(',')).toBe(true);
  });

  it('does not treat a product as a subset sum', () => {
    /* 174 x 12 is not a subset sum of anything, and must not be mistaken for
       one: the slab a household sits in moves across the year, so an annual
       figure is not a monthly one multiplied out. It is untraced, not traced. */
    const r = guardReply('Over a year that is 2088 units.', allowed);
    expect(r.ok).toBe(true);
    expect(r.untraced.map((f) => f.value)).toContain(2088);
  });

  it('does not trace a figure that is nothing to do with the list', () => {
    const r = guardReply('That works out at 3312 units a month.', allowed);
    expect(r.untraced.map((f) => f.value)).toContain(3312);
  });

  it('does not add across two different lists', () => {
    // A rupee column and a kWh column are summed only within themselves, so a
    // total cannot be assembled from one of each and land somewhere plausible.
    const two = buildAllowed({
      config: configNumbers(),
      toolResults: [{ a: [{ kwh: 100 }, { kwh: 200 }], b: [{ pkr: 7 }, { pkr: 9 }] }],
      solarToolCalled: false,
    });
    // Within a list, a subtotal traces and carries an engine label.
    expect(guardReply('That comes to 300 units.', two).untraced).toHaveLength(0);
    expect(guardReply('That comes to 16 rupees.', two).untraced).toHaveLength(0);
    // 200 + 9, one from each list. It is sane, so it ships — but it does NOT
    // trace, and the label is what separates it from the two above.
    const crossed = guardReply('That comes to 209 rupees.', two);
    expect(crossed.ok).toBe(true);
    expect(crossed.untraced.map((f) => f.value)).toContain(209);
  });
});

describe('a range is one claim, so its unit propagates across the join', () => {
  it('reads a range as one claim, not two', () => {
    // The unit propagates across the join in BOTH directions, which is what
    // makes "6 to 12 months" a single payback claim rather than a bare 6.
    const a = buildAllowed({
      config: configNumbers(),
      toolResults: [{ paybackMonths: [6, 12], provenance: 'derived' }],
      solarToolCalled: true,
      solarPaybackToolCalled: true,
    });
    const r = guardReply('Solar pays back in 6 to 12 months.', a);
    expect(r.ok, r.reasons.join(',')).toBe(true);
    const units = r.figures.map((f) => f.unit);
    expect(units).toEqual(['month', 'month']);
  });
});
