/**
 * Wattlas Bill Assistant - shared state for the caps.
 *
 * WHY THIS EXISTS. The deployment target is Vercel, where every request may be
 * served by a fresh instance. Counters held in a module-level Map therefore do
 * not count anything useful: ten concurrent requests can land on ten instances,
 * each seeing an empty map, each cheerfully allowing the call. For the rate
 * limit that is merely weak. For the daily spend cap it is the difference
 * between a bounded bill and an unbounded one on a personal card.
 *
 * So the two counters live in Redis. Upstash is the default because it speaks
 * HTTP rather than a socket protocol, which is what a serverless function can
 * actually hold open, and it needs no SDK - the whole client is the `pipeline`
 * function below.
 *
 * The in-memory driver stays, for local development and for the tests. It is a
 * fallback, not a mode anyone should be in on Vercel, and `describeStore` says
 * so loudly when it detects that combination.
 */

export interface LimitStore {
  readonly name: string;
  /**
   * Record a hit against a sliding window. Resolves true when it is allowed.
   * Rejecting must NOT leave the hit recorded, or a client that keeps trying
   * would hold its own window open forever.
   */
  hit(key: string, limit: number, windowMs: number): Promise<boolean>;
  /** Add to a running float total, returning the new total. */
  addSpend(key: string, usd: number, ttlSeconds: number): Promise<number>;
  /** Read a running float total. Zero when the key is absent. */
  readSpend(key: string): Promise<number>;
  /** Test seam. No-op against Redis; nothing here should clear production state. */
  reset(): void;
}

/* -------------------------------------------------------------------------- */
/* Upstash over REST                                                           */
/* -------------------------------------------------------------------------- */

interface PipelineResult {
  result?: unknown;
  error?: string;
}

async function pipeline(commands: (string | number)[][]): Promise<unknown[]> {
  const url = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/+$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('Upstash is not configured.');

  const res = await fetch(`${url}/pipeline`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(commands),
    // Never let Next cache a counter read. Without this a rate-limit check
    // could be served from a cached response and always return the same count.
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Upstash HTTP ${res.status}`);

  const json = (await res.json()) as PipelineResult[];
  if (!Array.isArray(json)) throw new Error('Upstash returned an unexpected body.');
  const failed = json.find((r) => r.error);
  if (failed) throw new Error(`Upstash: ${failed.error}`);
  return json.map((r) => r.result);
}

function upstashStore(): LimitStore {
  return {
    name: 'upstash',

    /**
     * Sliding window on a sorted set, in one round trip.
     *
     * A fixed window (INCR plus EXPIRE) would be one command cheaper and lets
     * a client fire twice the limit across a window boundary. The sorted set
     * keeps the behaviour identical to the in-memory driver, so local
     * development and production do not diverge on the one thing that is hard
     * to reproduce locally.
     */
    async hit(key, limit, windowMs) {
      const now = Date.now();
      const member = `${now}-${Math.random().toString(36).slice(2, 10)}`;
      const results = await pipeline([
        ['ZREMRANGEBYSCORE', key, 0, now - windowMs],
        ['ZADD', key, now, member],
        ['ZCARD', key],
        ['PEXPIRE', key, windowMs],
      ]);
      const count = Number(results[2] ?? 0);
      if (count <= limit) return true;
      // Over the limit: take our own hit back out, so a client that keeps
      // hammering is not extending the window it is waiting on.
      await pipeline([['ZREM', key, member]]).catch(() => undefined);
      return false;
    },

    async addSpend(key, usd, ttlSeconds) {
      const results = await pipeline([
        ['INCRBYFLOAT', key, usd],
        ['EXPIRE', key, ttlSeconds],
      ]);
      return Number(results[0] ?? 0);
    },

    async readSpend(key) {
      const results = await pipeline([['GET', key]]);
      const raw = results[0];
      const n = raw === null || raw === undefined ? 0 : Number(raw);
      return Number.isFinite(n) ? n : 0;
    },

    reset() {
      // Deliberately nothing. A test that could wipe the production spend
      // counter is a worse bug than the one it was written to catch.
    },
  };
}

/* -------------------------------------------------------------------------- */
/* In memory, for local development and the tests                              */
/* -------------------------------------------------------------------------- */

function memoryStore(): LimitStore {
  const windows = new Map<string, number[]>();
  const totals = new Map<string, number>();

  return {
    name: 'memory',

    async hit(key, limit, windowMs) {
      const now = Date.now();
      const list = (windows.get(key) ?? []).filter((t) => now - t < windowMs);
      if (list.length >= limit) {
        windows.set(key, list);
        return false;
      }
      list.push(now);
      windows.set(key, list);
      if (windows.size > 5000) {
        for (const [k, v] of Array.from(windows.entries())) {
          if (v.every((t) => now - t >= windowMs)) windows.delete(k);
        }
      }
      return true;
    },

    async addSpend(key, usd) {
      const next = (totals.get(key) ?? 0) + usd;
      totals.set(key, next);
      return next;
    },

    async readSpend(key) {
      return totals.get(key) ?? 0;
    },

    reset() {
      windows.clear();
      totals.clear();
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Selection                                                                   */
/* -------------------------------------------------------------------------- */

let cached: LimitStore | null = null;
let override: LimitStore | null = null;
let warned = false;

/** Test seam. */
export function setStore(s: LimitStore | null): void {
  override = s;
  cached = null;
}

export function upstashConfigured(): boolean {
  return !!(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

export function limitStore(): LimitStore {
  if (override) return override;
  if (cached) return cached;

  if (upstashConfigured()) {
    cached = upstashStore();
    return cached;
  }

  // Running serverless without a shared store means the caps count nothing.
  // Say so once, at the point it first matters, rather than letting it be
  // discovered on an invoice.
  if (!warned && (process.env.VERCEL || process.env.NODE_ENV === 'production')) {
    warned = true;
    console.error(
      '[wattlas-chat] NO SHARED LIMIT STORE. UPSTASH_REDIS_REST_URL and ' +
        'UPSTASH_REDIS_REST_TOKEN are unset, so the daily spend cap and the rate limit are ' +
        'held per instance and will not hold across serverless invocations. Set them, or set ' +
        'CHAT_PROVIDER=none until you have.',
    );
  }
  cached = memoryStore();
  return cached;
}
