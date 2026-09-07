"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "@/components/i18n/link";
import { ArrowUpRight } from "lucide-react";

import BijliBaba from "@/components/bijli-baba";
import type { Mood } from "@/components/bijli-baba";
import type { Home } from "@/lib/i18n/dictionaries/en/home";

/**
 * Bijli Baba, on the landing page.
 *
 * The rest of this site is addressed to somebody who wants to know what the
 * national grid does. Most people who arrive here want to know what their own
 * bill did, and until this section existed the only sign that we answer that
 * question at all was a button in the navigation bar.
 *
 * It is interactive because the thing worth showing is not a screenshot of a
 * chat window - it is that there is a character on the other end who answers in
 * a particular way. Pressing a question makes him read it and then answer it,
 * with the face that goes with the answer. Four questions, four faces, and the
 * reading face in between, which is where the loading state gets to be part of
 * the demonstration instead of a spinner.
 *
 * THE HONEST BIT
 *
 * These replies are canned. They have to be - the real ones come out of the
 * tariff engine and need a household's figures - and canned rupee amounts on a
 * landing page are exactly the kind of thing that gets read as a promise. So
 * the panel says "sample answers" on it, in the same eyeline as the figures,
 * and the numbers used are the character sheet's own illustrations rather than
 * anything our engine produced.
 */

const EXCHANGES = [
  { k: "1", mood: "rest" },
  { k: "2", mood: "concerned" },
  { k: "3", mood: "pleased" },
  { k: "4", mood: "rest" },
] as const;


/** How long he spends reading before answering. */
const READ_MS = 620;
/** How long an answer sits before the next question is picked for you. */
const DWELL_MS = 7000;

export function BijliBabaIntro({ t }: { t: Home["baba"] }) {
  const [index, setIndex] = useState(0);
  const [reading, setReading] = useState(false);
  /* Rotation stops for good once somebody presses a question. They have taken
     over; moving the panel under them after that is the widget arguing with
     the person using it. */
  const [taken, setTaken] = useState(false);
  const readTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback((next: number) => {
    setReading(true);
    if (readTimer.current) clearTimeout(readTimer.current);
    readTimer.current = setTimeout(() => {
      setIndex(next);
      setReading(false);
    }, READ_MS);
  }, []);

  useEffect(() => {
    if (taken) return;
    // Motion in the corner of the eye is a cost, and prefers-reduced-motion is
    // a stated preference about exactly this. He sits on the first answer.
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => show((index + 1) % EXCHANGES.length), DWELL_MS);
    return () => clearInterval(t);
  }, [index, taken, show]);

  useEffect(() => () => {
    if (readTimer.current) clearTimeout(readTimer.current);
  }, []);

  const current = EXCHANGES[index]!;
  const mood: Mood = reading ? "reading" : current.mood;

  return (
    /* No top padding of its own. The section above already ends with its own
       foot, and stacking a pt-24 on top of a pb-32 put roughly 224px of nothing
       between the four numbers and this card while only 64px followed it. The
       gap above and the gap below now match. */
    <section className="container-wide pb-4 pt-0">
      <div className="overflow-hidden rounded-2xl border border-line bg-panel">
        <div className="grid gap-10 p-8 sm:p-12 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-center lg:gap-14">
          {/* --- who he is --- */}
          <div>
            {/* This said "Also here", which is precisely the framing that made
                half the product read as an afterthought bolted to the side of
                the other half. The two doors above introduce him as an equal;
                this section is where you hear him talk. */}
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-amber">
              {t.eyebrow}
            </p>
            <div className="mt-5 flex items-center gap-4">
              <BijliBaba mood={mood} size={84} />
              <div>
                <h2 className="font-baba text-4xl leading-[0.92] text-fg">
                  {t.name}
                </h2>
                <p className="mt-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-amber-dark">
                  {t.role}
                </p>
              </div>
            </div>
            <p className="mt-6 font-baba-say text-xl italic leading-snug text-fg">
              {t.quote}
            </p>
            {/* Trimmed. The door above already said what he does and who he is
                for; repeating it here spent the reader's attention twice on the
                same sentence. What is left is the thing the door cannot show:
                the way he talks. */}
            <p className="mt-4 max-w-[44ch] text-base leading-relaxed text-muted">
              {t.body}
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/bill" className="btn-launch group">
                {t.checkBill}
                <span className="btn-launch-chip">
                  <ArrowUpRight className="rtl:-scale-x-100 h-5 w-5" />
                </span>
              </Link>
              <Link href="/bill/chat" className="btn-launch-quiet">
                {t.justAsk}
              </Link>
            </div>
          </div>

          {/* --- what he sounds like --- */}
          <div>
            <div className="flex items-baseline justify-between gap-4">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-faint">
                {t.askHim}
              </p>
              {/* In the same eyeline as the figures below it, deliberately. */}
              <p className="text-[11px] uppercase tracking-[0.12em] text-faint">
                {t.sampleAnswers}
              </p>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {EXCHANGES.map((e, i) => (
                <button
                  key={t[`q${e.k}` as "q1"]}
                  type="button"
                  onClick={() => {
                    setTaken(true);
                    show(i);
                  }}
                  aria-pressed={i === index && !reading}
                  className={
                    i === index
                      ? "rounded-full border border-amber bg-amber/15 px-3.5 py-1.5 text-sm font-semibold text-amber-dark transition-colors"
                      : "rounded-full border border-line bg-base px-3.5 py-1.5 text-sm font-semibold text-muted transition-colors hover:border-amber/60 hover:text-amber-dark"
                  }
                >
                  {t[`q${e.k}` as "q1"]}
                </button>
              ))}
            </div>

            {/* Min-height so a short answer does not make the whole card jump
                when a long one replaces it. */}
            <div className="mt-5 flex min-h-[11rem] items-start gap-3 sm:min-h-[9.5rem]">
              <BijliBaba mood={mood} size={52} />
              <p
                className="rounded-[16px_16px_16px_4px] border border-line bg-base px-4 py-3 font-baba-say text-[1.0625rem] leading-relaxed text-fg"
                aria-live="polite"
              >
                {reading ? (
                  <span className="italic text-muted">{t.reading}</span>
                ) : (
                  t[`a${current.k}` as "a1"]
                )}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
