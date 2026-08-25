/**
 * Wattlas Bill Assistant - the regex router.
 *
 * Answers the most common questions with ZERO provider calls.
 *
 * Two reasons, and the second is the better one. Cost and latency, obviously:
 * "what is a unit" does not need a frontier model. But also reliability - a
 * fixed answer to a fixed question is more trustworthy than a generated one,
 * and these are exactly the questions where being wrong would undermine
 * everything else the product says.
 *
 * Two exceptions to "answers the most common questions", both of which only
 * apply once we know the household. An entry marked `generalOnly` is skipped,
 * and so is ANY entry when the question is phrased in the first person. Both
 * exist for the same reason: a stock answer to someone who has already given us
 * their figures reads as the tool having forgotten them, and that impression is
 * expensive to undo.
 *
 * Matching is on stems, not exact strings, because Roman Urdu spelling varies
 * by writer and there is no correct form to match against. "kaise", "kese",
 * "kaisay" are the same word to the person typing it and have to be the same
 * word here.
 */

import cannedJson from '@/data/canned-answers.json';

export interface CannedAnswer {
  readonly id: string;
  readonly triggers: readonly (readonly string[])[];
  readonly answer: string;
  readonly answerUr?: string;
  /**
   * This answer is a DEFINITION, and a household we already know deserves a
   * calculation instead of one. See `_generalOnly` in the JSON for the full
   * reasoning; the short version is that "how much will solar save me" was
   * returning a generic three-tips paragraph to someone who had just typed in
   * their units, their city and their appliance list.
   */
  readonly generalOnly?: boolean;
  /**
   * Pinned. Returned even for a known household asking in the first person.
   *
   * Exactly one entry carries this and it is not an optimisation. See
   * `_alwaysCanned` in the JSON: the lookback duration is unresolved in the
   * notified documents, the canned text is the honest answer, and sending the
   * question to a model aims it at the very thing the guard's
   * `protected_lookback_duration` rule exists to reject - which would replace a
   * good answer with a stonewall.
   */
  readonly alwaysCanned?: boolean;
}

const ANSWERS = (cannedJson as { answers: CannedAnswer[] }).answers;

