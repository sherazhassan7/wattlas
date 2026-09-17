/**
 * POST /bill/chat/api
 *
 * Server side only. The API key lives in `CHAT_API_KEY` and is read inside the
 * provider adapter, which runs here; it is never a `NEXT_PUBLIC_` variable and
 * never crosses to the browser.
 *
 * Thin on purpose. The order of operations - rate limit, spend cap, turn cap,
 * refusal, router, provider, tools, guard, log - lives in `lib/chat/turn.ts`
 * so the red-team suite can drive it directly. A safety property reachable only
 * through HTTP is a safety property nobody tests.
 *
 * NOTE ON THE PATH. Next's App Router will not accept a `route.ts` and a
 * `page.tsx` in the same segment, and the chat needs both a page at /bill/chat
 * and an endpoint. The endpoint therefore sits one level down.
 */

import { NextResponse } from 'next/server';

import { runTurn } from '@/lib/chat/turn';
import { parseContext } from '@/lib/chat/context';
import type { ChatMessage } from '@/lib/chat/provider';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Longest single message we will consider. Past this it is not a question. */
const MAX_MESSAGE_CHARS = 2000;
const MAX_HISTORY = 40;

function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip') ?? 'unknown';
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Send JSON.' }, { status: 400 });
  }

  const b = (body ?? {}) as Record<string, unknown>;
  const message = typeof b.message === 'string' ? b.message.trim() : '';
  if (!message) {
    return NextResponse.json({ error: 'Type a question first.' }, { status: 400 });
  }
  if (message.length > MAX_MESSAGE_CHARS) {
    return NextResponse.json(
      { error: 'That is longer than I can read at once. Ask it in a sentence or two.' },
      { status: 400 },
    );
  }

  // History arrives from the browser, so it is untrusted. Roles are narrowed to
  // the two the transcript can legitimately contain: a client that claimed a
  // `tool` role could otherwise forge a tool result and, with it, whitelist any
  // number it liked. Tool results are only ever appended server-side.
  const history: ChatMessage[] = Array.isArray(b.history)
    ? (b.history as unknown[])
        .slice(-MAX_HISTORY)
        .map((m) => (m && typeof m === 'object' ? (m as Record<string, unknown>) : {}))
        .filter((m) => typeof m.content === 'string' && (m.role === 'user' || m.role === 'assistant'))
        .map((m) => ({
          role: m.role as 'user' | 'assistant',
          content: String(m.content).slice(0, MAX_MESSAGE_CHARS),
        }))
    : [];

  // Parsed, not cast. The context arrives from a browser tab, so it is
  // untrusted in exactly the way the history is: `parseContext` returns null on
  // anything it does not recognise, which starts the chat cold rather than
  // letting a malformed or hostile payload through to the engine.
  //
  // NOTE THERE IS NO `images` FIELD, deliberately. A photograph is read once by
  // /bill/photo/api and turned into this context; it never rides along on a
  // chat turn. Re-sending an image every turn would multiply the cost of a
  // conversation by the size of the picture, and there is no route here by
  // which that can happen by accident.
  const context = parseContext(b.context ?? b.household ?? null);
  const printed = Array.isArray(b.printed)
    ? (b.printed as unknown[]).filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
    : undefined;
  /* Whitelisted rather than trusted. It is a two-value enum and anything else
     is English - the browser sends it, and the browser is not ours. */
  const lang = b.lang === 'ur' ? 'ur' : 'en';

  try {
    const result = await runTurn({
      message,
      history,
      household: context,
      ip: clientIp(req),
      lang,
      ...(printed?.length ? { printed } : {}),
    });

    return NextResponse.json({
      reply: result.reply,
      replyUr: result.replyUr ?? null,
      source: result.source,
      exhausted: result.source === 'limit' || result.source === 'error',
      // The browser is told which figures were checked and where each came
      // from, so the transcript can carry the same provenance chips the form
      // does. It is never told which figures were REJECTED: that text is
      // discarded, and it lives only in a server-side log line for review.
      guarded: result.guard ? result.guard.ok : null,
      figures: result.figures ?? [],
      // Which face to draw beside this answer. Decided server-side from the
      // tool results - see lib/chat/mood.ts.
      mood: result.mood ?? 'rest',
    });
  } catch (e) {
    console.error('[wattlas-chat] route failure', e);
    return NextResponse.json(
      {
        reply:
          'Something went wrong at our end. The form on the bill page works without the chat and gives you ' +
          'the same numbers.',
        source: 'error',
        exhausted: true,
        mood: 'concerned',
      },
      { status: 200 },
    );
  }
}
