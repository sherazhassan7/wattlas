'use client';

import { useEffect, useRef, useState } from 'react';
import Link from '@/components/i18n/link';

import {
  CONTEXT_EVENT,
  CONTEXT_HANDOFF,
  clearContext,
  greeting,
  readContext,
  takePendingHandoff,
  writeContext,
} from '@/lib/chat/context';
import type { HandoffDetail, HouseholdContext } from '@/lib/chat/context';
import { useLocale } from '@/lib/i18n/locale-context';

import PhotoCapture from '../photo/PhotoCapture';
import { RichReply } from './richText';
import { cityLabel } from '../cities';
import Ltr from '@/components/i18n/ltr';
import type { Bill } from '@/lib/i18n/dictionaries/en/bill';
import BijliBaba from '@/components/bijli-baba';
import type { Mood } from '@/components/bijli-baba';

interface Figure {
  raw: string;
  provenance: 'measured' | 'derived' | 'estimated' | 'synthetic' | 'stated' | 'general';
}

/**
 * The chip beside every figure, in the reader's language.
 *
 * It used to be a module constant in English. On an Urdu page that put an
 * English word against every number in an Urdu answer - and the chip is the
 * justification for printing the number at all, so it is the last thing that
 * should be unreadable to the person reading the number.
 */
function provLabels(t: Bill['chatUi']): Record<Figure['provenance'], string> {
  return {
    measured: t.provMeasured,
    derived: t.provDerived,
    estimated: t.provEstimated,
    synthetic: t.provSynthetic,
    stated: t.provStated,
    general: t.provGeneral,
  };
}

interface Turn {
  role: 'user' | 'assistant';
  content: string;
  contentUr?: string | null;
  figures?: Figure[];
  source?: string;
  /* Stored per message, not per session. He is not in a mood - he is reacting
     to a figure - so a conversation moves between faces and a reloaded
     transcript replays the right one against each answer. */
  mood?: Mood;
}

/**
 * `<Ltr>` when the run really is English, and nothing at all when it is not.
 *
 * These lines used to be English inside an Urdu page, so every one of them was
 * wrapped to stop bidi reordering pulling their punctuation about. Now they are
 * Urdu on an Urdu page, and forcing an Urdu sentence left-to-right is the exact
 * bug `<Ltr>` exists to prevent, in reverse.
 */
function Maybe({ ltr, children }: { ltr: boolean; children: React.ReactNode }) {
  return ltr ? <Ltr>{children}</Ltr> : <>{children}</>;
}

/**
 * Split a sentence around a `{slot}` so a link can sit inside it.
 *
 * The sentence stays one dictionary key, which is what lets Urdu put the link
 * somewhere else in the clause. A missing slot yields the whole sentence and an
 * empty tail, so a translation that dropped it renders as prose rather than as
 * a blank line.
 */
function splitSlot(text: string, slot: string): [string, string] {
  const at = text.indexOf(slot);
  if (at < 0) return [text, ''];
  return [text.slice(0, at), text.slice(at + slot.length)];
}

/** How many suggestions are on screen at once, and how long each set stays. */
const SUGGESTIONS_SHOWN = 3;
const ROTATE_MS = 6000;

/**
 * The rotating suggestion strip.
 *
 * Keyed on the text so React swaps the nodes and the fade runs; without a key
 * the same three buttons have their labels rewritten in place and the change is
 * invisible, which defeats the point of rotating at all.
 *
 * `aria-live` is deliberately absent. A screen reader being interrupted every
 * six seconds to be read three questions it did not ask for is not an
 * improvement; the buttons are reachable in the tab order whenever the reader
 * wants them, and rotation pauses the moment focus lands inside.
 */
function Suggestions({
  openers,
  busy,
  onPick,
  onPause,
  label,
  ltr,
  compact = false,
}: {
  openers: readonly string[];
  busy: boolean;
  onPick: (q: string) => void;
  onPause: (paused: boolean) => void;
  label: string;
  /** False on the Urdu page, where the questions are themselves Urdu. */
  ltr: boolean;
  compact?: boolean;
}) {
  return (
    <div
      className={`wb-chat__openers${compact ? ' wb-chat__openers--compact' : ''}`}
      onMouseEnter={() => onPause(true)}
      onMouseLeave={() => onPause(false)}
      onFocusCapture={() => onPause(true)}
      onBlurCapture={() => onPause(false)}
    >
      {compact && <span className="wb-chat__openers-label">{label}</span>}
      {openers.map((o) => (
        <button
          key={o}
          type="button"
          className="wb-chat__opener"
          onClick={() => onPick(o)}
          disabled={busy}
        >
          <Maybe ltr={ltr}>{o}</Maybe>
        </button>
      ))}
    </div>
  );
}

