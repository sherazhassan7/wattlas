'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronUp, X } from 'lucide-react';

import BijliBaba from '@/components/bijli-baba';
import ChatPanel from './chat/ChatPanel';
import { CONTEXT_EVENT, CONTEXT_HANDOFF, handoffWasAskedFor } from '@/lib/chat/context';
import type { HandoffDetail } from '@/lib/chat/context';
import type { Bill } from '@/lib/i18n/dictionaries/en/bill';

/**
 * The assistant, as a thing in the corner rather than a column.
 *
 * It used to be half the screen: above 60rem the results and the chat were
 * mounted side by side, permanently. That is a good layout for someone who has
 * already worked out what the page is, and a bad one for the person this page
 * is actually for. Landing on a split screen where the left half is a form of
 * twenty-five inputs and the right half is a chatbot asks you to decide which
 * of two tools you are using before you have understood either.
 *
 * So it collapses to one button. The conversation is still one press away, it
 * still receives the figures the moment the form is submitted, and it now
 * announces itself with a dot instead of occupying the room.
 *
 * THREE THINGS THIS HAS TO GET RIGHT
 *
 * 1. The panel is mounted lazily and then kept. Not mounting it until first
 *    press keeps the chat's JavaScript off the critical path for someone who
 *    only wants their units worked out; keeping it mounted afterwards, merely
 *    hidden, means closing the dock does not throw away the conversation. A
 *    chat that forgets what you said when you glance at your results is worse
 *    than no chat.
 * 2. It opens itself on a handoff. "Ask about these figures" fires an event
 *    that nothing is listening to while the dock is shut, which is why
 *    `requestHandoff` buffers it - see lib/chat/context.ts. This opens, which
 *    mounts the panel, which drains the buffer.
 * 3. Focus goes in and comes back. Opening moves focus into the panel;
 *    closing, by button or by Escape, returns it to the launcher. Without the
 *    return trip a keyboard user who shuts the dock is dropped at the top of
 *    the document.
 */
export default function ChatLauncher({
  label,
  sub,
  t,
  chat,
  upload,
}: {
  label: string;
  sub: string;
  t: Bill['launcher'];
  chat: Bill['chatUi'];
  upload: Bill['upload'];
}) {
  const [open, setOpen] = useState(false);
  /* Mounted-ever, not mounted-now. See note 1 above. */
  const [everOpened, setEverOpened] = useState(false);
  const [unread, setUnread] = useState(false);

  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  /* The listeners below are registered once and would otherwise close over the
     value of `open` from first render. */
  const openRef = useRef(false);
  openRef.current = open;

  const openDock = useCallback(() => {
    setOpen(true);
    setEverOpened(true);
    setUnread(false);
  }, []);

  const closeDock = useCallback(() => {
    setOpen(false);
    buttonRef.current?.focus();
  }, []);

  useEffect(() => {
    /* A HANDOFF IS NOT ALWAYS A REQUEST TO OPEN.

       Two different things arrive on this event. One is the reader pressing
       "Ask about these figures" or an "Ask about this" beside a section: they
       asked, so the panel opens. The other is the results page quietly handing
       over its figures and a worked-out opening line the moment it renders,
       which nobody asked for.

       Both were opening the panel, so submitting the form threw the chat over
       the results before the reader had seen a single number of their own.
       That is the exact behaviour the note below already forbids for a context
       write, and there is no reason a handoff should be exempt.

       So the silent one primes and waits: the opening line is buffered for
       whenever they do press the bar, and the dot says there is something
       there. Nothing is lost by waiting, because the panel is not where the
       answer is. */
    const onHandoff = (e: Event) => {
      const detail = (e as CustomEvent<HandoffDetail>).detail;
      if (handoffWasAskedFor(detail)) {
        openDock();
        return;
      }
      if (!openRef.current) setUnread(true);
    };
    /* A context write while the dock is shut is the assistant learning
       something without anyone seeing it happen. The dot is the whole of the
       notification: no toast, no sound, no auto-open. Opening a panel someone
       did not ask for, over results they are reading, is the behaviour that
       makes people close chat widgets for good. */
    const onWrite = () => {
      if (!openRef.current) setUnread(true);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openRef.current) closeDock();
    };
    window.addEventListener(CONTEXT_HANDOFF, onHandoff);
    window.addEventListener(CONTEXT_EVENT, onWrite);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener(CONTEXT_HANDOFF, onHandoff);
      window.removeEventListener(CONTEXT_EVENT, onWrite);
      window.removeEventListener('keydown', onKey);
    };
  }, [openDock, closeDock]);

  useEffect(() => {
    if (open) panelRef.current?.focus();
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="wb-launch"
        aria-expanded={open}
        aria-controls="wb-dock"
        onClick={() => (open ? closeDock() : openDock())}
      >
        {/* His face, not a chat glyph. The button is the only place most people
            will meet him, and a speech bubble says "widget" where a face says
            "someone". He rests here: he is not delighted to see you, he is
            ready to work. */}
        <BijliBaba mood="rest" size={56} className="wb-launch__face" />
        <span className="wb-launch__label">
          <span className="wb-launch__name">{label}</span>
          <span className="wb-launch__sub">{sub}</span>
        </span>
        <ChevronUp size={18} strokeWidth={2.2} aria-hidden="true" className="wb-launch__go" />
        {unread && !open && <span className="wb-launch__dot" aria-hidden="true" />}
        {unread && !open && <span className="wb-sr">{t.ready}</span>}
      </button>

      {everOpened && (
        <div className="wb-dockwrap" hidden={!open}>
          {/* The scrim is what makes the bar's promise true. A bar across the
              middle of the page that opened a card in the corner read as a
              mismatch; a bar that dims the page and puts him in the centre of
              it reads as going somewhere. It is also the second way out, for
              everyone who reaches for "click outside" before Escape. */}
          <div className="wb-dock__scrim" onClick={closeDock} aria-hidden="true" />
          <div
            id="wb-dock"
            ref={panelRef}
            className="wb-dock"
            role="dialog"
            aria-modal="true"
            aria-label={t.dialog}
            tabIndex={-1}
          >
            <div className="wb-dock__bar">
              <BijliBaba mood="rest" size={52} className="wb-dock__face" />
              <span className="wb-dock__title">
                <span className="wb-dock__name">{t.name}</span>
                <span className="wb-dock__role">{t.role}</span>
              </span>
              <button
                type="button"
                className="wb-dock__close"
                onClick={closeDock}
                aria-label={t.close}
              >
                <X size={18} strokeWidth={2} />
              </button>
            </div>
            <div className="wb-dock__body">
              <ChatPanel t={chat} upload={upload} embedded />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
