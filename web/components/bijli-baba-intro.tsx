"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import BijliBaba from "@/components/bijli-baba";
import type { Mood } from "@/components/bijli-baba";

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

interface Exchange {
  readonly ask: string;
  readonly mood: Mood;
  readonly reply: string;
}

const EXCHANGES: readonly Exchange[] = [
  {
    ask: "What is a unit?",
    mood: "rest",
    reply:
      "One kilowatt-hour. An appliance rated at one kilowatt, running for one hour, uses one unit. The UNITS box on your bill is the number everything else is worked out from.",
  },
  {
    ask: "Am I close to 200 units?",
    mood: "concerned",
    reply:
      "You crossed into the next slab by 14 units. Fourteen. Past that line the whole month reprices, not just the units above it.",
  },
  {
    ask: "How do I get the bill under 15,000?",
    mood: "pleased",
    reply:
      "Set the air conditioner to 26 instead of 22 and you save roughly Rs 3,600 a month. That one change gets you there on its own, beta.",
  },
  {
    ask: "Is solar worth it for me?",
    mood: "rest",
    reply:
      "Depends on whether anyone is home at midday. If the house is empty until seven, most of what the panels make goes to the grid at Rs 11, and the payback stretches out.",
  },
];

/** How long he spends reading before answering. */
const READ_MS = 620;
/** How long an answer sits before the next question is picked for you. */
const DWELL_MS = 7000;

export function BijliBabaIntro() {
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
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-amber">
              Also here
            </p>
            <div className="mt-5 flex items-center gap-4">
              <BijliBaba mood={mood} size={84} />
              <div>
                <h2 className="font-baba text-4xl leading-[0.92] text-fg">
                  Bijli Baba
                </h2>
                <p className="mt-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-amber-dark">
                  Bill assistant
                </p>
              </div>
            </div>
            <p className="mt-6 font-baba-say text-xl italic leading-snug text-fg">
              &ldquo;Send me your bill. I will tell you where the money
              went.&rdquo;
            </p>
            <p className="mt-4 max-w-[44ch] text-base leading-relaxed text-muted">
              The rest of this site is about the national grid. Baba is about
              yours. Type the figures off your bill, or photograph it, and he
              works out where your units are going, what the next one costs
              you, and whether solar would pay.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/bill" className="btn-launch group">
                Check my bill
                <span className="btn-launch-chip">
                  <ArrowUpRight className="h-5 w-5" />
                </span>
              </Link>
              <Link href="/bill/chat" className="btn-launch-quiet">
                Just ask him
              </Link>
            </div>
          </div>

          {/* --- what he sounds like --- */}
          <div>
            <div className="flex items-baseline justify-between gap-4">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-faint">
                Ask him something
              </p>
              {/* In the same eyeline as the figures below it, deliberately. */}
              <p className="text-[11px] uppercase tracking-[0.12em] text-faint">
                Sample answers
              </p>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {EXCHANGES.map((e, i) => (
                <button
                  key={e.ask}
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
                  {e.ask}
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
                  <span className="italic text-muted">Reading that…</span>
                ) : (
                  current.reply
                )}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