export default function ChatPanel({
  t,
  upload,
  embedded = false,
}: {
  t: Bill['chatUi'];
  /* PhotoCapture is mounted inside the composer as well as on its own route,
     so its strings have to reach here too. */
  upload: Bill['upload'];
  embedded?: boolean;
}) {
  /* The page already knows what language it is in, so the panel asks it rather
     than taking a prop threaded through three components that do not otherwise
     care. It travels to the model as an output instruction: see URDU_RULES in
     lib/chat/prompt.ts. */
  const lang = useLocale();
  const urdu = lang === 'ur';
  const labels = provLabels(t);
  const [turns, setTurns] = useState<Turn[]>([]);
  /* Three questions built from this household's own bill, sent across with the
     opener. They replace the generic pool, because the answer to "what is a
     unit" is already on the page they just came from. */
  const [opening, setOpening] = useState<{ text: string; questions: readonly string[] } | null>(
    null,
  );
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [context, setContext] = useState<HouseholdContext | null>(null);
  const [capturing, setCapturing] = useState(false);
  /* True once session storage has actually been read. The buffered handoff
     waits on this: draining it during the very first render would send the
     question with `context` still null, which is precisely the bug the
     handoff exists to prevent. */
  const [hydrated, setHydrated] = useState(false);
  /* Rotation stops while the pointer or the keyboard is inside the strip. A
     suggestion that moves as you reach for it is worse than no suggestion. */
  const [paused, setPaused] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  /* Whether the reader was following the conversation, updated on THEIR scroll.
     Not measured at render time: by then the incoming message has already grown
     the log, so a tall reply pushes the geometry out of range and the check
     concludes they had scrolled away when all that happened is that the answer
     arrived. Recording the intent when they express it is the only version of
     this that holds. */
  const following = useRef(true);

  /* Session storage is a browser API, so it can only be read after mount.
     Rendering the cold state first and filling it in is correct rather than a
     compromise: the server has no idea what is in this tab, and pretending
     otherwise is what produces a hydration mismatch. */
  useEffect(() => {
    setContext(readContext());
    setHydrated(true);
    // The form writes the context while this panel is already mounted beside
    // it at the wide breakpoint, so the panel listens rather than reading once.
    const onWrite = () => setContext(readContext());
    window.addEventListener(CONTEXT_EVENT, onWrite);
    return () => window.removeEventListener(CONTEXT_EVENT, onWrite);
  }, []);

  /* The visible handoff, fired by a button on the results.
     A `message` is sent; a `prefill` only lands in the composer and takes
     focus. The split is deliberate: a click that silently spends money is a
     worse product than one that shows you the question first and waits.

     No dependency array. `send` closes over the current turns, busy flag and
     context, so a listener registered once would send the first question with
     a stale history for the rest of the session. Re-registering each render is
     the cheap, correct version of that. */
  /** What a handoff means, wherever it arrived from. */
  function applyHandoff(detail: HandoffDetail) {
    /* HE SPEAKS FIRST. Finished text, composed on the results page from figures
       already computed there, so this costs no model call and cannot carry a
       number nothing produced. The suggestions replace the generic openers with
       three built from this household's own bill. */
    if (detail.opening) {
      setOpening(detail.opening);
      setTurns((prev) =>
        prev.length
          ? prev
          : [{ role: 'assistant', content: detail.opening!.text, figures: [], mood: 'pleased' }],
      );
      return;
    }
    if (detail.message) {
      void send(detail.message);
      return;
    }
    if (detail.prefill) {
      setDraft(detail.prefill);
      const input = inputRef.current;
      if (input) {
        input.focus();
        input.setSelectionRange(detail.prefill.length, detail.prefill.length);
      }
    }
  }

  useEffect(() => {
    const onHandoff = (e: Event) => {
      // We are handling it live, so the buffer must not hand it to the
      // drain effect a second time.
      takePendingHandoff();
      applyHandoff((e as CustomEvent<HandoffDetail>).detail ?? {});
    };
    window.addEventListener(CONTEXT_HANDOFF, onHandoff);
    return () => window.removeEventListener(CONTEXT_HANDOFF, onHandoff);
  });

  /* The handoff that arrived before this panel existed.
     Pressing "Ask about these figures" opens the launcher, and opening the
     launcher is what mounts this component - so the event has already been and
     gone by the time the listener above is attached. It waits for `hydrated`
     rather than running on mount so that `send` closes over a context that has
     actually been read; the guard ref keeps it to one delivery. */
  const drained = useRef(false);
  useEffect(() => {
    if (!hydrated || drained.current) return;
    drained.current = true;
    const detail = takePendingHandoff();
    if (!detail) return;
    applyHandoff(detail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  /* Scroll the LOG, never the page.
     This was `endRef.current.scrollIntoView({ block: 'end' })`, and
     scrollIntoView walks up and scrolls every scrollable ancestor it finds -
     including the window. At the wide breakpoint that meant asking a question
     threw the reader from wherever they were in their results back to the top
     of the document, which reads as the page breaking rather than as a scroll.
     Setting scrollTop on the container cannot touch an ancestor, which is the
     entire reason for doing it this way.

     And only while they are following along. Someone re-reading a paragraph
     three turns up has not asked to be moved; that is the same bug at a
     smaller scale. See `following` for why that is a ref and not a
     measurement. */
  useEffect(() => {
    const log = logRef.current;
    if (log && following.current) {
      log.scrollTop = log.scrollHeight;
      log.dataset.atEnd = 'true';
    }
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
      const res = await fetch('/api/bill/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // The context rides along on every turn, but it is only the INPUTS -
        // units, city, load, the appliance list. Never a computed result, and
        // never the photograph, which was read once and discarded.
        body: JSON.stringify({ message: question, history, context, lang }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(typeof data?.error === 'string' ? data.error : t.errGeneric);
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
          mood: (data.mood ?? 'rest') as Mood,
        },
      ]);
      if (data.exhausted) setExhausted(true);
    } catch {
      setError(t.errOffline);
    } finally {
      setBusy(false);
    }
  }

  const pool = context ? t.warmOpeners : t.coldOpeners;

  /** His opening line, with the city spelled the way the reader spells it. */
  const hello = (ctx: HouseholdContext) =>
    greeting(ctx, t.greeting, cityLabel(ctx.household.city, lang));

  /* The link sits inside the sentence, and Urdu puts it in a different place,
     so the slot is split at render rather than the sentence being three keys. */
  const [coldBefore, coldAfter] = splitSlot(t.coldNote, '{form}');

  /* Which window of the pool is on screen. Reset whenever the pool changes, so
     filling in the form swaps you onto the warm questions at the top of the
     list rather than three-quarters of the way through it. */
  const [offset, setOffset] = useState(0);
  useEffect(() => setOffset(0), [pool]);
  useEffect(() => {
    if (paused || busy || exhausted) return;
    // Motion in the corner of the eye is a cost, and someone reading an answer
    // did not ask to pay it. prefers-reduced-motion is a stated preference
    // about exactly this, so it stops the rotation rather than just shortening
    // the fade.
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setOffset((n) => n + SUGGESTIONS_SHOWN), ROTATE_MS);
    return () => clearInterval(t);
  }, [paused, busy, exhausted, pool]);

  /* Theirs if we have them, and then they do not rotate — a question built from
     this household's own bill is worth more than three generic ones cycling,
     and a list that moves under the cursor is a list you cannot read. */
  const openers = opening?.questions.length
    ? [...opening.questions]
    : Array.from({ length: SUGGESTIONS_SHOWN }, (_, i) => pool[(offset + i) % pool.length]!);

  return (
    <div className={`wb-chat${embedded ? ' wb-chat--embedded' : ''}`}>
      <div
        className="wb-chat__log"
        ref={logRef}
        aria-live="polite"
        onScroll={(e) => {
          const el = e.currentTarget;
          const fromEnd = el.scrollHeight - el.scrollTop - el.clientHeight;
          following.current = fromEnd < 80;
          // Drives the fade at the foot of the log: there is nothing below when
          // you are at the end, so nothing should look like it is being cut
          // off. Written to the DOM rather than to state because it fires on
          // every scroll frame, and re-rendering a transcript at 60fps to move
          // a gradient is not a trade worth making.
          el.dataset.atEnd = fromEnd < 4 ? 'true' : 'false';
        }}
      >
        {turns.length === 0 && !capturing && (
          <div className="wb-chat__empty">
            {context ? (
              <p className="wb-chat__greeting">
                <Maybe ltr={!urdu}>{hello(context)}</Maybe>
              </p>
            ) : (
              <>
                {/* His line, in his voice, in the serif. The old version opened
                    by explaining our own cost model to somebody who had come
                    here about a bill. */}
                <p className="wb-chat__greeting">
                  <Maybe ltr={!urdu}>{t.coldGreeting}</Maybe>
                </p>
                <p className="wb-hint wb-chat__coldnote">
                  <Maybe ltr={!urdu}>
                    {coldBefore}
                    <Link href="/bill">{t.coldNoteForm}</Link>
                    {coldAfter}
                  </Maybe>
                </p>
              </>
            )}
            <Suggestions
              openers={openers}
              busy={busy}
              onPick={send}
              onPause={setPaused}
              label={t.tryAsking}
              ltr={!urdu}
            />
          </div>
        )}

        {turns.map((t, i) => (
          <div key={i} className={`wb-msg wb-msg--${t.role}`}>
            {/* The face sits at the TOP of the bubble group, not centred against
                it. Centring drifts him down the page as an answer gets longer,
                which reads as him sinking. */}
            {t.role === 'assistant' && (
              <BijliBaba mood={t.mood ?? 'rest'} size={60} className="wb-msg__face" />
            )}
            <div className="wb-msg__col">
              {/* A div, not a p. The renderer emits elements, and block
                  children inside a paragraph are invalid HTML that the
                  browser silently unnests - which breaks the bubble. */}
              <div className="wb-msg__body">
                {t.role === 'assistant' ? (
                  <RichReply
                    text={urdu && t.contentUr ? t.contentUr : t.content}
                    figures={t.figures ?? []}
                    labels={labels}
                  />
                ) : (
                  t.content
                )}
              </div>
              {/* The Urdu twin is a footnote under the English answer - and in
                  Urdu it is the answer, so there is no footnote to draw. */}
              {t.contentUr && !urdu && <p className="wb-msg__ur">{t.contentUr}</p>}
            </div>
          </div>
        ))}

        {/* His own loading state. No spinner over his face - the raised brow is
            the indicator, and it is paired with words so it is never the only
            signal that something is happening. */}
        {busy && (
          <div className="wb-msg wb-msg--assistant">
            <BijliBaba mood="reading" size={60} className="wb-msg__face" />
            <div className="wb-msg__col">
              <p className="wb-msg__body wb-msg__thinking">Reading that…</p>
            </div>
          </div>
        )}
      </div>

      {capturing && (
        <PhotoCapture
          t={upload}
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
                content: hello(ctx),
                figures: [],
                source: 'context',
              },
            ]);
          }}
        />
      )}

      {error && <p className="wb-error">{error}</p>}

      {/* Once the conversation is running the openers are gone from the log,
          and with them any sign that there is more this can be asked. The strip
          moves above the composer and keeps turning over. */}
      {turns.length > 0 && !exhausted && (
        <Suggestions
          openers={openers}
          busy={busy}
          onPick={send}
          onPause={setPaused}
          label={t.tryAsking}
          ltr={!urdu}
          compact
        />
      )}

      <form
        className="wb-chat__composer"
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        <label className="wb-label" htmlFor="wb-chat-input">
          {t.label}
        </label>
        <textarea
          ref={inputRef}
          id="wb-chat-input"
          className="wb-input wb-chat__input"
          rows={2}
          value={draft}
          maxLength={2000}
          placeholder={t.placeholder}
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
            {context?.source === 'photo' ? t.readAnother : t.showBill}
          </button>
          <button type="submit" className="wb-submit" disabled={busy || exhausted || !draft.trim()}>
            {busy ? t.reading : t.ask}
          </button>
        </div>
      </form>

      {/* Kept on its own line. Inline right-to-left text inside an English
          sentence reflows unpredictably at 360 px and the punctuation ends up
          on the wrong side of the clause. */}
      <div className="wb-chat__note">
        <p className="wb-hint">
          {t.romanNote.split('{form}')[0]}
          <Link href="/bill">{t.romanNoteForm}</Link>
          {t.romanNote.split('{form}')[1]}
        </p>
        {t.urduAlso && <p className="wb-msg__ur">{t.urduAlso}</p>}
      </div>

      {context && (
        <p className="wb-hint wb-chat__privacy">
          {t.privacy}{' '}
          <button
            type="button"
            className="wb-linkish"
            onClick={() => {
              clearContext();
              setContext(null);
            }}
          >
            {t.forget}
          </button>
          .
        </p>
      )}
    </div>
  );
}
