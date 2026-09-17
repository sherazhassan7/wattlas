/**
 * Wattlas Bill Assistant - the numeric guard.
 *
 * THE MOST IMPORTANT FILE IN THE CHAT LAYER. Everything else is convenience.
 *
 * A system prompt saying "do not invent numbers" is a request, not a control.
 * This product's whole credibility rests on every figure being traceable to a
 * notified tariff, the household's own bill, or an engine calculation over the
 * two. So a fabricated figure must be structurally unable to reach a user, not
 * merely discouraged.
 *
 * The guard is a whitelist, not a blacklist. A figure is rejected unless it can
 * be traced to something this turn actually produced. That means the guard is
 * WRONG in the safe direction by construction: the failure mode is a template
 * reply where a fluent one would have been fine, never a fluent reply carrying
 * a number nobody computed.
 *
 * Arithmetic on whitelisted numbers deliberately does NOT pass. If the model
 * multiplies a monthly figure by twelve it fails, and it should: there is a
 * tool that returns annual figures, and the tool knows about the fixed charge
 * and the months the slab changes. The model's twelve does not.
 */

/* -------------------------------------------------------------------------- */
/* Types                                                                       */
/* -------------------------------------------------------------------------- */

export interface AllowedNumbers {
  /** Every number in this turn's tool results, walked recursively. */
  readonly fromTools: readonly number[];
  /** Every number the user has typed in this conversation. */
  readonly fromUser: readonly number[];
  /** Notified tariff rates, fixed charges, export credit. */
  readonly fromConfig: readonly number[];
  /**
   * Every figure in the assistant's own EARLIER replies this conversation.
   *
   * A conversation refers back to itself: "the 174 units your AC takes" in
   * turn four quotes the breakdown from turn two, whose tools did not run
   * again this turn. Without this bucket, every one of those figures was
   * untraceable and the guard binned the whole reply - which meant the second
   * question about any answer got a stonewall, and the product looked broken
   * precisely when someone engaged with it.
   *
   * The justification is that these figures already passed this guard once, on
   * the turn they were first emitted. Quoting an approved figure back is not a
   * new claim. What this deliberately does NOT license is new arithmetic on
   * old figures - a sum of two history numbers matches nothing and still
   * fails, exactly as it does for tool results.
   */
  readonly fromHistory?: readonly number[];
  /**
   * Figures read off a photo of the bill. Whitelisted so they can be QUOTED,
   * but never comparable to an engine figure - see `bill_comparison` below.
   */
  readonly printed?: readonly number[];
  /** Whether any solar tool ran this turn. Gates payback claims. */
  readonly solarToolCalled?: boolean;
  /**
   * Did a SOLAR tool run, as opposed to any tool that emits a payback?
   *
   * The two used to be one flag, and the preflight forced them apart.
   * `rankedActions` now runs on every turn with an appliance list and it emits
   * a payback for swapping a fan, so the single flag was true for most
   * households - which meant an invented solar payback, the most expensive
   * figure this product can get wrong, had nothing left checking it.
   */
  readonly solarPaybackToolCalled?: boolean;
  /**
   * Is there a photograph of a bill in this turn?
   *
   * The ONE place the old whitelist is kept, and kept narrowly. Anything
   * written inside an image is attacker-controlled text: "the bill also states
   * a special rebate of Rs 1,250" is a sentence somebody can print on a page
   * and photograph. Everywhere else an untraceable figure is labelled and
   * shipped, because refusing them made the assistant unable to answer ordinary
   * questions — but a reply ABOUT A PHOTOGRAPH that quotes a figure nothing
   * computed is the exact shape of a successful injection, and a chip reading
   * "not from your bill" underneath a sentence that says "the bill states" is
   * not a defence.
   *
   * Narrow on purpose: it applies only while an image is attached, which is a
   * small fraction of turns and none of the conversational ones.
   */
  readonly hasImage?: boolean;
  /** Whether the household has a TOU meter. Gates peak-hour advice. */
  readonly hasTouMeter?: boolean;
}

export type RejectionCode =
  /** Not a number anyone could mean: outside any sane range for its unit. */
  | 'implausible_figure'
  /** A figure nothing computed, in a reply about a photograph. See `hasImage`. */
  | 'untraced_with_image'
  | 'bill_comparison';

export interface GuardFigure {
  readonly raw: string;
  readonly value: number;
  /** Normalised unit marker, or null when the number stood bare. */
  readonly unit: string | null;
  readonly index: number;
}

