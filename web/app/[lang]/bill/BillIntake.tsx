'use client';

import { useRef, useState } from 'react';
import { FileUp, Keyboard, RotateCcw } from 'lucide-react';

import BijliBaba from '@/components/bijli-baba';
import type { Bill } from '@/lib/i18n/dictionaries/en/bill';

import { DocumentError, readBillDocument, type DocumentResult } from './readDocument';

/**
 * The first question, which is no longer a question.
 *
 * WHAT THIS REPLACES. `/bill` used to open on a twenty-five-field form whose
 * first input was "units this month" — a number printed on a piece of paper the
 * household was, in most cases, holding at that moment. The tool that could
 * read that paper existed, and it was two clicks away behind a nav card, so the
 * default path was the slowest one. This inverts it: the document is the first
 * thing asked for, and typing is the fallback for anyone who would rather.
 *
 * The escape is deliberately not buried. Somebody with no bill to hand, or no
 * wish to send a photograph of one anywhere, must be able to see the way past
 * this screen without reading it — so "I would rather type it in myself" sits
 * directly under the dropzone rather than at the foot of the page.
 *
 * Failure is not a dead end either. The old photo screen unmounted its file
 * input the moment a read succeeded, so there was no way back to try a clearer
 * photograph; here both the retry and the manual route stay on screen whatever
 * happens.
 */
export default function BillIntake({
  t,
  errors,
  privacy,
  onRead,
  onManual,
}: {
  t: Bill['intake'];
  /** The error strings, which live with the upload slice already. */
  errors: Bill['upload'];
  privacy: readonly string[];
  onRead: (result: DocumentResult) => void;
  onManual: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function take(file: File | undefined) {
    if (!file || busy) return;
    setError(null);
    setBusy(true);
    try {
      onRead(await readBillDocument(file, errors));
    } catch (e) {
      setError(
        e instanceof DocumentError || e instanceof Error ? e.message : errors.errGeneric,
      );
    } finally {
      setBusy(false);
      // Cleared so picking the SAME file again still fires a change event, which
      // is exactly what someone does after a failure.
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  if (busy) {
    return (
      <section className="wb-intake wb-intake--busy" aria-live="polite">
        <BijliBaba mood="reading" size={96} />
        <p className="wb-intake__reading">{t.reading}</p>
        <p className="wb-intake__sub">{t.readingSub}</p>
        <span className="wb-intake__bar" aria-hidden="true" />
      </section>
    );
  }

  return (
    <section className="wb-intake">
      <p className="wb-eyebrow">{t.eyebrow}</p>
      <h2 className="wb-intake__title">{t.title}</h2>
      <p className="wb-intake__lede">{t.lede}</p>

      {/* A label, not a div with a click handler: the whole box is then a real
          control for the keyboard and for a screen reader, and the file input
          inside it needs no separate focus management. */}
      <label
        className={dragging ? 'wb-drop is-over' : 'wb-drop'}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void take(e.dataTransfer.files?.[0]);
        }}
      >
        <FileUp size={30} strokeWidth={1.6} aria-hidden="true" className="wb-drop__icon" />
        <span className="wb-drop__cta">{t.cta}</span>
        <span className="wb-drop__drop">{t.drop}</span>
        <span className="wb-drop__accepts">{t.accepts}</span>
        <input
          ref={inputRef}
          type="file"
          className="wb-drop__input"
          accept="application/pdf,.pdf,image/*"
          onChange={(e) => void take(e.target.files?.[0])}
        />
      </label>

      {error && (
        <div className="wb-intake__error" role="alert">
          <p className="wb-intake__errorhead">{t.failedHead}</p>
          <p className="wb-intake__errorbody">{error}</p>
          <button type="button" className="wb-intake__retry" onClick={() => inputRef.current?.click()}>
            <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
            {t.retry}
          </button>
        </div>
      )}

      <button type="button" className="wb-intake__manual" onClick={onManual}>
        <Keyboard size={15} strokeWidth={1.9} aria-hidden="true" />
        {t.manual}
      </button>

      {/* BEFORE the upload control, not behind a link. Someone deciding whether
          to hand over a photograph of their bill needs the facts at the moment
          of the decision, not after it. */}
      <details className="wb-intake__privacy">
        <summary>{t.privacyHead}</summary>
        <ul>
          {privacy.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}
