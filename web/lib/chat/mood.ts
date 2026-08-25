/**
 * Which face Bijli Baba wears on a given answer.
 *
 * Driven by what the engine actually returned, never by reading the sentiment
 * of his own prose. Prose sentiment is a guess about a guess: it would put a
 * concerned face on the word "unfortunately" in a sentence that was delivering
 * good news, and a pleased one on "saving" in a sentence explaining that there
 * is nothing to save. The tools already know whether the news is good.
 *
 * The mood belongs to the MESSAGE, not to the session. One conversation should
 * move between them - he is not in a mood, he is reacting to a figure - so it
 * is stored on each turn as it arrives and replays correctly from history.
 *
 * `reading` is deliberately absent from this function: it is a loading state,
 * it is decided in the browser by whether a request is in flight, and it never
 * describes a finished answer.
 */

export type Mood = 'rest' | 'pleased' | 'concerned' | 'reading';

/**
 * How close to a slab boundary counts as worth a face.
 *
 * A tenth of the month's units, because the question is really "will they cross
 * it before the month is out", and that depends on how fast they use units. A
 * fixed threshold gets that backwards at both ends: 20 units of headroom is
 * most of a week on a 90-unit month and about half a day on a 900-unit one.
 */
const NEAR_BOUNDARY_SHARE = 0.1;

/** Pull a named number out of anywhere in a tool result. */
function find(value: unknown, key: string): unknown {
  if (Array.isArray(value)) {
    for (const v of value) {
      const hit = find(v, key);
      if (hit !== undefined) return hit;
    }
    return undefined;
  }
  if (value && typeof value === 'object') {
    const row = value as Record<string, unknown>;
    if (key in row) return row[key];
    for (const v of Object.values(row)) {
      const hit = find(v, key);
      if (hit !== undefined) return hit;
    }
  }
  return undefined;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function moodFromToolResults(
  results: readonly unknown[],
  opts: { monthlyUnits?: number | null } = {},
): Mood {
  if (results.length === 0) return 'rest';

  /* 1. A target plan outranks everything else, because it is the answer to the
        question the household actually asked. Whether it closes the gap is the
        single most consequential thing on the turn. */
  const reachable = find(results, 'reachable');
  if (typeof reachable === 'boolean') return reachable ? 'pleased' : 'concerned';

  /* 2. A boundary in reach. This is the one genuinely alarming thing the
        tariff does - crossing 200 units reprices the whole month - and it is
        worth a face before it happens rather than after. */
  const toBoundary = num(find(results, 'unitsToBoundary'));
  const units = num(opts.monthlyUnits ?? null);
  if (toBoundary !== null && toBoundary >= 0 && units !== null && units > 0) {
    if (toBoundary < units * NEAR_BOUNDARY_SHARE) return 'concerned';
  }

  /* 3. Something real to save. Not "solar exists" - an actual ranked action
        with money attached. */
  const saving = num(find(results, 'combinedMonthlySavingPkr'));
  if (saving !== null && saving > 0) return 'pleased';

  return 'rest';
}

/**
 * The mood for a turn that never reached a tool.
 *
 * A refusal is not bad news and does not get the concerned face: he is not
 * worried, he is declining. Reserving `concerned` for figures keeps it
 * meaningful - a face that appears on every second message stops being read.
 */
export function moodFromSource(source: string): Mood {
  if (source === 'limit' || source === 'error') return 'concerned';
  return 'rest';
}