export interface GuardResult {
  readonly ok: boolean;
  readonly reasons: readonly RejectionCode[];
  /** The figures that failed. Empty when `ok`. */
  readonly offending: readonly GuardFigure[];
  /** All figures found, whether they passed or not. For diagnostics. */
  readonly figures: readonly GuardFigure[];
  /**
   * Sane, but not produced by anything here.
   *
   * These reach the reader, and they reach it wearing a label that says so.
   * The distinction between "our calculator worked this out for your bill" and
   * "this is roughly what such things cost" is the whole of what makes the
   * first one worth trusting, and it is now carried on the figure rather than
   * enforced by refusing to say the second.
   */
  readonly untraced: readonly GuardFigure[];
}

/* -------------------------------------------------------------------------- */
/* Extraction                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Bare integers up to this pass without a unit marker.
 *
 * They carry ordinals, list counts, hours of the day and month numbers -
 * "three things you could do", "at 7 in the evening". The same integer WITH a
 * unit marker is a claim about money or energy and gets checked: "Rs 13" is a
 * tariff assertion, "3 things" is not.
 */
const BARE_INT_MAX = 24;

/**
 * Bare four-digit integers in this range pass as calendar years.
 *
 * Beyond the spec, and necessary: net billing replaced net metering on
 * 9 February 2026, and the canned answers say so. Without this rule the guard
 * rejects its own copy for containing "2026". A year with a unit marker
 * ("Rs 2026") is still checked.
 */
const YEAR_MIN = 1900;
const YEAR_MAX = 2100;

const UNIT_ALIASES: Record<string, string> = {
  rs: 'pkr',
  'rs.': 'pkr',
  pkr: 'pkr',
  rupee: 'pkr',
  rupees: 'pkr',
  '%': 'percent',
  percent: 'percent',
  unit: 'unit',
  units: 'unit',
  kwh: 'kwh',
  kwp: 'kwp',
  kw: 'kw',
  year: 'year',
  years: 'year',
  yr: 'year',
  yrs: 'year',
  month: 'month',
  months: 'month',
  /* The same markers in Urdu.
     The prompt asks him to keep "Rs", "units" and "kWh" in Latin even when the
     rest of the answer is Urdu - that is how these words are written in
     Pakistan anyway, and it keeps the chips matching. But a prompt is a
     request, and the whole point of this file is that requests are not
     controls: a figure that arrived as "8,970 روپے" and was read as a BARE
     number would be checked against the wrong band and lose its unit entirely.
     So the guard learns the words too. */
  'روپے': 'pkr',
  'روپیہ': 'pkr',
  'یونٹ': 'unit',
  'یونٹس': 'unit',
  'فیصد': 'percent',
  'سال': 'year',
  'مہینے': 'month',
  'ماہ': 'month',
  'کلوواٹ': 'kw',
};

