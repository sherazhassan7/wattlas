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
 */
export function route(input: string): RouteHit | null {
  const text = normalise(input);
  if (!text) return null;
  const tokens = text.split(' ');
  if (tokens.length > MAX_ROUTABLE_WORDS) return null;

  let best: RouteHit | null = null;
  for (const entry of ANSWERS) {
    let score = 0;
    let all = true;
    for (const group of entry.triggers) {
      const matched = group.filter((stem) => hasStem(tokens, text, normalise(stem)));
      if (matched.length === 0) {
        all = false;
        break;
      }
      score += matched.reduce((m, s) => Math.max(m, s.length), 0);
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
