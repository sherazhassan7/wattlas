'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';

import { CONTEXT_EVENT, clearContext, greeting, readContext, writeContext } from '@/lib/chat/context';
import type { HouseholdContext } from '@/lib/chat/context';

import PhotoCapture from '../photo/PhotoCapture';

interface Figure {
  raw: string;
  provenance: 'measured' | 'derived' | 'estimated' | 'synthetic';
}

interface Turn {
  role: 'user' | 'assistant';
  content: string;
  contentUr?: string | null;
  figures?: Figure[];
  source?: string;
}

const PROV_LABEL: Record<Figure['provenance'], string> = {
  measured: 'measured',
  derived: 'derived',
  estimated: 'estimated',
  synthetic: 'placeholder',
};

/**
 * Render one reply with a provenance chip beside every figure.
 *
 * The form puts a chip on every number it prints. If the chat did not, the chat
 * would become the place where that rule quietly lapses, and it is the surface
 * where a number is most likely to be screenshotted and repeated.
 *
 * Matching is by literal token, longest first, so "8,970.10" is chipped before
 * the "8" inside it can be.
 */
function WithChips({ text, figures }: { text: string; figures: Figure[] }) {
  if (!figures.length) return <>{text}</>;

  const byRaw = new Map<string, Figure['provenance']>();
  for (const f of figures) if (!byRaw.has(f.raw)) byRaw.set(f.raw, f.provenance);
  const tokens = Array.from(byRaw.keys()).sort((a, b) => b.length - a.length);
  if (!tokens.length) return <>{text}</>;

  const escaped = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(${escaped.join('|')})`, 'g');
  const parts = text.split(re);

  return (
    <>
      {parts.map((part, i) => {
        const prov = byRaw.get(part);
        if (i % 2 === 1 && prov) {
          return (
            <span className="wb-chatnum" key={i}>
              {part}
              <span className={`wb-prov wb-prov--${prov}`}>{PROV_LABEL[prov]}</span>
            </span>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

const COLD_OPENERS = [
  'What is a unit?',
  'What happens if I go over 200 units?',
  'How do I lower my bill?',
  'Do I need three phase for solar?',
];

const WARM_OPENERS = [
  'Where are my units going?',
  'What should I change first?',
  'Is solar worth it for me?',
  'How close am I to the next slab?',
];

export default function ChatPanel({ embedded = false }: { embedded?: boolean }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [context, setContext] = useState<HouseholdContext | null>(null);
  const [capturing, setCapturing] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  /* Session storage is a browser API, so it can only be read after mount.
     Rendering the cold state first and filling it in is correct rather than a
     compromise: the server has no idea what is in this tab, and pretending
     otherwise is what produces a hydration mismatch. */
  useEffect(() => {
    setContext(readContext());
    // The form writes the context while this panel is already mounted beside
    // it at the wide breakpoint, so the panel listens rather than reading once.
    const onWrite = () => setContext(readContext());
    window.addEventListener(CONTEXT_EVENT, onWrite);
    return () => window.removeEventListener(CONTEXT_EVENT, onWrite);
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [turns, busy]);

  async function send(text: string) {
    const question = text.trim();
    if (!question || busy || exhausted) return;
    setError(null);
    setDraft('');
    const history = turns.map((t) => ({ role: t.role, content: t.content }));
    setTurns((prev) => [...prev, { role: 'user', content: question }]);
    setBusy(true);

    try {
      const res = await fetch('/bill/chat/api', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // The context rides along on every turn, but it is only the INPUTS -
        // units, city, load, the appliance list. Never a computed result, and
        // never the photograph, which was read once and discarded.
        body: JSON.stringify({ message: question, history, context }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(typeof data?.error === 'string' ? data.error : 'That did not go through.');
        return;
      }
      setTurns((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: String(data.reply ?? ''),
          contentUr: data.replyUr ?? null,
          figures: Array.isArray(data.figures) ? data.figures : [],
          source: data.source,
        },
      ]);
      if (data.exhausted) setExhausted(true);
    } catch {
      setError('No connection. The form on the bill page works offline of this chat.');
    } finally {
      setBusy(false);
    }
  }

  const openers = context ? WARM_OPENERS : COLD_OPENERS;

  return (
    <div className={`wb-chat${embedded ? ' wb-chat--embedded' : ''}`}>
      <div className="wb-chat__log" aria-live="polite">
        {turns.length === 0 && !capturing && (
          <div className="wb-chat__empty">
            {context ? (
              <p className="wb-chat__greeting">{greeting(context)}</p>
            ) : (
              <p className="wb-hint">
                Ask about anything on your bill. Common questions are answered instantly and cost
                nothing; the rest go to a model that is only allowed to quote figures the calculator
                produced. Attach a photo of your bill, or fill in the{' '}
                <Link href="/bill">form</Link>, and I will stop asking you for figures.
              </p>
            )}
            <div className="wb-chat__openers">
              {openers.map((o) => (
                <button
                  key={o}
                  type="button"
                  className="wb-chat__opener"
                  onClick={() => send(o)}
                  disabled={busy}
                >
                  {o}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((t, i) => (
          <div key={i} className={`wb-msg wb-msg--${t.role}`}>
            <p className="wb-msg__body">
              {t.role === 'assistant' && t.figures ? (
                <WithChips text={t.content} figures={t.figures} />
              ) : (
                t.content
              )}
            </p>
            {t.contentUr && <p className="wb-msg__ur">{t.contentUr}</p>}
          </div>
        ))}

        {busy && (
          <div className="wb-msg wb-msg--assistant">
            <p className="wb-msg__body wb-msg__thinking">Working that out…</p>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {capturing && (
        <PhotoCapture
          onCancel={() => setCapturing(false)}
          onConfirm={(ctx) => {
            // The photograph itself is already gone. What survives is this
            // object, the same one the form writes.
            writeContext(ctx);
            setContext(ctx);
            setCapturing(false);
            setTurns((prev) => [
              ...prev,
              {
                role: 'assistant',
                content: greeting(ctx),
                figures: [],
                source: 'context',
              },
            ]);
          }}
        />
      )}

      {error && <p className="wb-error">{error}</p>}

      <form
        className="wb-chat__composer"
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        <label className="wb-label" htmlFor="wb-chat-input">
          Your question
        </label>
        <textarea
          id="wb-chat-input"
          className="wb-input wb-chat__input"
          rows={2}
          value={draft}
          maxLength={2000}
          placeholder="e.g. what does SAN LOAD mean on my bill?"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send(draft);
            }
          }}
          disabled={exhausted}
        />
        <div className="wb-chat__actions">
          <button
            type="button"
            className="wb-chat__attach"
            onClick={() => setCapturing(true)}
            disabled={busy || exhausted || capturing}
          >
            {context?.source === 'photo' ? 'Read another bill' : 'Attach a photo of your bill'}
          </button>
          <button type="submit" className="wb-submit" disabled={busy || exhausted || !draft.trim()}>
            {busy ? 'Working…' : 'Ask'}
          </button>
        </div>
      </form>

      {/* Kept on its own line. Inline right-to-left text inside an English
          sentence reflows unpredictably at 360 px and the punctuation ends up
          on the wrong side of the clause. */}
      <p className="wb-hint">
        Roman Urdu works. If a question does not land, the <Link href="/bill">form</Link> asks the
        same things in fields.
      </p>
      <p className="wb-msg__ur">اردو میں بھی پوچھ سکتے ہیں۔</p>

      {context && (
        <p className="wb-hint">
          Your bill details are held in this browser tab until you close it, and are sent to the AI
          provider when you ask a question.{' '}
          <button
            type="button"
            className="wb-linkish"
            onClick={() => {
              clearContext();
              setContext(null);
            }}
          >
            Forget them now
          </button>
          .
        </p>
      )}
    </div>
  );
}