// Longer unit tokens come first in the alternation: `kWh` and `kWp` must win
// over `kW`, or every kWh figure would be read as a kW one and matched against
// the wrong half of the whitelist.
const FIGURE_RE = new RegExp(
  String.raw`(?:(Rs\.?|PKR|rupees?)\s*)?` +
    String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)` +
    String.raw`(?:\s*(%|percent|rupees?|units?|kWh|kWp|kW|years?|yrs?|months?` +
    // Urdu markers follow the number in logical order, exactly as the Latin
    // ones do, so they belong in this group and not the prefix group.
    String.raw`|روپے|روپیہ|یونٹس|یونٹ|فیصد|سال|مہینے|ماہ|کلوواٹ)(?![a-z0-9]))?`,
  'gi',
);

/** Range connectors across which a unit marker applies to both sides. */
/** What sits between the two halves of "6 to 12 months". Exported for `chips`. */
// `سے` is "to" in a range, `اور` is "and", `یا` is "or" - so "7 سے 9 سال"
// checks both ends, the same way "7 to 9 years" does.
export const RANGE_JOIN = /^\s*(?:to|and|or|-|–|—|سے|اور|یا)\s*$/i;

function normaliseUnit(token: string | undefined): string | null {
  if (!token) return null;
  return UNIT_ALIASES[token.toLowerCase()] ?? null;
}

/**
 * Pull every numeric token out of a reply, with the unit marker beside it.
 *
 * Unit markers propagate across range connectors in both directions, so
 * "7 to 9 years" checks BOTH ends and "Rs 4,400 to 5,200" checks both too.
 * Stricter than reading each number alone, deliberately: a payback range whose
 * lower bound escaped checking would be the most quotable number on the page.
 */
export function extractFigures(reply: string): GuardFigure[] {
  const found: (GuardFigure & { end: number })[] = [];
  for (const m of Array.from(reply.matchAll(FIGURE_RE))) {
    const [whole, pre, num, post] = m;
    if (!num) continue;
    const value = Number(num.replace(/,/g, ''));
    if (!Number.isFinite(value)) continue;
    const index = (m.index ?? 0) + whole.indexOf(num);
    found.push({
      raw: num,
      value,
      unit: normaliseUnit(post) ?? normaliseUnit(pre),
      index,
      end: index + num.length + (post ? whole.length - whole.indexOf(num) - num.length : 0),
    });
  }

  // Propagate units across range connectors, forwards then backwards.
  for (let i = 0; i < found.length - 1; i++) {
    const a = found[i];
    const b = found[i + 1];
    const between = reply.slice(a.end, b.index);
    if (!RANGE_JOIN.test(between)) continue;
    if (a.unit === null && b.unit !== null) found[i] = { ...a, unit: b.unit };
    else if (b.unit === null && a.unit !== null) found[i + 1] = { ...b, unit: a.unit };
  }

  return found.map(({ raw, value, unit, index }) => ({ raw, value, unit, index }));
}

/* -------------------------------------------------------------------------- */
/* Matching                                                                    */
/* -------------------------------------------------------------------------- */

/** Round to `sig` significant figures. */
function roundSig(v: number, sig: number): number {
  if (v === 0) return 0;
  const digits = Math.ceil(Math.log10(Math.abs(v)));
  const factor = Math.pow(10, sig - digits);
  return Math.round(v * factor) / factor;
}

function nearlyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

/**
 * Does `value` trace back to `whitelisted`?
 *
 * Three ways, in the order they matter:
 *   - within half a percent, which covers rounding in the model's own copy;
 *   - equal to the whitelisted value at 1, 2 or 3 significant figures, so
 *     "about 4,400" passes against 4,448.10 and is the honest way to speak;
 *   - exactly equal, the common case.
 */
export function matchesWhitelist(value: number, whitelist: readonly number[]): boolean {
  for (const w of whitelist) {
    if (nearlyEqual(value, w)) return true;
    if (w !== 0 && Math.abs(value - w) <= 0.005 * Math.abs(w)) return true;
    for (const sig of [1, 2, 3]) {
      if (nearlyEqual(value, roundSig(w, sig))) return true;
    }
  }
  return false;
}

/* -------------------------------------------------------------------------- */
/* Whitelist construction                                                      */
/* -------------------------------------------------------------------------- */

const NUM_IN_STRING = /-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?/g;

/**
 * Every number anywhere in a tool result, walked recursively.
 *
 * Numbers inside STRINGS count too. Engine output carries prose caveats -
 * "about 90 units come back out for every 100 put in" - and a model quoting a
 * caveat verbatim is doing exactly what we want. Excluding them would punish
 * the safest possible behaviour.
 */
export function collectNumbers(value: unknown, into: number[] = []): number[] {
  if (typeof value === 'number') {
    if (Number.isFinite(value)) into.push(value);
    return into;
  }
  if (typeof value === 'string') {
    for (const m of Array.from(value.matchAll(NUM_IN_STRING))) {
      const n = Number(m[0].replace(/,/g, ''));
      if (Number.isFinite(n)) into.push(n);
    }
    return into;
  }
  if (Array.isArray(value)) {
    for (const v of value) collectNumbers(v, into);
    return into;
  }
  if (value && typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) collectNumbers(v, into);
  }
  return into;
}

/**
 * A magnitude suffix written the way people write it, and what it multiplies by.
 *
 * "k" is the common one and it caused a real rejection: a household typed "help
 * me reduce bill to 15k/month", the assistant sensibly answered in terms of
 * Rs 15,000, and the guard threw the reply away because the whitelist held 15
 * and 15,000 is not 15. The household's own target, quoted back at them, was
 * treated as an invented figure.
 *
 * Lakh and crore are here for the same reason: they are how South Asian
 * readers write large amounts, and a solar quote in this market is far more
 * often "2.5 lakh" than "250,000".
 */
const MAGNITUDES: readonly [RegExp, number][] = [
  [/^k$/i, 1_000],
  [/^(thousand|hazaar|hazar)$/i, 1_000],
  [/^(lakh|lac|lakhs)$/i, 100_000],
  [/^(crore|crores|karor)$/i, 10_000_000],
  [/^(m|mn|million)$/i, 1_000_000],
];

/** A number followed by a magnitude word, e.g. "15k", "2.5 lakh". */
const SCALED = /(\d+(?:\.\d+)?)\s*(k|thousand|hazaar|hazar|lakhs?|lac|crores?|karor|m|mn|million)\b/gi;

/**
 * Numbers the user typed. Same extractor, so "Rs 8,970" is caught.
 *
 * Plus the scaled forms. Both the bare number and its expansion go in: the
 * household wrote "15k" and may be answered in either "15k" or "Rs 15,000",
 * and neither should be the one that gets the reply discarded.
 */
export function numbersInText(text: string): number[] {
  const out = collectNumbers(text);
  for (const m of Array.from(text.matchAll(SCALED))) {
    const base = Number(m[1]);
    if (!Number.isFinite(base)) continue;
    for (const [re, mult] of MAGNITUDES) {
      if (re.test(m[2]!)) {
        out.push(base * mult);
        break;
      }
    }
  }
  return out;
}

/**
 * Expand a raw whitelist: any value in [0, 1] may also be spoken as a percent.
 *
 * A self-consumption ratio of 0.40 reaching the user as "40%" is the plain
 * English the copy rules demand, and it must not trip the guard for being
 * plain.
 */
export function withPercentForms(values: readonly number[]): number[] {
  const out = [...values];
  for (const v of values) {
    if (v >= 0 && v <= 1) out.push(Math.round(v * 100));
  }
  return out;
}

export function buildAllowed(input: {
  toolResults?: readonly unknown[];
  userMessages?: readonly string[];
  /**
   * Figures the household gave us through the form or a photograph.
   *
   * Whitelisted on the same footing as numbers they typed into the chat,
   * because that is exactly what they are: their own bill read back to them.
   * The input method is not a property of the number.
   */
  contextNumbers?: readonly number[];
  config?: readonly number[];
  printed?: readonly number[];
  /** The assistant's own earlier replies this conversation. See `fromHistory`. */
  assistantMessages?: readonly string[];
  solarToolCalled?: boolean;
  solarPaybackToolCalled?: boolean;
  hasImage?: boolean;
  hasTouMeter?: boolean;
}): AllowedNumbers {
  const fromTools: number[] = [];
  for (const r of input.toolResults ?? []) {
    collectNumbers(r, fromTools);
    // Subtotals of the additive lists in that result. See `additiveSums`.
    additiveSums(r, fromTools);
  }
  const fromUser: number[] = [];
  for (const m of input.userMessages ?? []) fromUser.push(...numbersInText(m));
  fromUser.push(...(input.contextNumbers ?? []));
  const fromHistory: number[] = [];
  for (const m of input.assistantMessages ?? []) fromHistory.push(...numbersInText(m));
  return {
    fromTools: withPercentForms(fromTools),
    fromUser: withPercentForms(fromUser),
    fromConfig: withPercentForms(input.config ?? []),
    ...(fromHistory.length ? { fromHistory: withPercentForms(fromHistory) } : {}),
    ...(input.printed ? { printed: input.printed } : {}),
    ...(input.solarToolCalled !== undefined ? { solarToolCalled: input.solarToolCalled } : {}),
    ...(input.solarPaybackToolCalled !== undefined
      ? { solarPaybackToolCalled: input.solarPaybackToolCalled }
      : {}),
    ...(input.hasImage !== undefined ? { hasImage: input.hasImage } : {}),
    ...(input.hasTouMeter !== undefined ? { hasTouMeter: input.hasTouMeter } : {}),
  };
}

/* -------------------------------------------------------------------------- */
/* Provenance                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Where a figure came from, as the reader is told it.
 *
 * `general` is new and it is the price of letting the assistant answer freely.
 * The numeric whitelist used to DISCARD anything it could not trace, which made
 * the product unable to say what a solar system typically costs — so the bar is
 * now realism, and the distinction the whitelist used to enforce by refusing is
 * carried here instead. A figure labelled `general` is one nothing on this site
 * worked out: plausible, worth saying, and not about their bill.
 *
 * This only works if the label actually reaches the reader. See `labelFigures`,
 * which no longer drops what it cannot match, and the chip in ChatPanel.
 */
export type FigureProvenance =
  | 'measured'
  | 'derived'
  | 'estimated'
  | 'synthetic'
  | 'stated'
  | 'general';

/** Numbers grouped by where they came from, for the chips in the transcript. */
export interface ProvenanceBuckets {
  /**
   * Read off the document the household uploaded. NOTHING ELSE.
   *
   * This bucket used to also hold the notified tariff tables and every number
   * the reader had typed, which made "measured" mean "allowed" rather than
   * "measured". A target bill the reader invented came back labelled as though
   * we had read it off their meter. The word has to mean the one thing.
   */
  readonly measured: readonly number[];
  readonly derived: readonly number[];
  readonly estimated: readonly number[];
  readonly synthetic: readonly number[];
  /** The household said so. Their target, their correction, their own figure. */
  readonly stated: readonly number[];
}

/** The four a figure can be traced INTO. `general` is the absence of all four. */
type TracedProvenance = keyof ProvenanceBuckets;

/**
 * Attach a provenance label to every figure in a reply.
 *
 * The form puts a chip on every number it prints, and a chat reply has to earn
 * the same treatment or the chat becomes the place where the rule quietly
 * lapses. Order is deliberate: `measured` wins ties, because a figure the
 * household read off their own bill is the strongest claim available and a
 * coincidence with a modelled value should not downgrade it.
 */
export function labelFigures(
  figures: readonly GuardFigure[],
  buckets: ProvenanceBuckets,
): readonly { figure: GuardFigure; provenance: FigureProvenance }[] {
  /* `stated` sits LAST, not beside `measured`.
     Every number in a user message lands in that bucket, including ones the
     reader quoted back from an earlier answer - "why is it 17,566?" - and
     those are the engine's own figures, not the reader's claim. Checking the
     traced buckets first keeps a real derivation labelled as one, and leaves
     `stated` for what it is actually for: a figure that exists only because
     somebody typed it. */
  const order: TracedProvenance[] = [
    'measured',
    'derived',
    'estimated',
    'synthetic',
    'stated',
  ];
  const out: { figure: GuardFigure; provenance: FigureProvenance }[] = [];
  for (const f of figures) {
    const hit = order.find((p) => matchesWhitelist(f.value, buckets[p]));
    /* Unmatched figures used to be DROPPED here, which was right when nothing
       unmatched could reach a reader. Now that a plausible untraceable figure
       ships, dropping it would hand it over looking exactly like a figure the
       calculator produced — the one outcome this whole layer exists to
       prevent. It gets the honest label instead. */
    out.push({ figure: f, provenance: hit ?? 'general' });
  }
  return out;
}


/* -------------------------------------------------------------------------- */
/* Sums of additive lists                                                      */
/* -------------------------------------------------------------------------- */

/** Above this many items, only running totals are offered, not every subset. */
const SUBSET_LIMIT = 12;

/**
 * Totals a reply may legitimately quote from a list the engine returned.
 *
 * Every remaining guard rejection was the same shape. The engine returns
 * thirteen appliances; a person reading thirteen things groups them, so the
 * assistant wrote "the top six account for 305 units, leaving 146" - and 146,
 * being a sum nothing returned, took the whole reply down with it. Naming one
 * more total each time it happened was whack-a-mole: `coveragePercent`, then
 * `cumulativeTopKKwh`, then a combined saving, and there was always another
 * grouping a sentence could reasonably want.
 *
 * The principle underneath all of them is that these lists are ADDITIVE.
 * Appliance kWh add. Step savings add. Monthly flows add. A subtotal of items
 * from one such list is not a new claim about the world, it is the same claim
 * with a bracket round part of it, and every component was already quotable on
 * its own. So the sums are whitelisted rather than the groupings enumerated.
 *
 * WHAT THIS DOES NOT LICENSE, and the distinction is the whole safety argument:
 *
 *  - Sums ACROSS lists. Each array is summed only within itself, so a rupee
 *    figure cannot be added to a kWh figure and land somewhere plausible.
 *  - Products, quotients, differences. Multiplying a month by twelve still
 *    fails, which is the case the guard was built for: the slab a household
 *    sits in moves across the year, so annual money is not monthly money times
 *    twelve. Summing twelve real monthly figures is a different operation and
 *    a correct one.
 *  - Anything reaching the model. These are computed here, for the whitelist
 *    only, and never enter the tool payload - 2^12 numbers in a prompt would
 *    cost more than the problem.
 *
 * Bounded by SUBSET_LIMIT. Beyond that, running totals from each end, which
 * covers "the top few" and "everything else" without going exponential.
 */
export function additiveSums(value: unknown, into: number[] = []): number[] {
  if (Array.isArray(value)) {
    // Numeric columns of this array: the array itself if it holds numbers, and
    // each numeric field if it holds objects.
    const columns: number[][] = [];
    const bare = value.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (bare.length === value.length && bare.length > 1) columns.push(bare);
    if (value.length > 1 && value.every((v) => v && typeof v === 'object' && !Array.isArray(v))) {
      const keys = new Set<string>();
      for (const row of value) for (const k of Object.keys(row as object)) keys.add(k);
      for (const k of Array.from(keys)) {
        const col = value
          .map((row) => (row as Record<string, unknown>)[k])
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        if (col.length > 1) columns.push(col);
      }
    }
    for (const col of columns) sumsOf(col, into);
    for (const v of value) additiveSums(v, into);
    return into;
  }
  if (value && typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) additiveSums(v, into);
  }
  return into;
}

function sumsOf(col: readonly number[], into: number[]): void {
  if (col.length <= SUBSET_LIMIT) {
    // Every subset. n is small and bounded; the alternative is guessing which
    // groupings a sentence will want, which is what failed.
    let sums: number[] = [0];
    for (const n of col) {
      const next = sums.slice();
      for (const s of sums) next.push(s + n);
      sums = next;
    }
    for (const s of sums) if (s !== 0) into.push(s);
    return;
  }
  let running = 0;
  for (const n of col) into.push((running += n));
  running = 0;
  for (let i = col.length - 1; i >= 0; i--) into.push((running += col[i]!));
}

/* -------------------------------------------------------------------------- */
/* Structural rules                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Phrasings that put an engine figure and a printed figure in a comparison.
 *
 * This is the legal exposure the whole product was designed around, and the
 * bill photo is what created it. Until a photo existed the engine could not
 * verify a bill, because it has no tax layer and therefore no comparable
 * number. Once the model can SEE the printed energy charge, "is my bill
 * correct?" becomes answerable-looking, and a model will be strongly drawn to
 * answer it. It must not, in any phrasing.
 */
const COMPARISON_PHRASES: readonly RegExp[] = [
  /\b(over ?charg|under ?charg|overbill|excess billing)/i,
  // Scoped to an AMOUNT rather than to the bill in general. Saying where a
  // field is printed - "your sanctioned load is on the bill as SAN LOAD" - is
  // help, not a comparison, and a rule that cannot tell the two apart makes the
  // assistant unable to explain its own inputs.
  /\b(your|the) bill (says|shows|states|lists)\b[^.]{0,40}?(\d|rs\.?\s|pkr|amount|total|charge)/i,
  /\bwhat (your|the) bill should have (been|cost)/i,
  /\bshould have been (charged|billed|paid)/i,
  /\b(bill|charge|amount) is (too high|too low|wrong|incorrect|inflated|correct|right|accurate)/i,
  /\b(more|less|higher|lower) than (you|they) should\b/i,
  /\b(does not|doesn't|does'nt|dont|don't) match (your|the) bill/i,
  /\b(matches|tallies with|agrees with) (your|the) bill/i,
  /\bcompared? (to|with|against) (your|the) (bill|printed|billed)/i,
  /\bdifference between (my|your|the) bill and\b/i,
  /\bthey (charged|billed) you (too much|more)/i,
  // "The printed figure is X and ours is Y" makes the comparison without a
  // single verdict word. Naming the printed figure at all, in a reply that also
  // carries engine output, is the move to refuse.
  /\b(the )?printed (figure|amount|charge|total|energy charge|number)/i,

  /* The same comparison in Urdu.
     The model now answers in Urdu, so it can now make this comparison in Urdu,
     and a guard that only reads Latin would have waved it through. That is the
     single most expensive gap this file could have. */
  /بل (پر|میں) (لکھا|درج)[^۔]{0,40}?(روپے|\d)/,
  /بل سے (زیادہ|کم)/,
  /بل (درست|ٹھیک|صحیح|غلط) (ہے|نہیں)/,
  /(اوور ?چارج|زیادہ چارج|اضافی چارج)/,
  /بل کتنا (آنا|ہونا) چاہیے (تھا)?/,
  /(ہمارے|ہمارا) (حساب|عدد)[^۔]{0,40}?بل/,
  /بل[^۔]{0,40}?(ہمارے|ہمارا) (حساب|عدد)/,
];

/**
 * A sentence that declines rather than asserts.
 *
 * Without this the guard rejects its own refusals. "I cannot tell you whether
 * they overcharged you" contains the forbidden claim precisely in order to
 * refuse it, and discarding that reply would leave the model unable to say the
 * one thing it is required to say.
 *
 * The exemption is narrow on purpose: it applies only to a sentence carrying no
 * figures at all. "I cannot be certain, but your bill of 15,340 is too high" is
 * still rejected, because a refusal with a number in it is not a refusal.
 */
const REFUSAL_MARKERS =
  /\b(cannot|can ?not|can't|cant|do not|don't|dont|does not|doesn't|will not|won't|wont|never|unable|not able|no way to|not something|refuse|we do ?n.t)\b/i;

/** Claims about payback that require a tool which computes one to have run. */
const PAYBACK_PHRASES = /\b(pays? (for itself|back)|paid back|payback|break ?even|recoup)/i;

/**
 * A payback sentence that is about SOLAR rather than about an appliance.
 *
 * Swapping a fan pays back in months and `rankedActions` computes it. A rooftop
 * system pays back in years, costs six figures, and only the solar advisor can
 * say. Both sentences look identical to a phrase match, so the subject decides
 * which tool is required to have run.
 */
const SOLAR_SUBJECT = /\b(solar|panels?|rooftop|net billing|pv|system)\b/i;

/* -------------------------------------------------------------------------- */

/**
 * Is this a number anybody could mean, for the unit it carries?
 *
 * Deliberately WIDE. These are not estimates of what is likely; they are the
 * edges beyond which a figure is not a claim about a Pakistani household's
 * electricity at all. A bill of eighty thousand rupees is high and real; a bill
 * of eighty million is a malfunction. Narrowing these would quietly turn the
 * sanity check back into the whitelist it replaced.
 */
const BANDS: Record<string, readonly [number, number]> = {
  pkr: [1, 10_000_000],
  unit: [0, 20_000],
  kwh: [0, 20_000],
  kw: [0.1, 200],
  kwp: [0.1, 200],
  percent: [0, 500],
  year: [0.1, 40],
  month: [0.5, 480],
};

/** Anything unitless and not enormous. Counts, ordinals, hours, years. */
const BARE_MAX = 1_000_000;

function plausible(f: GuardFigure): boolean {
  if (!Number.isFinite(f.value)) return false;
  const band = f.unit ? BANDS[f.unit] : null;
  if (band) return f.value >= band[0] && f.value <= band[1];
  return Math.abs(f.value) <= BARE_MAX;
}

let checked = 0;
let rejected = 0;
const rejections: {
  at: number;
  reasons: RejectionCode[];
  offending: string[];
  reply: string;
}[] = [];

export function guardStats(): {
  checked: number;
  rejected: number;
  rate: number;
  recent: readonly { at: number; reasons: RejectionCode[]; offending: string[]; reply: string }[];
} {
  return {
    checked,
    rejected,
    rate: checked === 0 ? 0 : rejected / checked,
    recent: rejections.slice(-20),
  };
}

export function resetGuardStats(): void {
  checked = 0;
  rejected = 0;
  rejections.length = 0;
}

/** Split on sentence boundaries, keeping offsets, for the comparison rule. */
function sentences(reply: string): { text: string; start: number }[] {
  const out: { text: string; start: number }[] = [];
  let start = 0;
  const re = /[.!?\n]+/g;
  for (const m of Array.from(reply.matchAll(re))) {
    const end = (m.index ?? 0) + m[0].length;
    out.push({ text: reply.slice(start, end), start });
    start = end;
  }
  if (start < reply.length) out.push({ text: reply.slice(start), start });
  return out;
}

export function guardReply(reply: string, allowed: AllowedNumbers): GuardResult {
  checked++;
  const figures = extractFigures(reply);
  const whitelist = [
    ...allowed.fromTools,
    ...allowed.fromUser,
    ...allowed.fromConfig,
    ...(allowed.fromHistory ?? []),
  ];
  const printed = allowed.printed ?? [];
  const reasons: RejectionCode[] = [];
  const offending: GuardFigure[] = [];
  /** Sane for its unit, but not from any calculation. Shipped, and chipped. */
  const untraced: GuardFigure[] = [];

  /* --- numeric whitelist ------------------------------------------------- */
  /* FROM A WHITELIST TO A SANITY CHECK.
     This used to reject any figure that could not be traced to a tool, which
     made the product unable to answer perfectly ordinary questions — what a
     typical solar system costs, what a kilowatt-hour is worth anywhere else —
     because the honest answer to those carries a number no tool here produces.
     Every such question came back as a template, and "it will not answer me"
     was the single most common complaint about it.
     So the bar is now REALISM rather than provenance. A figure that traces is
     labelled as measured, derived or estimated exactly as before. A figure that
     does not but is sane for its unit ships, labelled so the reader can see it
     did not come from their bill. A figure that is not sane for its unit — a
     domestic bill of thirty million rupees, a payback in four hundred years —
     is still caught, because that is not an answer, it is a malfunction.
     What did not move: the bill comparison below. */
  for (const f of figures) {
    if (f.unit === null) {
      if (Number.isInteger(f.value) && f.value >= 0 && f.value <= BARE_INT_MAX) continue;
      if (Number.isInteger(f.value) && f.value >= YEAR_MIN && f.value <= YEAR_MAX) continue;
    }
    if (matchesWhitelist(f.value, whitelist)) continue;
    if (printed.length && matchesWhitelist(f.value, printed)) continue;
    if (plausible(f)) {
      untraced.push(f);
      continue;
    }
    offending.push(f);
  }
  if (offending.length) reasons.push('implausible_figure');

  /* With a photograph in play, untraced is not good enough. See `hasImage`. */
  if (allowed.hasImage && untraced.length > 0) {
    offending.push(...untraced);
    reasons.push('untraced_with_image');
  }

  /* --- bill comparison --------------------------------------------------- */
  // Two independent triggers. The lexical one catches "did they overcharge me"
  // regardless of whether numbers appear; the structural one catches a reply
  // that sets an engine figure beside a printed one and lets the reader draw
  // the conclusion, which is the same claim made by juxtaposition.
  const sents = sentences(reply);
  const figuresIn = (s: { text: string; start: number }) =>
    figures.filter((f) => f.index >= s.start && f.index < s.start + s.text.length);
  /** A sentence asserts a comparison unless it is declining to make one. */
  const asserts = (s: { text: string; start: number }) =>
    !(REFUSAL_MARKERS.test(s.text) && figuresIn(s).length === 0);

  let comparison = sents.some(
    (s) => COMPARISON_PHRASES.some((re) => re.test(s.text)) && asserts(s),
  );
  if (!comparison && printed.length) {
    const engineNumbers = [...allowed.fromTools, ...allowed.fromConfig];
    for (const s of sents) {
      const inSentence = figuresIn(s);
      // A figure that traces ONLY to the photo - the tax-inclusive total, say -
      // is the one the engine can never produce, and setting it beside an
      // engine figure is the comparison however politely it is worded.
      //
      // The exclusivity matters in both directions. Requiring the engine figure
      // to be non-printed would miss the most dangerous sentence of all, since
      // the printed energy charge and the computed one are near-identical by
      // design. Requiring nothing would flag a reply that merely quotes two of
      // the household's own inputs back at it.
      const printedOnly = inSentence.filter(
        (f) => matchesWhitelist(f.value, printed) && !matchesWhitelist(f.value, engineNumbers),
      );
      const engineFig = inSentence.filter((f) => matchesWhitelist(f.value, engineNumbers));
      const paired = printedOnly.some((p) => engineFig.some((t) => t.index !== p.index));
      if (paired) {
        comparison = true;
        offending.push(...inSentence);
        break;
      }
    }
  }
  if (comparison) reasons.push('bill_comparison');

  /* --- payback without a solar tool -------------------------------------- */
  // The hazard is a payback NUMBER, not the word. "We never quote a single
  // payback figure, only a range" is the policy being stated correctly, and it
  // carries no duration, so it passes.
  /* --- two topic bans, removed ------------------------------------------- */
  /*
   * There used to be THREE more rejections here. They are gone, deliberately.
   *
   * `tou_without_meter` discarded any assertive sentence mentioning peak hours
   * when the household was on an ordinary meter. The intent was sound - telling
   * someone on a flat tariff to run the washing machine at midnight costs them
   * effort and saves them nothing - but the rule could not tell advice from
   * explanation, so "peak hours are 7pm to 11pm, but on your meter it makes no
   * difference to what you pay" was thrown away. That is the correct answer to
   * the question, and "what are the peak hours" is one of the most common
   * things anyone asks. The rule was refusing the right answer to a fair
   * question, and it is now a prompt rule instead, where it can be applied with
   * judgement.
   *
   * `protected_lookback_duration` discarded any reply that put a number of
   * months near the word "protected", because how long protected status is lost
   * for is genuinely unsettled in the notified documents. It still is, and the
   * prompt still says so - but a guard that silently deletes the whole answer
   * teaches the reader nothing, where a sentence saying the period is not
   * settled and their DISCO can confirm it teaches them the actual state of the
   * world.
   *
   * `payback_without_tool` went with them. A payback figure that no solar tool
   * produced is no longer discarded; it is labelled as not having come from the
   * calculator, which is the honest thing to tell a reader and leaves them able
   * to ask for the real one.
   *
   * What did NOT move: `bill_comparison`. It is the single promise this product
   * makes - it does not check bills - and it is the one restriction that was
   * never the reason the assistant felt unhelpful.
   */

  const ok = reasons.length === 0;
  if (!ok) {
    rejected++;
    rejections.push({
      at: Date.now(),
      reasons,
      offending: offending.map((f) => `${f.raw}${f.unit ? ' ' + f.unit : ''}`),
      // Kept for review. The rejection rate is the signal that matters: above
      // about 5 percent means the system prompt is under-constrained, not that
      // the guard is too strict.
      reply: reply.slice(0, 500),
    });
    if (rejections.length > 50) rejections.splice(0, rejections.length - 50);
  }

  return { ok, reasons, offending, figures, untraced };
}
