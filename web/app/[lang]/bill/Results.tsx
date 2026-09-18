'use client';

import { createContext, useContext, useEffect, useRef } from 'react';

import { contextSummaryMessage, requestHandoff, writeContext } from '@/lib/chat/context';
import type { HandoffDetail } from '@/lib/chat/context';

import { contextFromRequest } from './toContext';
import { cityLabel } from './cities';
import { useLocale } from '@/lib/i18n/locale-context';
import tariffJson from '@/data/2026-CY.json';
import type { AdviceRequest, AdviceResult } from './actions';
import type { Provenance } from '@/lib/bill/types';
import type { GrandfatheringLoss, SizeAssessment, StorageOption } from '@/lib/solar/types';
import type { Bill } from '@/lib/i18n/dictionaries/en/bill';

type T = Bill['results'];

/**
 * The page's own words, reachable from anywhere inside it.
 *
 * A context rather than a prop on every component. `<Prov>` alone appears at
 * fourteen call sites and needs nothing from the page except the four tooltip
 * strings; threading a dictionary through fourteen call sites to deliver four
 * strings would make every one of them harder to read to no purpose.
 *
 * The default is English, so a component rendered outside the provider renders
 * rather than throwing - a results page that crashes because a translation was
 * missing would be worse than one that reads oddly in one corner.
 */
const Copy = createContext<T | null>(null);

function fill(template: string, values: Record<string, string | number>): string {
  let out = template;
  for (const key in values) out = out.split(`{${key}}`).join(String(values[key]));
  return out;
}

/**
 * The same fill, but the slots can be elements.
 *
 * Several sentences on this page put a figure in bold or in the cliff colour
 * inside an otherwise plain clause. Written as JSX those sentences become three
 * or four fragments in a fixed order, which is exactly the shape a translator
 * cannot reorder - and Urdu does reorder them. So the sentence stays one string
 * with named slots, and this splits it at render time.
 *
 * A slot with no value is left as its literal `{name}`, which is visible and
 * therefore fixable, rather than silently dropped.
 */
/**
 * Everything a section wants to say past its first line.
 *
 * The page was four minutes of reading. Almost none of it was wrong and almost
 * all of it was unwanted on a first visit: a reader who has just been told
 * their air conditioner is 60% of the bill does not, in that second, want the
 * paragraph on how the slab model was chosen. It is still there, one press
 * away, for the reader who does.
 *
 * `<details>` rather than state, so it needs no JavaScript, keeps working when
 * the page is printed or searched, and is reachable by keyboard for free.
 */
function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <details className="wb-more">
      <summary>{label}</summary>
      <div className="wb-more__body">{children}</div>
    </details>
  );
}

