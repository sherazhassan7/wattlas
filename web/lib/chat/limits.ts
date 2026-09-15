/**
 * Wattlas Bill Assistant - rate limit, spend cap and turn cap.
 *
 * The counters live in a shared store (see `store.ts`), not in this module.
 * On Vercel every request may be served by a fresh instance, so a module-level
 * Map counts nothing: ten concurrent requests can land on ten instances, each
 * seeing an empty map and each allowing the call. That is weak for a rate limit
 * and actively dangerous for a spend cap.
 *
 * WHAT REMAINS TRUE EVEN WITH REDIS. The spend cap is read before a call and
 * incremented after it, so requests already in flight when the cap is reached
 * will still complete. The overshoot is now bounded by concurrency - a handful
 * of calls - rather than by the number of instances Vercel happened to spin up,
 * which was unbounded. Tightening it further would mean reserving the estimated
 * cost before the call and refunding the difference, and the extra round trip
 * is not worth it at this budget.
 */

import { limitStore } from './store';

export interface LimitVerdict {
  readonly allowed: boolean;
  readonly reason?: 'rate_limited' | 'spend_cap' | 'turn_cap' | 'store_unavailable';
  readonly retryAfterSeconds?: number;
}

/* -------------------------------------------------------------------------- */
/* Per-IP rate limit                                                           */
/* -------------------------------------------------------------------------- */

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 8;

export async function checkRateLimit(ip: string): Promise<LimitVerdict> {
  try {
    const ok = await limitStore().hit(`wattlas:rate:${ip}`, MAX_PER_WINDOW, WINDOW_MS);
    return ok
      ? { allowed: true }
      : {
          allowed: false,
          reason: 'rate_limited',
          retryAfterSeconds: Math.ceil(WINDOW_MS / 1000),
        };
  } catch (e) {
    // FAIL OPEN. A Redis blip should not lock every household out of a tool
    // they are using to work out whether they can afford their bill. The cost
    // of being wrong here is a handful of extra calls, and the spend cap below
    // is the control that actually bounds the money.
    console.error('[wattlas-chat] rate limit store unavailable, allowing:', e);
    return { allowed: true };
  }
}

/* -------------------------------------------------------------------------- */
/* Daily spend cap                                                             */
/* -------------------------------------------------------------------------- */

/** Keyed by UTC date so the window is the same on every instance. */
function spendKey(now = Date.now()): string {
  return `wattlas:spend:${new Date(now).toISOString().slice(0, 10)}`;
}

/** Two days, so a key written just before midnight is still readable after. */
const SPEND_TTL_SECONDS = 172_800;

function configuredCap(): number | null {
  const cap = Number(process.env.CHAT_DAILY_SPEND_CAP_USD ?? '');
  return Number.isFinite(cap) && cap > 0 ? cap : null;
}

export async function dailySpendUsd(now = Date.now()): Promise<number> {
  try {
    return await limitStore().readSpend(spendKey(now));
  } catch {
    return 0;
  }
}

export async function recordSpend(usd: number, now = Date.now()): Promise<void> {
  if (usd <= 0) return;
  try {
    await limitStore().addSpend(spendKey(now), usd, SPEND_TTL_SECONDS);
  } catch (e) {
    // Logged, not thrown. The call has already happened and the money is
    // already spent; failing the user's request as well would help nobody.
    console.error('[wattlas-chat] could not record spend:', e);
  }
}

export async function checkSpendCap(now = Date.now()): Promise<LimitVerdict> {
  const cap = configuredCap();
  if (cap === null) return { allowed: true };

  let spent: number;
  try {
    spent = await limitStore().readSpend(spendKey(now));
  } catch (e) {
    // FAIL CLOSED, unlike the rate limit. This is the only thing standing
    // between a bug and an unbounded bill on a personal card, and a cap that
    // opens when it cannot see the counter is not a cap. Failing closed costs
    // the chat; the form still answers the same questions, so the user is
    // inconvenienced rather than stranded.
    console.error('[wattlas-chat] SPEND CAP STORE UNAVAILABLE, refusing calls:', e);
    return { allowed: false, reason: 'store_unavailable' };
  }

  if (spent >= cap) {
    // Loudly, because a silent cap looks exactly like a broken deployment.
    console.error(
      `[wattlas-chat] DAILY SPEND CAP REACHED: $${spent.toFixed(4)} of $${cap}. ` +
        'Chat is answering from the form fallback until midnight UTC.',
    );
    return { allowed: false, reason: 'spend_cap' };
  }
  return { allowed: true };
}

/** Test seam. Clears the in-memory driver; a no-op against Redis. */
export function resetLimits(): void {
  limitStore().reset();
}

/* -------------------------------------------------------------------------- */
/* Turn cap                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Thirty turns per session.
 *
 * Not a cost control - the spend cap does that - but a quality one. A
 * conversation this long has usually stopped converging, and the honest move is
 * to send the household to the form, which answers the whole question at once
 * instead of a slice at a time.
 *
 * Raised from fifteen. That was set when most turns were one question and one
 * answer; the assistant now has the household's own figures in front of it and
 * conversations genuinely run longer because they are getting somewhere. Being
 * cut off mid-thread by a cap is indistinguishable, from the household's side,
 * from the thing refusing to answer - and the daily spend cap is what actually
 * stands between this and a large bill.
 *
 * Counted from the transcript the browser sends, so it is per conversation
 * rather than per person and needs no shared state.
 */
export const MAX_TURNS = 30;

export function checkTurnCap(turnsSoFar: number): LimitVerdict {
  return turnsSoFar >= MAX_TURNS ? { allowed: false, reason: 'turn_cap' } : { allowed: true };
}
