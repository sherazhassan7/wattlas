import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MAX_TURNS,
  checkRateLimit,
  checkSpendCap,
  checkTurnCap,
  dailySpendUsd,
  recordSpend,
  resetLimits,
} from './limits';
import { limitStore, setStore, upstashConfigured } from './store';
import type { LimitStore } from './store';
import { supportsEffort } from './providers/anthropic';

const CAP = process.env.CHAT_DAILY_SPEND_CAP_USD;

beforeEach(() => {
  setStore(null);
  resetLimits();
  process.env.CHAT_DAILY_SPEND_CAP_USD = '1';
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  setStore(null);
  vi.restoreAllMocks();
  if (CAP === undefined) delete process.env.CHAT_DAILY_SPEND_CAP_USD;
  else process.env.CHAT_DAILY_SPEND_CAP_USD = CAP;
});

describe('the shared store', () => {
  it('falls back to memory when Upstash is not configured', () => {
    expect(upstashConfigured()).toBe(false);
    expect(limitStore().name).toBe('memory');
  });

  it('holds one spend total across separate callers', async () => {
    // The whole point of moving off module state. Two "instances" would each
    // have seen zero before; now the second sees what the first spent.
    await recordSpend(0.4);
    await recordSpend(0.4);
    expect(await dailySpendUsd()).toBeCloseTo(0.8, 6);
    expect((await checkSpendCap()).allowed).toBe(true);

    await recordSpend(0.4);
    const verdict = await checkSpendCap();
    expect(verdict.allowed).toBe(false);
    expect(verdict.reason).toBe('spend_cap');
  });

  it('keys spend by UTC date, so the window is the same everywhere', async () => {
    const day1 = Date.parse('2026-08-07T23:59:00Z');
    const day2 = Date.parse('2026-08-08T00:01:00Z');
    await recordSpend(5, day1);
    expect((await checkSpendCap(day1)).allowed).toBe(false);
    expect((await checkSpendCap(day2)).allowed).toBe(true);
  });

  it('rate limits within a sliding window', async () => {
    const ip = '203.0.113.7';
    for (let i = 0; i < 8; i++) {
      expect((await checkRateLimit(ip)).allowed, `call ${i}`).toBe(true);
    }
    const blocked = await checkRateLimit(ip);
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe('rate_limited');
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    // A different address is unaffected.
    expect((await checkRateLimit('203.0.113.8')).allowed).toBe(true);
  });
});

/**
 * The two failure directions are deliberately opposite, and that asymmetry is
 * the point: one control protects the user's patience, the other protects the
 * owner's card.
 */
describe('what happens when the store is unreachable', () => {
  const broken: LimitStore = {
    name: 'broken',
    async hit() {
      throw new Error('ECONNRESET');
    },
    async addSpend() {
      throw new Error('ECONNRESET');
    },
    async readSpend() {
      throw new Error('ECONNRESET');
    },
    reset() {},
  };

  it('the rate limit FAILS OPEN', async () => {
    setStore(broken);
    // A Redis blip must not lock a household out of a tool they are using to
    // work out whether they can afford their bill.
    expect((await checkRateLimit('198.51.100.1')).allowed).toBe(true);
  });

  it('the spend cap FAILS CLOSED', async () => {
    setStore(broken);
    // A cap that opens when it cannot see its counter is not a cap. The chat
    // stops; the form still answers the same questions, so the user is
    // inconvenienced rather than stranded.
    const verdict = await checkSpendCap();
    expect(verdict.allowed).toBe(false);
    expect(verdict.reason).toBe('store_unavailable');
  });

  it('the spend cap stays open when no cap is configured at all', async () => {
    setStore(broken);
    delete process.env.CHAT_DAILY_SPEND_CAP_USD;
    // Nothing to enforce, so nothing to fail closed about.
    expect((await checkSpendCap()).allowed).toBe(true);
  });

  it('a failed write does not fail the user request', async () => {
    setStore(broken);
    await expect(recordSpend(0.01)).resolves.toBeUndefined();
  });
});

/**
 * The wire format, exercised against a stub.
 *
 * This is money code that cannot be run for real without credentials, so the
 * commands and the response parsing are pinned here. A typo in a command name
 * would otherwise surface as a cap that silently never trips.
 */