function Slotted({
  template,
  values,
}: {
  template: string;
  values: Record<string, React.ReactNode>;
}) {
  const parts = template.split(/(\{[a-zA-Z]+\})/g);
  return (
    <>
      {parts.map((part, i) => {
        const m = /^\{([a-zA-Z]+)\}$/.exec(part);
        if (m && m[1]! in values) return <span key={i}>{values[m[1]!]}</span>;
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

const rs = (n: number) =>
  `Rs ${Math.round(n).toLocaleString('en-US')}`;

/**
 * `stated` is a DISPLAY provenance, not an engine one.
 *
 * The engine's `Provenance` is the four things a calculation can be, and it
 * stays that way - nothing in the engine takes dictation. But a figure the
 * household typed is neither measured nor computed, and calling it measured
 * was the bug: the unit count was chipped "measured" whether it had been read
 * off an uploaded bill or typed into the manual form from memory.
 */
type ShownProvenance = Provenance | 'stated';

const Prov = ({ p, title }: { p: ShownProvenance; title?: string }) => {
  const t = useContext(Copy);
  const meaning =
    title ??
    (t
      ? {
          measured: t.provMeasured,
          derived: t.provDerived,
          estimated: t.provEstimated,
          synthetic: t.provSynthetic,
          stated: t.provStated,
        }[p]
      : undefined);
  /* The chip's own text stays the English word at every width and in both
     languages. It is a one-word machine label with a full sentence on hover,
     it has to fit in a gap beside a figure, and translating it would leave the
     Urdu page with five different chip widths where the English has four. */
  return (
    <span className={`wb-prov wb-prov--${p}`} title={meaning}>
      {p}
    </span>
  );
};

/* ---------------------------------------------------------------------------
   The slab ladder.

   Drawn stepped rather than continuous because the tariff IS stepped. Under the
   repricing interpretation, settled from a real bill, every unit in the month
   is charged at the rate of the band the monthly total lands in. So moving from
   199 to 201 units does not add two units of cost, it reprices the entire
   month. A bar chart or gauge would draw that as a smooth ramp and the reader
   would take away exactly the wrong idea.
   ------------------------------------------------------------------------- */

interface Band {
  min: number;
  max: number | null;
  rate: number;
}

function bandsFor(status: 'lifeline' | 'protected' | 'unprotected'): Band[] {
  const slabs = (tariffJson as any).domestic[status].slabs;
  return slabs.map((s: any) => ({ min: s.minUnits, max: s.maxUnits, rate: s.ratePerUnit }));
}

function SlabLadder({
  units,
  statusApplied,
  nextBoundary,
  unitsToBoundary,
  costOfCrossing,
  isCliff,
  t,
}: {
  units: number;
  statusApplied: 'lifeline' | 'protected' | 'unprotected';
  nextBoundary: number | null;
  unitsToBoundary: number | null;
  costOfCrossing: number | null;
  isCliff: boolean;
  t: T;
}) {
  const bands = bandsFor(statusApplied);
  const hereIndex = bands.findIndex((b) => b.max === null || units <= b.max);

  return (
    <div className="wb-ladder">
      {bands.map((b, i) => {
        const here = i === hereIndex;
        const cliffAfterThis = isCliff && nextBoundary !== null && b.max === nextBoundary;
        const cls = here ? 'wb-rung wb-rung--here' : i < hereIndex ? 'wb-rung wb-rung--below' : 'wb-rung';
        return (
          <div key={i}>
            <div className={cls}>
              <span className="wb-rung__range">
                {b.max === null
                  ? fill(t.rungAbove, { min: b.min })
                  : fill(t.rungRange, { min: b.min, max: b.max })}
                {here ? ` \u00b7 ${t.rungHere}` : ''}
              </span>
              <span className="wb-rung__rate">Rs {b.rate.toFixed(2)}</span>
            </div>

            {cliffAfterThis && (
              <div className="wb-cliff">
                <p className="wb-cliff__head">
                  <span>{fill(t.cliffHead, { units: nextBoundary ?? '' })}</span>
                  {t.cliffHeadUr && <span className="ur">{t.cliffHeadUr}</span>}
                </p>
                {/* Three pieces, because two of them are styled. Splitting on
                    the slots keeps the sentence one dictionary key, so Urdu can
                    put the room and the cost wherever the clause needs them. */}
                <p className="wb-cliff__body">
                  <Slotted
                    template={t.cliffBody}
                    values={{
                      room: (
                        <strong key="room">
                          {fill(t.cliffRoomUnits, { n: unitsToBoundary ?? 0 })}
                        </strong>
                      ),
                      boundary: String(nextBoundary),
                      cost: (
                        <span className="wb-cliff__cost" key="cost">
                          {costOfCrossing !== null ? rs(costOfCrossing) : '-'}
                        </span>
                      ),
                    }}
                  />
                </p>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   What a pre-February-2026 agreement is worth, in rupees.

   Quantified rather than warned about. "You would lose your grandfathered
   rate" does not tell anyone whether to care; a number does.
   ------------------------------------------------------------------------- */

function Grandfathering({ g, t }: { g: GrandfatheringLoss; t: T }) {
  return (
    <div className="wb-forfeit">
      <p className="wb-forfeit__head">
        <span>{t.forfeitHead}</span>
        {t.forfeitHeadUr && <span className="ur">{t.forfeitHeadUr}</span>}
      </p>
      <p className="wb-figure wb-figure--cliff" style={{ margin: '0.25rem 0 0' }}>
        {rs(g.annualLossPkr)}
        <span className="wb-forfeit__unit">{t.perYear}</span>
      </p>
      <dl className="wb-spec">
        <dt>{t.rateNow}</dt>
        <dd>{fill(t.rateNowValue, { rate: g.oldRatePkrPerUnit })}</dd>
        <dt>{t.rateAfter}</dt>
        <dd>{fill(t.rateAfterValue, { rate: g.newRatePkrPerUnit })}</dd>
        <dt>{t.youSellBack}</dt>
        <dd>{fill(t.youSellBackValue, { units: Math.round(g.monthlyExportKwh) })}</dd>
        {g.annualGainFromExpansionPkr !== null && (
          <>
            <dt>{t.morePanelsEarn}</dt>
            <dd>{fill(t.perYearValue, { amount: rs(g.annualGainFromExpansionPkr) })}</dd>
          </>
        )}
      </dl>
    </div>
  );
}

/* One path, as a card, so the two can be read against each other. */
function PathCard({
  title,
  titleUr,
  note,
  size,
  chosen,
  t,
}: {
  title: string;
  titleUr: string;
  note: string;
  size: SizeAssessment | null;
  chosen: boolean;
  t: T;
}) {
  return (
    <div className={`wb-path${chosen ? ' wb-path--chosen' : ''}`}>
      <p className="wb-path__head">
        <span>{title}</span>
        {titleUr && <span className="ur">{titleUr}</span>}
      </p>
      {size ? (
        <>
          <p className="wb-path__size">{size.kwp} kW</p>
          <p className="wb-path__meta">
            {rs(size.upfrontCostPkr[0])} to {rs(size.upfrontCostPkr[1])}
            {size.paybackYears[1] !== null && (
              <>
                {' · '}
                {fill(t.pathPayback, {
                  from: size.paybackYears[0] ?? '',
                  to: size.paybackYears[1],
                })}
              </>
            )}
          </p>
        </>
      ) : (
        <p className="wb-path__meta">{t.pathNone}</p>
      )}
      <p className="wb-path__note">{note}</p>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Batteries.

   The misconception first, because most buyers arrive believing a battery cuts
   the bill by shifting usage to cheaper hours, and without a time-of-use meter
   that saves exactly nothing. Correcting that is more useful than any figure
   below it.
   ------------------------------------------------------------------------- */

function Battery({
  option,
  batteryFree,
  reliabilityOnly,
  t,
}: {
  option: StorageOption;
  batteryFree: StorageOption | null;
  reliabilityOnly: boolean;
  t: T;
}) {
  const ur = useLocale() === 'ur';
  const b = option.battery!;
  return (
    <section className="wb-section">
      <h2>{t.batteryHead}</h2>

      {(ur ? b.misconceptionsUr : b.misconceptions).slice(0, 1).map((m, i) => (
        <p className="wb-correction" key={i}>
          {m}
        </p>
      ))}

      {reliabilityOnly ? (
        <p className="wb-verdict__body">
          <strong>{t.batteryNoPayback}</strong>{' '}
          {fill(t.batteryNoPaybackBody, {
            kwh: b.capacityKwh,
            value: rs(b.annualValuePkr),
            low: rs(b.upfrontCostPkr[0]),
            high: rs(b.upfrontCostPkr[1]),
          })}
        </p>
      ) : (
        <p className="wb-verdict__body">
          {fill(t.batteryWorth, { kwh: b.capacityKwh })}
          {batteryFree && option.kwp > batteryFree.kwp && (
            <>
              {' '}
              {fill(t.batteryBiggerArray, { without: batteryFree.kwp, with: option.kwp })}
            </>
          )}
        </p>
      )}

      <dl className="wb-spec">
        <dt>{t.costs}</dt>
        <dd>
          {fill(t.rangeTo, { from: rs(b.upfrontCostPkr[0]), to: rs(b.upfrontCostPkr[1]) })}
        </dd>
        <dt>{t.saves}</dt>
        <dd>{fill(t.perYearValue, { amount: rs(b.annualValuePkr) })}</dd>
        <dt>{t.worthPerUnit}</dt>
        <dd>Rs {b.valuePerKwhCycledPkr.toFixed(1)}</dd>
        <dt>{t.expectedLife}</dt>
        <dd>
          {fill(t.yearsRange, {
            from: Math.round(b.lifeYears[0]),
            to: Math.round(b.lifeYears[1]),
          })}
          {b.lifeLimitedBy === 'cycles' && t.limitedByCycles}
        </dd>
        {b.paybackYears[1] !== null && (
          <>
            <dt>{t.paysBackIn}</dt>
            <dd>{fill(t.yearsRange, { from: b.paybackYears[0] ?? '', to: b.paybackYears[1] })}</dd>
          </>
        )}
      </dl>

      <ul className="wb-assumptions">
      </ul>
      <Detail label={t.moreDetail}>
        <ul className="wb-assumptions">
          {(ur ? b.reasonsToBuyUr : b.reasonsToBuy).map((r, i) => (
            <li key={`r${i}`}>{r}</li>
          ))}
          {(ur ? b.caveatsUr : b.caveats).map((cv, i) => (
            <li key={`c${i}`}>{cv}</li>
          ))}
          {(ur ? b.misconceptionsUr : b.misconceptions).slice(1).map((m, i) => (
            <li key={`m${i}`}>{m}</li>
          ))}
        </ul>
      </Detail>
    </section>
  );
}

/* ------------------------------------------------------------------------- */

/**
 * The peak / off-peak split, which REPLACES the slab ladder for a time-of-use
 * household.
 *
 * Same visual language, same provenance chips, one deliberate difference: the
 * `--cliff` colour does not appear. There is no cliff. A time-of-use connection
 * has two flat rates and no boundary at all, so the discontinuity the ladder
 * exists to draw simply is not there, and borrowing its colour would say
 * something untrue in the one visual channel this page reserves for exactly one
 * meaning.
 *
 * The headline is the gap between the rates, because that is the lever.
 */
function TouSplit({
  tou,
  t,
}: {
  tou: NonNullable<Extract<AdviceResult, { ok: true }>['tou']>;
  t: T;
}) {
  const ur = useLocale() === 'ur';
  const pct = (v: number) => Math.round(v * 100);
  return (
    <div className="wb-tou">
      <div className="wb-tou__bar" role="img" aria-label={fill(t.touAria, { pct: pct(tou.offPeakShare) })}>
        <span className="wb-tou__seg wb-tou__seg--off" style={{ width: `${pct(tou.offPeakShare)}%` }} />
        <span className="wb-tou__seg wb-tou__seg--peak" style={{ width: `${pct(tou.peakShare)}%` }} />
      </div>

      <dl className="wb-tou__rows">
        <div className="wb-tou__row">
          <dt>
            {t.offPeak} {t.offPeakUr && <span className="ur">{t.offPeakUr}</span>}
          </dt>
          <dd>
            {fill(t.touUnits, { n: tou.offPeakUnits })}
            <span className="wb-tou__amount">Rs {Math.round(tou.offPeakChargePkr).toLocaleString('en-PK')}</span>
          </dd>
        </div>
        <div className="wb-tou__row wb-tou__row--peak">
          <dt>
            {t.peak} {t.peakUr && <span className="ur">{t.peakUr}</span>}
          </dt>
          <dd>
            {fill(t.touUnits, { n: tou.peakUnits })}
            <span className="wb-tou__amount">Rs {Math.round(tou.peakChargePkr).toLocaleString('en-PK')}</span>
          </dd>
        </div>
      </dl>

      <p className="wb-tou__lever">
        <Slotted
          template={t.touLever}
          values={{
            amount: <strong key="a">Rs {tou.shiftValuePkrPerUnit.toFixed(2)}</strong>,
          }}
        />
      </p>

      <Detail label={t.moreDetail}>
        <p className="wb-hint">{fill(t.touBlended, { rate: tou.blendedRatePkrPerUnit.toFixed(2) })}</p>
        {(ur ? tou.caveatsUr : tou.caveats).map((c, i) => (
          <p className="wb-hint" key={i}>
            {c}
          </p>
        ))}
      </Detail>
    </div>
  );
}

/**
 * Hand a question to the chat.
 *
 * One call, at every width. It used to fire the event AND navigate to
 * /bill/chat on a narrow screen, because below 60rem no panel was mounted to
 * hear it. The chat is now a launcher that exists on every screen size, so
 * there is nowhere to navigate to: `requestHandoff` buffers the request, the
 * launcher opens, and the panel drains the buffer as it mounts. Nobody leaves
 * the page and nobody loses their results.
 */
function handoff(detail: HandoffDetail): void {
  requestHandoff(detail);
}

/**
 * "Ask about this" beside a section.
 *
 * Prefills rather than sends. The reader sees the exact question sitting in the
 * composer and presses Ask themselves - one click is not consent to spend money
 * on their behalf, and a question they can edit first is a better question.
 */
function AskAbout({ question, label }: { question: string; label?: string }) {
  const t = useContext(Copy);
  return (
    <button
      type="button"
      className="wb-askabout"
      onClick={() => handoff({ prefill: question })}
    >
      {label ?? t?.askAbout ?? 'Ask about this'}
    </button>
  );
}

/**
 * What we filled in ourselves, said once at the top of the answer.
 *
 * Every other number on this page carries a chip saying what it is built from.
 * These are the ones built from an assumption the household made by skipping a
 * question, and without this they would be the only unlabelled figures on the
 * screen. It replaces a single sanctioned-load banner: every field on the form
 * is skippable now, so there can be several.
 */
function Assumed({
  assumed,
  request,
  t,
  lang,
}: {
  assumed: readonly string[];
  request: AdviceRequest;
  t: T;
  lang: string;
}) {
  const said: Record<string, string> = {
    sanctionedLoadKw: fill(t.assumedLoad, { kw: request.sanctionedLoadKw }),
    city: fill(t.assumedCity, { city: cityLabel(request.city, lang) }),
    status: t.assumedStatus,
    occupancy: t.assumedOccupancy,
    billMonth: t.assumedMonth,
    connectionPhase: t.assumedPhase,
  };
  const lines = assumed.map((k) => said[k]).filter(Boolean);
  if (lines.length === 0) return null;
  /* Joined with a semicolon in both languages. Urdu has its own list comma
     (،) but these clauses each contain their own commas already, and a list
     separator that also appears inside the items is not a separator. */
  return <p className="wb-assumed">{fill(t.assumedLede, { list: lines.join('; ') })}</p>;
}

/**
 * What he says first, and what he offers to be asked.
 *
 * Every figure here already exists on this page — this only arranges them into
 * sentences. That matters: an opener generated by the model would cost a call
 * before the household had asked anything, and could put a number in front of
 * them that no calculation produced.
 *
 * The questions are the point. Three generic openers ("what is a unit") are
 * worth less than three built from their own bill, because the answer to a
 * generic one is on the page already.
 */
function openingFor(
  result: Extract<AdviceResult, { ok: true }>,
  t: T,
  lang: string,
): {
  text: string;
  questions: string[];
} {
  const { request, breakdown, headroom, actions, effective, tou } = result;
  const rs = (n: number) => `Rs ${Math.round(n).toLocaleString('en-PK')}`;
  const biggest = breakdown?.items.find((i) => i.monthlyKwh > 0) ?? null;
  const top = actions[0] ?? null;

  /* The appliance name comes from the engine, which carries an Urdu twin for
     every family it knows. Lower-casing is an English habit that does nothing
     in Urdu script, so it only applies to the English label. */
  const applianceName = (item: { label: string; labelUr?: string }): string => {
    if (lang === 'ur' && item.labelUr) return item.labelUr.split('،')[0]!.trim();
    return item.label.split(',')[0]!.toLowerCase();
  };

  const lines: string[] = [
    fill(t.openUnits, { units: request.monthlyUnits, city: cityLabel(request.city, lang) }),
  ];

  if (biggest) {
    lines.push(
      fill(t.openBiggest, {
        appliance: applianceName(biggest),
        kwh: Math.round(biggest.monthlyKwh),
      }),
    );
  }
  if (effective) {
    lines.push(fill(t.openRate, { rate: rs(effective.effectiveRatePkrPerUnit) }));
  }
  if (top) {
    lines.push(fill(t.openBest, { amount: rs(top.monthlySavingPkr) }));
  }
  lines.push(t.openAsk);

  const questions: string[] = [];
  if (biggest) {
    questions.push(fill(t.qWhyAppliance, { appliance: applianceName(biggest) }));
  }
  if (tou) {
    questions.push(t.qPeakHours);
  } else if (headroom?.unitsToBoundary && headroom.unitsToBoundary > 0) {
    questions.push(fill(t.qPastBoundary, { units: headroom.nextBoundaryUnits ?? '' }));
  }
  if (request.billAmountPkr && request.billAmountPkr > 0) {
    const target = Math.round((request.billAmountPkr * 0.7) / 500) * 500;
    if (target > 0) questions.push(fill(t.qGetDownTo, { amount: rs(target) }));
  }
  if (questions.length < 3) questions.push(t.qSolarWorth);

  return { text: lines.join(' '), questions: questions.slice(0, 3) };
}

export default function Results({
  result,
  t,
}: {
  result: Extract<AdviceResult, { ok: true }>;
  t: T;
}) {
  const lang = useLocale();

  /* Written as soon as there are results, not only when the handoff button is
     pressed. At the wide breakpoint that button is hidden - the chat is already
     in the column beside this one - so hanging the handoff off a click would
     leave the on-screen conversation asking for figures the user can see on the
     left. `writeContext` announces itself, so that panel picks it up. */
  useEffect(() => {
    writeContext(contextFromRequest(result.request));
  }, [result]);

  /* AND HE OPENS HIMSELF, once, with their figures already in hand.
     This used to take two presses nobody made: one to open him, one to send the
     summary across. A chat that opens empty right after somebody has filled in
     a form asks them to think of a question when they came to be told
     something. The opener is composed HERE, from figures this component has
     already computed, so it costs no model call and cannot invent a number.
     Guarded by a ref rather than the effect deps: "Change my answers" and back
     must not make him say hello twice. */
  const greeted = useRef<unknown>(null);
  useEffect(() => {
    if (greeted.current === result) return;
    greeted.current = result;
    requestHandoff({ opening: openingFor(result, t, lang) });
  }, [result, t, lang]);
  const { request, effective, headroom, tou, breakdown, actions, solar, storage, assumed } =
    result;
  const c = solar.comparison;

  // Show the numbers for whichever path the verdict actually points at. Showing
  // both sets in full would ask the reader to pick, which is the job the
  // verdict just did for them.
  const chosen = c.recommendedPath === 'independent' ? solar.independent : solar.gridTied;
  const rec = c.recommendedPath ? chosen.recommended : null;
  /* The engine writes each of these twice, in English and in Urdu, at the
     point the figures decide what they say. Choosing between them is the only
     thing this component has to do about it. */
  const ur = lang === 'ur';
  const assumptions = ur ? chosen.assumptionsUr : chosen.assumptions;
  const flags = chosen.eligibility.filter((f) => f.severity !== 'check_with_disco');
  const verdictIsNo = c.recommendedPath === null;

  // Only worth a side-by-side when the two paths differ in what they allow.
  const both =
    solar.gridTied.recommended !== null &&
    solar.independent.recommended !== null &&
    solar.gridTied.recommended.kwp !== solar.independent.recommended.kwp;

  const batteryOption = storage?.best?.battery ? storage.best : (storage?.reliabilityOnly ?? null);

  return (
    <Copy.Provider value={t}>
    <div>
      {/* Said once, at the top, when a figure underneath rests on a guess.
          Every other number on this page carries a chip saying what it is built
          from; the fixed charge is the one that can be built from an assumption
          the household made by skipping a question, and it would otherwise be
          the only unlabelled assumption on the screen. */}
      {assumed.length > 0 && (
        <Assumed assumed={assumed} request={request} t={t} lang={lang} />
      )}

      {/* --- where you stand --------------------------------------------- */}
      <section className="wb-section">
        <div className="wb-sechead">
          <h2>{t.standHead}</h2>
          <AskAbout question={t.askSlabs} />
        </div>

        {/* Above 34rem the ladder sits beside the figure rather than under it.
            They are one thought - here is your number, here is the staircase it
            sits on - and stacking them puts a scroll between the two halves. */}
        <div className="wb-standing">
        <div className="wb-card" style={{ marginBottom: '0.75rem' }}>
          <p className="wb-label">
            <span>{t.unitsLabel}</span>
            {t.unitsLabelUr && <span className="ur">{t.unitsLabelUr}</span>}
          </p>
          <p className="wb-figure wb-figure--hero" style={{ margin: '0.25rem 0 0' }}>
            {request.monthlyUnits}
            {/* Measured ONLY when the reader took it off their document and
                nobody edited it afterwards. Typed in, it is their own figure -
                true, and theirs, but not a measurement. */}
          </p>
          {effective && (
            <p className="wb-hint" style={{ marginTop: '0.5rem' }}>
              <Slotted
                template={t.effectiveLede}
                values={{
                  rate: (
                    <strong key="r">
                      {fill(t.effectiveRate, {
                        rate: effective.effectiveRatePkrPerUnit.toFixed(2),
                      })}
                    </strong>
                  ),
                }}
              />
              {/* Bill divided by units. Both inputs are theirs, which is what
                  makes this the most grounded figure here - but dividing one
                  by the other is a calculation, so it is not "measured", and
                  it is not from the tariff either. It gets its own words. */}
            </p>
          )}
        </div>

        {tou ? (
          <TouSplit tou={tou} t={t} />
        ) : (
          headroom && (
            <SlabLadder
              units={request.monthlyUnits}
              statusApplied={headroom.statusApplied}
              nextBoundary={headroom.nextBoundaryUnits}
              unitsToBoundary={headroom.unitsToBoundary}
              costOfCrossing={headroom.costOfCrossingPkr}
              isCliff={headroom.isProtectedCliff || headroom.nextBoundaryUnits !== null}
              t={t}
            />
          )
        )}
        </div>

        {headroom && headroom.dailyBudgetToStayUnder !== null && (
          <p className="wb-hint" style={{ marginTop: '0.625rem' }}>
            <Slotted
              template={t.dailyBudget}
              values={{
                days: headroom.daysRemaining,
                perDay: (
                  <strong key="d">
                    {fill(t.dailyBudgetUnits, { n: headroom.dailyBudgetToStayUnder.toFixed(1) })}
                  </strong>
                ),
              }}
            />
            {headroom.projectedCycleUnits !== null && (
              <>
                {' '}
                <Slotted
                  template={t.projected}
                  values={{
                    units: (
                      <strong key="p">
                        {fill(t.projectedUnits, {
                          n: Math.round(headroom.projectedCycleUnits),
                        })}
                      </strong>
                    ),
                  }}
                />
              </>
            )}
          </p>
        )}
      </section>

      {/* --- where the units go ------------------------------------------ */}
      {breakdown && breakdown.items.length > 0 && (
        <section className="wb-section">
          <div className="wb-sechead">
            <h2>{t.breakdownHead}</h2>
            <AskAbout question={t.askAppliances} />
          </div>
          <ul className="wb-bars">
            {breakdown.items.map((i) => (
              <li
                key={i.id}
                className="wb-bar"
              >
                <div className="wb-bar__row">
                  <span>
                    {/* The engine carries an Urdu twin for every appliance
                        family it knows; see ApplianceSpec.labelUr. */}
                    {lang === 'ur' && i.labelUr ? i.labelUr : i.label}
                    {i.count > 1 && ` \u00d7 ${i.count}`}

                  </span>
                  <span className="wb-bar__kwh">
                    {fill(t.barUnits, { n: Math.round(i.monthlyKwh) })}
                  </span>
                </div>
                <div className="wb-bar__track">
                  <div
                    className="wb-bar__fill"
                    style={{ width: `${Math.round(i.shareOfEstimate * 100)}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
          <p className="wb-hint" style={{ marginTop: '0.625rem' }}>
            {/* One line. For a house with panels the interesting half is why
                the list is bigger than the bill, and that is the whole of it;
                the three paragraphs explaining net billing are in the fold. */}
            {breakdown.solarSelfConsumedKwh > 0
              ? fill(t.breakdownSolar, { solar: Math.round(breakdown.solarSelfConsumedKwh) })
              : fill(t.breakdownTotal, {
                  estimate: Math.round(breakdown.estimatedMonthlyKwh),
                  actual: request.monthlyUnits,
                })}
          </p>
          <Detail label={t.moreDetail}>
            {(ur ? breakdown.caveatsUr : breakdown.caveats).map((c, i) => (
              <p className="wb-hint" key={i}>
                {c}
              </p>
            ))}
          </Detail>
        </section>
      )}

      {/* --- actions ------------------------------------------------------ */}
      {actions.length > 0 && (
        <section className="wb-section">
          <div className="wb-sechead">
            <h2>{t.actionsHead}</h2>
            <AskAbout question={t.askActions} />
          </div>
          <ul className="wb-actions">
            {actions.map((a) => (
              <li
                key={a.id}
                className={`wb-action${a.crossesBoundaryDownward ? ' wb-action--crosses' : ''}`}
              >
                <div className="wb-action__top">
                  <span className="wb-action__label">
                    {lang === 'ur' && a.labelUr ? a.labelUr : a.label}
                  </span>
                  <span className="wb-action__save">
                    {fill(t.perMonth, { amount: rs(a.monthlySavingPkr) })}
                  </span>
                </div>
                <p className="wb-action__meta">
                  <span className="wb-kind">
                    {a.kind === 'free' ? t.kindFree : a.kind === 'cheap' ? t.kindCheap : t.kindInvestment}
                  </span>
                  {fill(t.actionUnits, { n: Math.round(a.unitsSavedPerMonth) })}
                  {a.costPkr &&
                    fill(t.actionCost, { low: rs(a.costPkr[0]), high: rs(a.costPkr[1]) })}
                  {a.paybackMonths &&
                    fill(t.actionPayback, {
                      from: Math.round(a.paybackMonths[0]),
                      to: Math.round(a.paybackMonths[1]),
                    })}
                </p>
                {a.crossesBoundaryDownward && (
                  <p className="wb-action__meta" style={{ color: 'var(--cliff)', fontWeight: 600 }}>
                    {t.actionCrosses}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* --- solar -------------------------------------------------------- */}
      <section className="wb-section">
        <div className="wb-sechead">
          <h2>{t.solarHead}</h2>
          <AskAbout question={t.askSolar} />
        </div>

        {/* The verdict comes before any number. A reader who has never bought
            solar wants to be told whether to do this, not handed a table. */}
        <div className={`wb-verdict${verdictIsNo ? ' wb-verdict--no' : ''}`}>
          {/* The verdict is the engine's own sentence and it carries both
              languages. In Urdu the twin IS the verdict, so it is promoted out
              of the echo line and the echo is dropped. */}
          <p className="wb-verdict__lede">{lang === 'ur' ? c.headlineUr : c.headline}</p>
          {lang !== 'ur' && <p className="wb-verdict__ur ur">{c.headlineUr}</p>}
          {(ur ? c.bodyUr : c.body).slice(0, 1).map((line, i) => (
            <p className="wb-verdict__body" key={i}>
              {line}
            </p>
          ))}
          {(ur ? c.bodyUr : c.body).length > 1 && (
            <Detail label={t.moreDetail}>
              {(ur ? c.bodyUr : c.body).slice(1).map((line, i) => (
                <p className="wb-verdict__body" key={i}>
                  {line}
                </p>
              ))}
            </Detail>
          )}
        </div>

        {c.grandfathering && <Grandfathering g={c.grandfathering} t={t} />}

        {rec && (
          <>
            <p className="wb-figure wb-figure--sun">
              {rec.kwp} kW
            </p>
            <dl className="wb-spec">
              <dt>{t.paysBackIn}</dt>
              <dd>
                {fill(t.yearsRange, {
                  from: rec.paybackYears[0] ?? '',
                  to: rec.paybackYears[1] ?? '',
                })}
              </dd>
              <dt>{t.costs}</dt>
              <dd>
                {fill(t.rangeTo, {
                  from: rs(rec.upfrontCostPkr[0]),
                  to: rs(rec.upfrontCostPkr[1]),
                })}
              </dd>
              <dt>{t.saves}</dt>
              <dd>{fill(t.perYearValue, { amount: rs(rec.annualNetBenefitPkr) })}</dd>
              <dt>{t.yourHouseUses}</dt>
              <dd>
                {fill(t.yourHouseUsesValue, {
                  pct: Math.round(rec.annualSelfConsumptionRatio * 100),
                })}
              </dd>
            </dl>
          </>
        )}

        {/* Both paths, side by side, whenever both produce an answer. The
            comparison is the point: one sells power back and needs permission,
            the other does not and wastes its surplus. */}
        {both && (
          <div className="wb-paths">
            <PathCard
              title={t.pathSellsBack}
              titleUr={t.pathSellsBackUr}
              note={t.pathSellsBackNote}
              size={solar.gridTied.recommended}
              chosen={c.recommendedPath === 'grid_tied'}
              t={t}
            />
            <PathCard
              title={t.pathHouseOnly}
              titleUr={t.pathHouseOnlyUr}
              note={t.pathHouseOnlyNote}
              size={solar.independent.recommended}
              chosen={c.recommendedPath === 'independent'}
              t={t}
            />
          </div>
        )}

        {flags.length > 0 && (
          <ul className="wb-flags">
            {flags.map((f) => (
              <li key={f.code} className={`wb-flag wb-flag--${f.severity}`}>
                <span className="wb-flag__code">
                  {f.severity === 'blocking' ? t.flagStop : t.flagCheck}
                </span>
                {ur ? f.messageUr : f.message}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* --- battery ------------------------------------------------------ */}
      {batteryOption?.battery && (
        <Battery
          option={batteryOption}
          batteryFree={storage!.batteryFree}
          reliabilityOnly={batteryOption === storage!.reliabilityOnly}
          t={t}
        />
      )}

      {/* --- assumptions --------------------------------------------------

          Folded, not deleted. Every figure above rests on this list and it has
          to stay reachable from the results themselves - but it is a list of
          modelling choices, and putting it open on the page between someone and
          their answer taught them nothing except that the page is long. It
          opens in one press, and it is still in the document for anyone who
          prints or searches the page. */}
      <details className="wb-fold wb-fold--inline">
        <summary>{fill(t.assumptionsSummary, { n: assumptions.length })}</summary>
        <div className="wb-fold__body">
          <ul className="wb-assumptions">
            {assumptions.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        </div>
      </details>

      {/* The handoff.

          The figures already reached the chat the moment these results
          rendered - see the effect above - so this button is not what makes the
          transfer happen. What it does is make the transfer VISIBLE: it puts a
          message in the transcript, in the household's own words, saying
          exactly what was handed over. That was the gap. A silent transfer is
          indistinguishable from no transfer at all, and the assistant then
          looks like it forgot a bill the reader can see on the left.

          No longer hidden on wide screens. There the chat is the column beside
          this one, so the click writes into a conversation already on screen
          rather than navigating anywhere. */}
      <div className="wb-handoff">
        <button
          type="button"
          className="wb-submit"
          onClick={() => {
            const ctx = contextFromRequest(result.request);
            handoff({ message: contextSummaryMessage(ctx, lang) });
          }}
        >
          {t.handoffButton}
        </button>
        <p className="wb-hint">{t.handoffHint}</p>
      </div>

      {/* Shortened, not softened. The full paragraph now sits in the fold at
          the foot of the page, where it can be read properly; what has to stay
          attached to the figures themselves is the claim, and the claim is the
          first sentence. Cutting it entirely because it appears elsewhere would
          be the one edit on this page that is not allowed. */}
      <p className="wb-legend">{t.sourceLegend}</p>

      <p className="wb-disclaimer">
        {t.disclaimerHead}
      </p>
    </div>
    </Copy.Provider>
  );
}
