'use client';

import { useEffect, useRef, useState } from 'react';
import { Camera, ListChecks, MessageCircle, ReceiptText, Scale } from 'lucide-react';
import Link from 'next/link';

/**
 * What this page is, said once, to someone who has never seen it.
 *
 * The complaint that produced this was that a first-time visitor cannot tell
 * what they are supposed to DO here. The form opens on "Units this month",
 * which is only an obvious question if you are already holding a bill and
 * already know that the UNITS box is the one that matters. Everyone else reads
 * it as a demand for information they do not have.
 *
 * Four cards, then a button. It is deliberately not a guided tour with
 * spotlights and arrows: a tour has to be sat through, it breaks the moment the
 * layout changes underneath it, and it interrupts the same person twice - once
 * to explain the page and once to get out of the way. This says the four things
 * that stop someone bouncing and then leaves.
 *
 * WHY BROWSER STORAGE AND NOT AN IP ADDRESS
 *
 * "Show it to anyone whose IP has not been here before" needs a server that
 * records the IP address of every visitor, which is exactly the kind of thing
 * this page tells people it does not do - the form is worked out locally and
 * the standing promise is that nothing leaves the browser unless they ask a
 * question. It would also be wrong in practice: Pakistani households sit behind
 * carrier-grade NAT in very large groups, so one address is thousands of homes
 * that would each be treated as a returning visitor, while a phone on mobile
 * data draws a new address every few hours and would be shown the tour forever.
 * A key in this browser is both more accurate and nobody's business but the
 * reader's.
 */

const SEEN_KEY = 'wattlas.bill.welcome.v1';

/** Fired by the "How this works" link so the tour can be summoned back. */
export const SHOW_WELCOME = 'wattlas:billWelcome';

const POINTS = [
  {
    icon: ReceiptText,
    color: '#4A7AA5',
    title: 'Have your bill with you',
    body: 'We ask for a few boxes off it: UNITS, SAN LOAD and BILL MONTH. The paper copy, the PDF or the photo on your phone all work.',
  },
  {
    icon: ListChecks,
    color: '#2E9E8B',
    title: 'One question at a time',
    body: 'Answer, press Next. Nothing is a wall of fields, and anything you are unsure about can be skipped. The answer just gets rougher.',
  },
  {
    icon: MessageCircle,
    color: '#8A4FA8',
    title: 'Bijli Baba is in the corner',
    body: 'He has read thirty years of these. Ask him anything in English or Roman Urdu. When you finish the form he gets your figures, so you never type them twice.',
  },
  {
    icon: Scale,
    color: '#B23A2E',
    title: 'These are estimates',
    body: 'It works out what the published tariff says your units cost. It does not check your bill and will never tell you your bill is wrong.',
  },
] as const;

export default function Welcome() {
  const [show, setShow] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    let seen = true;
    try {
      seen = window.localStorage.getItem(SEEN_KEY) !== null;
    } catch {
      // Storage blocked outright, so we cannot tell whether they are new. Not
      // interrupting is the safe half of that guess: the alternative shows this
      // dialog on every single load, which is how a helpful thing turns into
      // the reason someone leaves.
      seen = true;
    }
    if (!seen) setShow(true);

    const onSummon = () => setShow(true);
    window.addEventListener(SHOW_WELCOME, onSummon);
    return () => window.removeEventListener(SHOW_WELCOME, onSummon);
  }, []);

  /* showModal(), not an `open` attribute. The native top layer gives us the
     focus trap, Escape, inertness of the page behind and ::backdrop for free,
     and all four are things a hand-rolled overlay gets subtly wrong. */
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (show && !el.open) el.showModal();
    if (!show && el.open) el.close();
  }, [show]);

  function dismiss() {
    try {
      window.localStorage.setItem(SEEN_KEY, String(Date.now()));
    } catch {
      // Nothing to do. They see it again next time, which is survivable.
    }
    setShow(false);
  }

  return (
    <dialog ref={ref} className="wb-welcome" onClose={dismiss} aria-labelledby="wb-welcome-title">
      <div className="wb-welcome__inner">
        <p className="wb-welcome__eyebrow">Before you start</p>
        <h2 id="wb-welcome-title" className="wb-welcome__title">
          Work out where your electricity goes
        </h2>

        <ul className="wb-welcome__points">
          {POINTS.map(({ icon: Icon, color, title, body }) => (
            <li key={title} className="wb-welcome__point">
              <span className="wb-welcome__icon" style={{ color }} aria-hidden="true">
                <Icon size={18} strokeWidth={1.9} />
              </span>
              <span>
                <strong>{title}</strong>
                {body}
              </span>
            </li>
          ))}
        </ul>

        <div className="wb-welcome__actions">
          <button type="button" className="wb-submit" onClick={dismiss} autoFocus>
            Got it, start
          </button>
          <Link href="/bill/photo" className="wb-welcome__alt" onClick={dismiss}>
            <Camera size={15} strokeWidth={1.9} aria-hidden="true" />
            Read it from a photo instead
          </Link>
        </div>
      </div>
    </dialog>
  );
}