describe('the Upstash driver', () => {
  let sent: unknown[][] = [];

  function stubFetch(results: unknown[]) {
    return vi.fn(async (_url: string, init?: { body?: string }) => {
      sent.push(JSON.parse(init?.body ?? '[]'));
      return {
        ok: true,
        json: async () => results.map((result) => ({ result })),
      } as unknown as Response;
    });
  }

  beforeEach(() => {
    sent = [];
    process.env.UPSTASH_REDIS_REST_URL = 'https://example.upstash.io/';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'token';
    setStore(null);
  });

  afterEach(() => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    setStore(null);
  });

  it('is selected once the credentials are present', () => {
    expect(upstashConfigured()).toBe(true);
    expect(limitStore().name).toBe('upstash');
  });

  it('counts a hit with a sliding window in one round trip', async () => {
    vi.stubGlobal('fetch', stubFetch([1, 1, 3, 1]));
    const allowed = await limitStore().hit('k', 8, 60_000);
    expect(allowed).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0].map((c) => (c as string[])[0])).toEqual([
      'ZREMRANGEBYSCORE',
      'ZADD',
      'ZCARD',
      'PEXPIRE',
    ]);
  });

  it('takes its own hit back out when it rejects', async () => {
    // Otherwise a client that keeps trying extends the window it is waiting on
    // and can never get back in.
    vi.stubGlobal('fetch', stubFetch([1, 1, 99, 1]));
    const allowed = await limitStore().hit('k', 8, 60_000);
    expect(allowed).toBe(false);
    expect(sent).toHaveLength(2);
    expect((sent[1][0] as string[])[0]).toBe('ZREM');
  });

  it('adds spend as a float with an expiry', async () => {
    vi.stubGlobal('fetch', stubFetch(['0.375', 1]));
    const total = await limitStore().addSpend('k', 0.125, 172_800);
    expect(total).toBeCloseTo(0.375, 6);
    expect((sent[0][0] as (string | number)[])[0]).toBe('INCRBYFLOAT');
    expect((sent[0][1] as (string | number)[])[0]).toBe('EXPIRE');
  });

  it('reads a missing key as zero rather than NaN', async () => {
    vi.stubGlobal('fetch', stubFetch([null]));
    expect(await limitStore().readSpend('k')).toBe(0);
  });

  it('surfaces a Redis-level error rather than swallowing it', async () => {
    // The caller decides fail-open or fail-closed; the driver must not decide
    // for it by quietly returning a zero.
    vi.stubGlobal('fetch', async () => ({
      ok: true,
      json: async () => [{ error: 'WRONGTYPE' }],
    }));
    await expect(limitStore().readSpend('k')).rejects.toThrow(/WRONGTYPE/);
  });

  it('never wipes production state from a test seam', async () => {
    vi.stubGlobal('fetch', stubFetch([]));
    limitStore().reset();
    expect(sent).toHaveLength(0);
  });
});

describe('the turn cap needs no shared state', () => {
  it('counts from the transcript the browser sends', () => {
    // Bound to the constant, not to a literal. The cap is a product decision
    // that has already moved once; a test that hardcodes the number fails for
    // the wrong reason the next time it does.
    expect(checkTurnCap(MAX_TURNS - 1).allowed).toBe(true);
    expect(checkTurnCap(MAX_TURNS).allowed).toBe(false);
    expect(checkTurnCap(MAX_TURNS).reason).toBe('turn_cap');
  });
});

describe('the effort parameter is only sent where it exists', () => {
  it('is off for the default model', () => {
    // Haiku 4.5 is the default and rejects output_config.effort with a 400.
    // Getting this wrong would break every request rather than costing a
    // little more, which is why the unknown case defaults to off.
    expect(supportsEffort('claude-haiku-4-5')).toBe(false);
    expect(supportsEffort('claude-sonnet-4-5')).toBe(false);
    expect(supportsEffort('some-future-model')).toBe(false);
    expect(supportsEffort('')).toBe(false);
  });

  it('is on for the models that carry it', () => {
    expect(supportsEffort('claude-opus-5')).toBe(true);
    expect(supportsEffort('claude-opus-4-8')).toBe(true);
    expect(supportsEffort('claude-sonnet-5')).toBe(true);
    expect(supportsEffort('claude-sonnet-4-6')).toBe(true);
    expect(supportsEffort('claude-fable-5')).toBe(true);
  });
});
