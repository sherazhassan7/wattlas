'use client';

import BijliBaba from '@/components/bijli-baba';
import type { Mood } from '@/components/bijli-baba';
import type { Bill } from '@/lib/i18n/dictionaries/en/bill';

/**
 * Bijli Baba, beside the form rather than behind a button.
 *
 * TWO PROBLEMS THIS SOLVES AT ONCE.
 *
 * The page rendered in a 46rem column on a 1560px site, with ~350px of dead
 * margin either side — a layout that looks like it failed to load rather than
 * one that chose its width. And the only explanation of what this page IS lived
 * in a modal that opened itself once and was then gone forever.
 *
 * So the width goes into a rail, and the rail holds the explanation. Three
 * short lines, in the words a person would use, that change as they move
 * through: what to do now, not what the product is in general. Somebody who
 * reads nothing still sees a face watching their progress; somebody who reads
 * it knows what happens next.
 *
 * HIS EXPRESSION IS NOT DECORATION. It is computed from where they actually
 * are — resting at the start, reading while the document is read, pleased once
 * there is enough to answer with. There are exactly four moods and no more are
 * invented here; see lib/chat/mood.ts.
 *
 * Hidden below 60rem, where there is no room for a second column and the form
 * needs every pixel.
 */
export type RailStage = 'intake' | 'reading' | 'confirm' | 'form' | 'results';

export default function BabaRail({
  stage,
  step,
  steps,
  t,
}: {
  stage: RailStage;
  /** Where they are in the guided path, for the progress dots. */
  step: number;
  steps: number;
  t: Bill['rail'];
}) {
  const mood: Mood =
    stage === 'reading' ? 'reading' : stage === 'results' ? 'pleased' : 'rest';

  const says =
    stage === 'intake' ? t.intake
    : stage === 'reading' ? t.reading
    : stage === 'confirm' ? t.confirm
    : stage === 'results' ? t.results
    : t.form;

  return (
    <aside className="wb-rail" aria-label={t.name}>
      <div className="wb-rail__sticky">
        <BijliBaba mood={mood} size={132} className="wb-rail__face" />
        <p className="wb-rail__name">{t.name}</p>
        <p className="wb-rail__role">{t.role}</p>

        <p className="wb-rail__says">{says}</p>

        {/* Where they are, without numbers. The guided path is the only one with
            steps; the document path is one screen and gets no dots. */}
        {stage === 'form' && (
          <ol className="wb-rail__dots" aria-hidden="true">
            {Array.from({ length: steps }, (_, i) => (
              <li
                key={i}
                className={
                  i < step ? 'wb-rail__dot is-done' : i === step ? 'wb-rail__dot is-here' : 'wb-rail__dot'
                }
              />
            ))}
          </ol>
        )}

        {/* One line, not three. A stranger meeting this page reads the
            reassurance before they have been told what the page is for, and
            three of them in a column is a wall before the door. The rest is a
            hover away and written out in full further down the page. */}
        <p className="wb-rail__promise" title={t.promiseMore}>
          {t.promise}
        </p>
      </div>
    </aside>
  );
}