/** Lowercase, strip punctuation, collapse whitespace. */
export function normalise(input: string): string {
  return input
    .toLowerCase()
    // Anything that is not a letter, digit, space or percent sign becomes a
    // space. Written as an explicit range rather than a Unicode property escape
    // so it compiles under this project's TypeScript target; the ranges cover
    // Latin, Arabic and Urdu script, which is the whole audience.
    .replace(/[^a-z0-9À-ɏ؀-ۿݐ-ݿ\s%]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Does `stem` appear in the text as a word or the start of one?
 *
 * Prefix matching rather than equality so "units", "unit" and "yunits" all hit
 * the same entry. Anchored at the start of a token so "unit" does not match
 * inside "community", which is the failure mode of naive substring search.
 */
function hasStem(tokens: readonly string[], normalisedText: string, stem: string): boolean {
  if (stem.includes(' ')) return normalisedText.includes(stem);
  return tokens.some((t) => t.startsWith(stem));
}

/**
 * Longest question the router will answer, in words.
 *
 * Canned answers are definitions. "What is a unit" is a definition; "I use 271
 * units a month on a 3 kW connection in Lahore, where is that money going" is
 * not, even though it contains the words "unit" and "what". Without this gate
 * the trigger groups match anywhere in the sentence and a long, specific
 * question gets a glossary entry instead of an answer, which is the worst
 * failure this layer can produce: confidently off-topic and free.
 *
 * Set above the longest real canned question - "if I cross 200 units how long
 * until I get protected back" is twelve words - so nothing legitimate is lost.
 * A long definitional question falls through to the model, which answers it
 * properly with tools. That costs a fraction of a cent and is the right way to
 * be wrong.
 */
const MAX_ROUTABLE_WORDS = 14;

/**
 * Is this question about THEM, rather than about the world?
 *
 * The `generalOnly` flag on individual answers turned out to be necessary but
 * not sufficient. It requires somebody to have foreseen which entries would be
 * asked personally, and the first thing that got past it was "what was my bill
 * amount and my sanctioned load", which matched the sanctioned-load glossary
 * entry and returned its definition to a household whose sanctioned load we
 * were holding at the time.
 *
 * A stock definition is a fine answer to "what is sanctioned load" and a bad
 * one to "what is MY sanctioned load", and the difference between those is not
 * a property of the entry - it is a property of how the question was asked. So
 * this is checked per question rather than per answer, and it catches the
 * entries nobody thought to flag.
 *
 * Only consulted when a household is known. Asked by a stranger, "what is my
 * sanctioned load" has no better answer than the definition.
 *
 * Roman Urdu included, since it is half of what this router exists to match.
 * "mera", "meri", "mujhe", "mere" all carry the same possessive.
 */
const FIRST_PERSON =
  /\b(my|mine|i|i'm|im|me|we|our|mera|meri|mere|mujhe|mujh|hamara|hamari|apna|apni)\b/i;

export interface RouteHit {
  readonly id: string;
  readonly answer: string;
  readonly answerUr?: string;
  readonly score: number;
}

/**
 * The best canned answer for this question, or null to fall through to the
 * provider.
 *
 * An answer fires only when EVERY trigger group has a member present, so
 * "what is a slab" hits the slab entry and "slab" alone does not.
 *
 * Scoring is the LONGEST match in each group, summed - not the count of
 * matches. Counting rewards an entry for listing many near-synonyms, which is a
 * property of how the JSON was written rather than of how well it fits the
 * question, and it makes the broad entry beat the specific one. Under length
 * scoring, "if I cross 200 units how long until I get protected back" reaches
 * the unresolved-lookback answer rather than the general threshold explainer,
 * which matters: one of those two says nothing the documents do not settle.
 *
 * Each match is then weighted by how RARE its stem is across the whole answer
 * set - see `weightOf`. Length alone was still the wrong measure of fit, and it
 * shipped a wrong answer to one of our own suggestion pills: "what happens if I
 * go over 200 units" scored 8 on the unit glossary ("unit" 4 + "what" 4) and 7
 * on the threshold entry ("200" 3 + "over" 4), so the tool answered a question
 * about the 200-unit cliff with the definition of a kilowatt-hour. "200" is the
 * most informative token in that sentence and it lost for being three
 * characters long.
 */
/**
 * How many entries list each stem.
 *
 * Computed once. A stem that appears in one entry's triggers identifies that
 * entry; a stem that appears in six identifies nothing, and matching it is
 * barely evidence at all. This is the standard inverse-document-frequency idea,
 * and it is the property length was standing in for badly.
 */
const STEM_SPREAD: ReadonlyMap<string, number> = (() => {
  const counts = new Map<string, number>();
  for (const entry of ANSWERS) {
    const seen = new Set<string>();
    for (const group of entry.triggers) {
      for (const stem of group) seen.add(normalise(stem));
    }
    // Array.from, not `for...of` over the Set: this project compiles to ES5 and
    // iterating a Set directly needs downlevelIteration.
    for (const stem of Array.from(seen)) counts.set(stem, (counts.get(stem) ?? 0) + 1);
  }
  return counts;
})();

/**
 * What a matched stem is worth.
 *
 * Length still contributes, because a longer stem is a longer piece of the
 * question accounted for, but it is divided by how many entries share the stem.
 * A unique stem keeps its full length; one shared by five entries keeps a
 * fifth of it.
 */
function weightOf(stem: string): number {
  const normalised = normalise(stem);
  return normalised.length / (STEM_SPREAD.get(normalised) ?? 1);
}

export function route(
  input: string,
  opts: { hasHousehold?: boolean } = {},
): RouteHit | null {
  const text = normalise(input);
  if (!text) return null;
  const tokens = text.split(' ');
  if (tokens.length > MAX_ROUTABLE_WORDS) return null;

  const personal = !!opts.hasHousehold && FIRST_PERSON.test(text);

  let best: RouteHit | null = null;
  for (const entry of ANSWERS) {
    // A known household outranks a stock definition. Falling through costs a
    // fraction of a cent and buys an answer about THEM, which is the whole
    // reason they filled the form in.
    if (opts.hasHousehold && !entry.alwaysCanned && (entry.generalOnly || personal)) continue;
    let score = 0;
    let all = true;
    for (const group of entry.triggers) {
      const matched = group.filter((stem) => hasStem(tokens, text, normalise(stem)));
      if (matched.length === 0) {
        all = false;
        break;
      }
      score += matched.reduce((m, s) => Math.max(m, weightOf(s)), 0);
    }
    if (!all) continue;
    if (!best || score > best.score) {
      best = {
        id: entry.id,
        answer: entry.answer,
        ...(entry.answerUr ? { answerUr: entry.answerUr } : {}),
        score,
      };
    }
  }
  return best;
}

/** Every canned answer, for the guard test that checks all of them pass. */
export function allCannedAnswers(): readonly CannedAnswer[] {
  return ANSWERS;
}
