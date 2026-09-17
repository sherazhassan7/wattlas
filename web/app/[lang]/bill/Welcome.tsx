'use client';

import { useEffect, useRef, useState } from 'react';
import { FileUp, ListChecks, MessageCircle, ReceiptText, Scale } from 'lucide-react';
import Link from '@/components/i18n/link';
import type { Bill } from '@/lib/i18n/dictionaries/en/bill';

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
  { icon: ReceiptText, color: '#4A7AA5', head: 'billHead', body: 'billBody' },
  { icon: ListChecks, color: '#2E9E8B', head: 'oneHead', body: 'oneBody' },
  { icon: MessageCircle, color: '#8A4FA8', head: 'babaHead', body: 'babaBody' },
  { icon: Scale, color: '#B23A2E', head: 'estHead', body: 'estBody' },
] as const;

export default function Welcome({ t }: { t: Bill['welcome'] }) {
  const [show, setShow] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    /* NO LONGER SHOWN UNPROMPTED.
       This used to open itself on a first visit, and that made sense when the
       page opened on "units this month" with no explanation of why anyone
       should know that number. The page now opens on "show me your bill" with a
       dropzone and one sentence, which explains itself - so a modal in front of
       it is a door to close before you can start. It stays reachable from "How
       this page works", where somebody who wants it can ask for it. */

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
        <p className="wb-welcome__eyebrow">{t.eyebrow}</p>
        <h2 id="wb-welcome-title" className="wb-welcome__title">
          {t.title}
        </h2>

        <ul className="wb-welcome__points">
          {POINTS.map(({ icon: Icon, color, head, body }) => (
            <li key={head} className="wb-welcome__point">
              <span className="wb-welcome__icon" style={{ color }} aria-hidden="true">
                <Icon size={18} strokeWidth={1.9} />
              </span>
              <span>
                <strong>{t[head]}</strong>
                {t[body]}
              </span>
            </li>
          ))}
        </ul>

        <div className="wb-welcome__actions">
          <button type="button" className="wb-submit" onClick={dismiss} autoFocus>
            {t.start}
          </button>
          <Link href="/bill" className="wb-welcome__alt" onClick={dismiss}>
            <FileUp size={15} strokeWidth={1.9} aria-hidden="true" />
            {t.uploadInstead}
          </Link>
        </div>
      </div>
    </dialog>
  );
}
