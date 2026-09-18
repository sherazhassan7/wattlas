'use client';

import { useEffect, useRef, useState } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { ArrowLeft, ArrowRight, Check, HelpCircle, Pencil, ReceiptText } from 'lucide-react';
import { getAdvice, type AdviceResult } from './actions';
import ApplianceStep from './ApplianceStep';
import BabaRail, { type RailStage } from './BabaRail';
import BillConfirm from './BillConfirm';
import BillIntake from './BillIntake';
import { OccupancyField, SolarField } from './BillFields';
import type { DocumentResult } from './readDocument';
import { CITIES } from './cities';
import Results from './Results';
import Term from '@/components/term';
import { SHOW_WELCOME } from './Welcome';
import type { Bill } from '@/lib/i18n/dictionaries/en/bill';

const initial: AdviceResult = { ok: false, error: '' };

/**
 * The nine questions, in order.
 *
 * This page used to ask all of them at once: twenty-five inputs down a single
 * scroll, opening on "Units this month" with no explanation of why anyone
 * should know that number. Someone arriving for the first time could not tell
 * what the page wanted, what they needed in front of them, or how far from the
 * end they were, and the honest answer to "how do I use this" was "read all of
 * it first".
 *
 * One question at a time fixes the part that was actually broken, which was
 * never the number of fields - it was that none of them were sequenced. You are
 * asked one thing, you answer it, and the answers you have already given stack
 * up above you where you can see and correct them.
 *
 * `optional` marks a step that can be skipped outright. Everything after the
 * third question is optional, and saying so is the point: a household that
 * knows only their units still gets an answer, and the form should not imply
 * otherwise by making them press Next through six screens of things they do not
 * know.
 */
interface StepDef {
  readonly id: string;
  readonly title: string;
  /** Skippable outright, and labelled as such wherever it appears. */
  readonly optional?: boolean;
}

/*
 * Reordered, and one shorter.
 *
 * Sanctioned load used to be the SECOND question asked, which meant the second
 * thing this page did to a household was demand a number off a bill in a unit
 * most people do not think in. It matters in two places - the fixed charge,
 * which is a minor line, and the cap on how much solar you may install, which
 * is not - so it now follows the solar question, where the reader has just been
 * given a reason to care about it, and it is skippable.
 *
 * "What runs at once" and "what do you own" have merged. They were two screens
 * asking the same question about different appliances, and the distinction
 * between them now lives on each row where it belongs.
 */
const STEPS: readonly StepDef[] = [
  { id: 'units', title: 'Units' },
  { id: 'where', title: 'Month and city' },
  { id: 'occupancy', title: 'Daytime' },
  { id: 'solar', title: 'Solar' },
  { id: 'load', title: 'Sanctioned load', optional: true },
  { id: 'amount', title: 'Bill amount', optional: true },
  { id: 'house', title: 'What is in the house', optional: true },
  { id: 'detail', title: 'Extra detail', optional: true },
];

const LAST = STEPS.length - 1;

/**
 * The protected-status threshold, in units.
 *
 * `domestic.protected.thresholdUnits` in data/2026-CY.json, repeated here
 * rather than imported because the tariff file is ~40 KB and this is a client
 * component: shipping the whole Schedule of Tariff to a browser to read one
 * integer is a bad trade. If it ever moves, it moves in the data file and this
 * line has to follow it.
 */
const PROTECTED_THRESHOLD_UNITS = 200;


/**
 * The first step a bill reading cannot answer.
 *
 * Occupancy and solar are never printed on a bill, so in practice this lands on
 * "is anyone home during the day" — which is the right first question to be
 * asked by something that has just read your meter reading off a photograph.
 * It walks rather than hardcoding an index so that reordering STEPS above
 * cannot silently strand somebody on a question they have already answered.
 */
function firstUnanswered(doc: DocumentResult): number {
  const x = doc.reading.extraction;
  const known: Record<string, boolean> = {
    units: doc.reading.totalUnits !== null,
    where: x.billMonth !== null && doc.reading.defaultCity !== null,
    occupancy: false,
    solar: false,
    load: x.sanctionedLoadKw !== null,
    amount: x.totalPayablePkr !== null,
    house: false,
    detail: false,
  };
  const i = STEPS.findIndex((s) => !known[s.id]);
  return i === -1 ? 0 : i;
}

interface Answer {
  step: number;
  label: string;
  value: string;
}

/**
 * What has been answered so far, read back off the form itself.
 *
 * Off the form, not out of React state, because almost every input here is
 * uncontrolled and should stay that way - mirroring twenty-five fields into
 * state to display a summary of them would be a lot of machinery pointed at a
 * caption. FormData already holds exactly what will be submitted, which is also
 * exactly what should be shown.
 */
function readAnswers(form: HTMLFormElement, upTo: number, t: Bill['summary']): Answer[] {
  const fd = new FormData(form);
  const g = (k: string) => String(fd.get(k) ?? '').trim();
  const out: Answer[] = [];
  const add = (step: number, label: string, value: string | null) => {
    if (step < upTo && value) out.push({ step, label, value });
  };
  /* Pinned to en-PK, like every other figure on the site. Left to the browser
     locale an Urdu reader would get Eastern Arabic-Indic digits here and Latin
     ones on their own bill. */
  const n = (v: string) => (v ? Number(v).toLocaleString('en-PK') : '');

  add(0, t.units, g('monthlyUnits') ? t.unitsValue.replace('{n}', n(g('monthlyUnits'))) : null);
  const month = Number(g('billMonth'));
  add(
    1,
    t.where,
    month >= 1 && month <= 12 ? `${t.months[month - 1]}, ${g('city')}` : g('city') || null,
  );
  add(2, t.occupancy, g('occupancy') === 'empty_daytime' ? t.occupancyNo : t.occupancyYes);
  const kwp = g('existingKwp');
  add(
    3,
    t.solar,
    g('hasExistingSystem') === 'yes'
      ? kwp
        ? t.solarYes.replace('{kwp}', kwp)
        : t.solarYesBare
      : t.solarNone,
  );
  add(4, t.load, g('sanctionedLoadKw') ? t.loadValue.replace('{n}', g('sanctionedLoadKw')) : null);
  add(5, t.amount, g('billAmountPkr') ? t.amountValue.replace('{n}', n(g('billAmountPkr'))) : null);

  /* One line for the whole inventory. Listing every appliance in a summary of
     what you have answered would recreate the wall this form was rebuilt to get
     rid of. Counted off the submitted fields, so it needs no knowledge of which
     appliances exist - and the heating twin of an air conditioner is not counted
     twice, because it is the same appliance said a second way. */
  const kinds = new Set<string>();
  for (const key of Array.from(fd.keys())) {
    // Rows are indexed now: appliance_0_id, appliance_1_id, ... The heating
    // twin of an air conditioner is the same appliance said a second way, so
    // it is not counted twice.
    if (/^appliance_\d+_id$/.test(key)) kinds.add(g(key).replace(/_heat$/, ''));
  }
  add(
    6,
    t.house,
    kinds.size === 0
      ? null
      : kinds.size === 1
        ? t.houseOne
        : t.houseMany.replace('{n}', String(kinds.size)),
  );
  add(7, t.meter, g('meterType') === 'tou' ? t.meterTou : null);

  return out;
}

/* useFormStatus only reports the status of the <form> above it in the tree,
   so anything that reads it has to be its own component. */
function StepNav({
  step,
  onBack,
  onNext,
  t,
}: {
  step: number;
  onBack: () => void;
  onNext: () => void;
  t: Bill;
}) {
  const { pending } = useFormStatus();
  const optional = STEPS[step]?.optional === true;
  const last = step === LAST;

  return (
    <div className="wb-nav">
      <button
        type="button"
        className="wb-nav__back"
        onClick={onBack}
        disabled={step === 0 || pending}
      >
        <ArrowLeft className="rtl:-scale-x-100" size={15} strokeWidth={2} aria-hidden="true" />
        {t.nav.back}
      </button>

      {/* type="button" on BOTH branches, always, and the last step submits by
          hand.

          This slot used to render type="submit" on the final step and
          type="button" everywhere else, which posted the form one press early.
          React keeps the same <button> node across that switch and only patches
          the attribute, and it flushes the re-render at the end of the discrete
          click event - before the browser gets round to running the click's
          default action. So the browser looked at the node it had just been
          clicked on, found type="submit" where type="button" had been a
          moment earlier, and submitted. Pressing "Skip" on the second-to-last
          question sent you straight to your results with the last question
          unanswered.

          Never letting the node be a submit button removes the race rather than
          timing around it. requestSubmit() runs constraint validation and fires
          a real submit event, so the server action still receives it exactly as
          before. */}
      <div className="wb-nav__fwd">
        <button
          type="button"
          className="wb-submit"
          disabled={pending}
          onClick={(e) => {
            if (last) e.currentTarget.form?.requestSubmit();
            else onNext();
          }}
        >
          {last ? (
            pending ? (
              t.nav.working
            ) : (
              t.nav.submit
            )
          ) : (
            <>
              {/* Always "Next", never "Skip".
                  Labelling the button "Skip" on an optional step took the only
                  way forward off the screen: the control that moves you to the
                  next question was telling you it would throw the question
                  away. Optional-ness is said in two other places already - the
                  chip in the progress line and the finish link below - and
                  neither of them is the button you have to press to continue. */}
              {t.nav.next}
              <ArrowRight className="rtl:-scale-x-100" size={15} strokeWidth={2} aria-hidden="true" />
            </>
          )}
        </button>
      </div>

      {/* Everything from here on is optional, and a form that hides that fact
          makes people abandon it on a question they cannot answer. */}
      {optional && !last && (
        <button className="wb-nav__finish" type="submit" disabled={pending}>
          {pending ? t.nav.working : t.nav.finish}
        </button>
      )}
    </div>
  );
}

/**
 * The one button on the confirm screen.
 *
 * Its own component for the same reason StepNav is: `useFormStatus` reports on
 * the nearest form ABOVE it in the tree, so a caller that renders the form
 * cannot read it.
 */
function ConfirmSubmit({ label, working }: { label: string; working: string }) {
  const { pending } = useFormStatus();
  return (
    <div className="wb-confirm__go">
      <button type="submit" className="wb-submit wb-confirm__submit" disabled={pending}>
        {pending ? working : label}
      </button>
    </div>
  );
}

/** One question. Hidden steps stay in the DOM so their fields still submit. */
/**
 * One question.
 *
 * The Urdu gloss prop is gone. It used to render the Urdu as a small second
 * line under the English, which is right for a bilingual page and wrong for an
 * Urdu one — there it printed every question twice. The question now arrives
 * already in the reader's language from the dictionary.
 */
function Step({
  n,
  step,
  question,
  lede,
  children,
}: {
  n: number;
  step: number;
  question: string;
  lede?: React.ReactNode;
  children: React.ReactNode;
}) {
  const active = n === step;
  return (
    <section className="wb-step" hidden={!active} aria-hidden={!active}>
      <h2 className="wb-step__q">{question}</h2>
      {lede && <p className="wb-step__lede">{lede}</p>}
      {children}
    </section>
  );
}

export default function BillForm({ t }: { t: Bill }) {
  // React 18 / Next 14: useFormState returns no pending flag, so anything that
  // needs it reads useFormStatus from inside the form (see StepNav).
  const [state, formAction] = useFormState(getAdvice, initial);

  /* THE DOCUMENT COMES FIRST.
     `intake` is where everyone lands. It ends either with a reading of their
     bill or with them choosing to type instead, and only then does the form
     mount - which is what lets the fields below take their defaults from the
     reading without any imperative prefilling. */
  const [phase, setPhase] = useState<'intake' | 'form'>('intake');
  const [doc, setDoc] = useState<DocumentResult | null>(null);
  const [hasExisting, setHasExisting] = useState(false);
  const [meterType, setMeterType] = useState<'standard' | 'tou'>('standard');
  /* Two answers the later steps have to react to, so these two fields are
     controlled where the rest of the form is not.

     `monthlyUnits` drives the coverage meter on the appliance step and decides
     whether the protected-status question is asked at all. `billMonth` decides
     which appliances count toward this bill - a geyser is nothing in June and
     an air conditioner is nothing in January - so the meter would be wrong
     without it. */
  const [monthlyUnits, setMonthlyUnits] = useState<number | null>(null);
  const [billMonth, setBillMonth] = useState<number>(new Date().getMonth() + 1);
  /* And the four the solar offset needs. A household with panels uses more than
     their meter records, because the roof serves the daytime; the appliance
     step has to measure its list against what they USED, not against the bill,
     or it tells a solar household their own answers are twice too big. */
  const [city, setCity] = useState('Lahore');
  const [occupancy, setOccupancy] = useState<'someone_home' | 'empty_daytime'>('someone_home');
  const [presence, setPresence] = useState(1);
  /* Whether they have a green meter, which gates the two questions that only
     exist because of one. */
  const [greenMeter, setGreenMeter] = useState(true);
  const [existingKwp, setExistingKwp] = useState<number>(0);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Answer[]>([]);
  /* Results replace the form rather than appearing under it, but the form is
     only hidden, never unmounted: unmounting would throw away every uncontrolled
     value and "Change my answers" would hand back an empty form. */
  const [editing, setEditing] = useState(false);

  const formRef = useRef<HTMLFormElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const showingResults = state.ok && !editing;

  /* `required` only while the step is on screen.
     A required field inside a display:none step makes the browser refuse to
     submit with "an invalid form control is not focusable", and it cannot show
     the reader what is wrong because the field is not on screen. So validity is
     enforced step by step on the way past instead - see `goNext` - and the
     server action validates the lot again regardless. */
  const on = (n: number) => n === step && !showingResults;

  function goTo(next: number) {
    const form = formRef.current;
    if (form) setAnswers(readAnswers(form, Math.max(next, step), t.summary));
    setStep(next);
    /* Move the eye, not the page. Scrolling the window to the top would drag
       someone on a phone away from the card they just revealed; putting focus
       on the card announces the new question to a screen reader and leaves
       everyone else where they were. */
    window.requestAnimationFrame(() => cardRef.current?.focus({ preventScroll: true }));
  }

  function goNext() {
    const form = formRef.current;
    const active = form?.querySelector<HTMLElement>('.wb-step:not([hidden])');
    if (active) {
      const fields = active.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
        'input, select',
      );
      for (const f of Array.from(fields)) {
        if (!f.checkValidity()) {
          f.reportValidity();
          return;
        }
      }
    }
    if (step < LAST) goTo(step + 1);
  }

  /* Results are the one place a deliberate scroll is right: the form above has
     just collapsed to nothing, so staying put would leave the reader looking at
     whitespace where their answers used to be. Once per successful run. */
  const announced = useRef<unknown>(null);
  useEffect(() => {
    if (!showingResults || announced.current === state) return;
    announced.current = state;
    const el = resultsRef.current;
    if (!el) return;
    window.scrollTo({
      top: el.getBoundingClientRect().top + window.scrollY - 88,
      behavior: 'smooth',
    });
  }, [showingResults, state]);

  /* WHAT THE DOCUMENT ANSWERED.
     The fields below take these as their defaults, which works because the form
     subtree does not mount until the intake phase is over. The answers strip
     then shows them back with its existing pencil buttons, so "check what I
     read" needs no screen of its own - it is the same affordance someone uses
     to change an answer they typed. */
  const x = doc?.reading.extraction;
  const pre = {
    units: doc?.reading.totalUnits ?? null,
    load: x?.sanctionedLoadKw ?? null,
    month: x?.billMonth ?? null,
    city: doc?.reading.defaultCity ?? null,
    amount: x?.totalPayablePkr ?? null,
    offPeak: doc?.reading.offPeakUnits ?? null,
    peak: doc?.reading.peakUnits ?? null,
    meter: doc?.reading.meterType ?? null,
    phase: doc?.reading.connectionPhase ?? null,
  };

  /* TWO WAYS THROUGH THIS PAGE, shaped differently on purpose.
     Somebody who uploaded a document is checking work that is already done, and
     wants to see it all at once so they can fix the one figure that came out
     wrong. Somebody typing from scratch wants one thing at a time and no wall.
     Walking the first person through eight questions, five of which we answered
     from their own bill, is the opposite of what reading it was for. */
  const confirming = doc !== null && !showingResults;

  const stage: RailStage = showingResults
    ? 'results'
    : phase === 'intake'
      ? 'intake'
      : confirming
        ? 'confirm'
        : 'form';

  const rail = <BabaRail stage={stage} step={step} steps={STEPS.length} t={t.rail} />;

  if (phase === 'intake') {
    return (
      <div className="wb-layout">
        {rail}
        <div className="wb-layout__main">
          <BillIntake
        t={t.intake}
        errors={t.upload}
        privacy={[
          t.upload.before1, t.upload.before2, t.upload.before3, t.upload.before4,
          t.upload.before5, t.upload.before6, t.upload.before7,
        ]}
        onRead={(result) => {
          setDoc(result);
          if (result.reading.totalUnits) setMonthlyUnits(result.reading.totalUnits);
          if (result.reading.extraction.billMonth) {
            setBillMonth(result.reading.extraction.billMonth);
          }
          if (result.reading.defaultCity) setCity(result.reading.defaultCity);
          if (result.reading.meterType) setMeterType(result.reading.meterType);
          /* Straight to the first thing the bill could not tell us. Walking
             someone back through four questions we have just answered for them
             is the opposite of what reading the document was for. */
          setStep(firstUnanswered(result));
          setPhase('form');
        }}
            onManual={() => setPhase('form')}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="wb-layout">
      {rail}
      <div className="wb-layout__main">
      {!showingResults && !confirming && (
        <div className="wb-progress">
          <p className="wb-progress__count">
            {t.nav.question
              .replace('{n}', String(step + 1))
              .replace('{total}', String(STEPS.length))}
            {STEPS[step]?.optional && <span className="wb-progress__opt">{t.nav.optional}</span>}
          </p>
          <ol className="wb-progress__rail" aria-hidden="true">
            {STEPS.map((s, i) => (
              <li
                key={s.id}
                className={
                  i < step
                    ? 'wb-progress__tick is-done'
                    : i === step
                      ? 'wb-progress__tick is-here'
                      : 'wb-progress__tick'
                }
              />
            ))}
          </ol>
        </div>
      )}

      <form
        ref={formRef}
        action={formAction}
        hidden={showingResults}
        /* Enter advances, and on the last question it submits.
           Without the first half, pressing Enter in the very first field posts
           a form that is eight questions from finished, because a form submits
           implicitly. Without the second half, Enter on the last question did
           nothing at all: the only submit button in this form had just been
           turned into a plain button to fix the skip-ahead race, so there was
           no longer anything for implicit submission to trigger. */
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          const t = e.target as HTMLElement;
          if (t.tagName === 'TEXTAREA' || t.tagName === 'BUTTON') return;
          e.preventDefault();
          if (step === LAST) formRef.current?.requestSubmit();
          else goNext();
        }}
      >
        {step === 0 && (
          <aside className="wb-need">
            <p className="wb-need__head">
              <ReceiptText size={16} strokeWidth={1.9} aria-hidden="true" />
              {t.need.head}
            </p>
            <p className="wb-need__body">
              {t.need.body}
            </p>
            <button
              type="button"
              className="wb-need__how"
              onClick={() => window.dispatchEvent(new CustomEvent(SHOW_WELCOME))}
            >
              <HelpCircle size={14} strokeWidth={2} aria-hidden="true" />
              {t.need.how}
            </button>
          </aside>
        )}

        {answers.length > 0 && !showingResults && !confirming && (
          <ul className="wb-answers">
            {answers.map((a) => (
              <li key={a.label} className="wb-answers__row">
                <Check size={13} strokeWidth={2.6} aria-hidden="true" className="wb-answers__ok" />
                <span className="wb-answers__label">{a.label}</span>
                <span className="wb-answers__value">{a.value}</span>
                <button type="button" className="wb-answers__edit" onClick={() => goTo(a.step)}>
                  <Pencil size={12} strokeWidth={2} aria-hidden="true" />
                  <span className="wb-sr">{t.summary.change.replace('{label}', a.label)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {confirming && doc && (
          <>
            <BillConfirm
              doc={doc}
              t={t}
              billMonth={billMonth}
              monthlyUnits={monthlyUnits}
              city={city}
              presence={presence}
              hasExisting={hasExisting}
              greenMeter={greenMeter}
              existingKwp={existingKwp}
              meterType={meterType}
              onUnits={setMonthlyUnits}
              onMonth={setBillMonth}
              onCity={setCity}
              onPresence={(v, occ) => {
                setPresence(v);
                setOccupancy(occ);
              }}
              onHasExisting={setHasExisting}
              onGreenMeter={setGreenMeter}
              onKwp={setExistingKwp}
              onMeterType={setMeterType}
              onReread={() => {
                setDoc(null);
                setPhase('intake');
              }}
            />
            <ConfirmSubmit label={t.confirm.submit} working={t.nav.working} />
          </>
        )}

        {!confirming && (
        <div className="wb-card-step" ref={cardRef} tabIndex={-1}>
          <Step
            n={0}
            step={step}
            question={t.q.units.question}
            lede={t.q.units.lede}
          >
            <label className="wb-field">
              <span className="wb-label">
                <span>{t.q.units.label}</span>
              </span>
              <input
                className="wb-input wb-input--lead"
                name="monthlyUnits"
                type="number"
                inputMode="numeric"
                min={1}
                max={20000}
                required={on(0)}
                defaultValue={pre.units ?? ''}
                autoComplete="off"
                placeholder="271"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setMonthlyUnits(Number.isFinite(v) && v > 0 ? v : null);
                }}
              />
              <span className="wb-hint">
                {t.q.units.hint}
              </span>
            </label>
          </Step>

          <Step
            n={1}
            step={step}
            question={t.q.where.question}
            lede={t.q.where.lede}
          >
            <label className="wb-field">
              <span className="wb-label">
                <span>{t.q.where.monthLabel}</span>
              </span>
              <select
                className="wb-select"
                name="billMonth"
                defaultValue={String(pre.month ?? new Date().getMonth() + 1)}
                onChange={(e) => setBillMonth(Number(e.target.value) || 1)}
              >
                {t.summary.months.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m}
                  </option>
                ))}
              </select>
              <span className="wb-hint">
                {t.q.where.monthHint}
              </span>
            </label>

            <label className="wb-field">
              <span className="wb-label">
                <span>{t.q.where.cityLabel}</span>
              </span>
              <select
                className="wb-select"
                name="city"
                defaultValue={pre.city ?? 'Lahore'}
                onChange={(e) => setCity(e.target.value)}
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <span className="wb-hint">{t.q.where.cityHint}</span>
            </label>
          </Step>

          <Step
            n={2}
            step={step}
            question={t.q.occupancy.question}
            lede={t.q.occupancy.lede}
          >
            <OccupancyField
              t={t.q.occupancy}
              presence={presence}
              onChange={(v, occ) => {
                setPresence(v);
                setOccupancy(occ);
              }}
            />
          </Step>

          <Step
            n={3}
            step={step}
            question={t.q.solar.question}
          >
            <SolarField
              t={t.q.solar}
              hasExisting={hasExisting}
              setHasExisting={setHasExisting}
              greenMeter={greenMeter}
              setGreenMeter={setGreenMeter}
              onKwp={setExistingKwp}
            />
          </Step>

          <Step
            n={4}
            step={step}
            question={t.q.load.question}
            lede={t.q.load.lede}
          >
            <label className="wb-field">
              <span className="wb-label">
                <span>
                  <Term meaning={t.terms.sanctionedLoad}>{t.q.load.label}</Term>
                </span>
              </span>
              <input
                className="wb-input wb-input--lead"
                name="sanctionedLoadKw"
                type="number"
                inputMode="decimal"
                step="0.1"
                min={0.5}
                defaultValue={pre.load ?? ''}
                autoComplete="off"
                placeholder="3"
              />
              <span className="wb-hint">
                {t.q.load.hint}
              </span>
            </label>
          </Step>

          <Step
            n={5}
            step={step}
            question={t.q.amount.question}
            lede={t.q.amount.lede}
          >
            <label className="wb-field">
              <span className="wb-label">
                <span>{t.q.amount.label}</span>
              </span>
              <input
                className="wb-input wb-input--lead"
                name="billAmountPkr"
                type="number"
                inputMode="numeric"
                min={0}
                defaultValue={pre.amount ?? ''}
                autoComplete="off"
                placeholder="13137"
              />
              <span className="wb-hint">
                {t.q.amount.hint}
              </span>
            </label>
          </Step>

          <Step
            n={6}
            step={step}
            question={t.q.house.question}
            lede={t.q.house.lede}
          >
            <ApplianceStep
              billMonth={billMonth}
              monthlyUnits={monthlyUnits}
              city={city}
              occupancy={occupancy}
              existingKwp={hasExisting ? existingKwp : 0}
              t={t.appliances}
            />
          </Step>

          <Step
            n={7}
            step={step}
            question={t.q.detail.question}
            lede={t.q.detail.lede}
          >
            {/* Asked only when it can possibly apply.

                Two ways it cannot. A time-of-use household has no slabs at all,
                so there is no rung to be on. And protected status means
                consumption has stayed UNDER 200 units - above that the question
                has exactly one answer, and putting three radio buttons in front
                of someone who used 450 units invites them to pick the wrong one
                and be quoted the wrong tariff for the rest of the page.

                Hidden rather than unmounted, so `status` still submits its
                default and the server is never handed a blank. */}
            <fieldset
              className="wb-field"
              style={{
                border: 0,
                padding: 0,
                margin: '0 0 1.25rem',
                display:
                  meterType === 'tou' ||
                  (monthlyUnits !== null && monthlyUnits >= PROTECTED_THRESHOLD_UNITS)
                    ? 'none'
                    : undefined,
              }}
            >
              <legend className="wb-label" style={{ padding: 0, marginBottom: '0.375rem' }}>
                <span>{t.q.extras.statusLabel}</span>
              </legend>
              <div className="wb-choice">
                <input
                  type="radio"
                  id="st_unprot"
                  name="status"
                  value="unprotected"
                  defaultChecked
                />
                <label htmlFor="st_unprot">{t.q.extras.statusUnprotected}</label>
                <input type="radio" id="st_prot" name="status" value="protected" />
                <label htmlFor="st_prot">{t.q.extras.statusProtected}</label>
                <input type="radio" id="st_life" name="status" value="lifeline" />
                <label htmlFor="st_life">{t.q.extras.statusLifeline}</label>
              </div>
              <span className="wb-hint">
                {/* This said "for the last six months". That is the lookback period the notified
                    documents do NOT settle - `protected.lookbackMonths` is null in the tariff file
                    and the Consumer Service Manual is silent - and the rest of the product refuses
                    to state it. The form was quietly asserting it as fact. */}
                {t.q.extras.statusHint}
              </span>
            </fieldset>

            <fieldset className="wb-field" style={{ border: 0, padding: 0, margin: '0 0 1.25rem' }}>
              <legend className="wb-label" style={{ padding: 0, marginBottom: '0.375rem' }}>
                <span>{t.q.extras.phaseLabel}</span>
              </legend>
              <div className="wb-choice">
                <input
                  type="radio"
                  id="ph_single"
                  name="connectionPhase"
                  value="single"
                  defaultChecked={pre.phase === 'single'}
                />
                <label htmlFor="ph_single">{t.q.extras.phaseSingle}</label>
                <input
                  type="radio"
                  id="ph_three"
                  name="connectionPhase"
                  value="three"
                  defaultChecked={pre.phase === 'three'}
                />
                <label htmlFor="ph_three">{t.q.extras.phaseThree}</label>
                <input
                  type="radio"
                  id="ph_unknown"
                  name="connectionPhase"
                  value="unknown"
                  defaultChecked={pre.phase === null || pre.phase === 'unknown'}
                />
                <label htmlFor="ph_unknown">{t.q.extras.phaseUnknown}</label>
              </div>
              <span className="wb-hint">
                {t.q.extras.phaseHint}
              </span>
            </fieldset>

            {/* The meter type, not "do you have a TOU meter". It is the same
                question, but this one is answerable from the paper: the TARIFF
                code says A-1a or A-1b, and the meter block has one row or two.
                And it is a different TARIFF, not a preference - a time-of-use
                household has no slabs at all. */}
            <fieldset className="wb-field" style={{ border: 0, padding: 0, margin: '0 0 1.25rem' }}>
              <legend className="wb-label" style={{ padding: 0, marginBottom: '0.375rem' }}>
                <span>
                  {/* "time-of-use" is unavoidable: it is what the tariff calls
                      itself. What it means fits on one line. */}
                  <Term meaning={t.terms.tou}>{t.q.extras.meterLabel}</Term>
                </span>
              </legend>
              <div className="wb-choice">
                <input
                  type="radio"
                  id="mt_standard"
                  name="meterType"
                  value="standard"
                  defaultChecked={pre.meter !== 'tou'}
                  onChange={() => setMeterType('standard')}
                />
                <label htmlFor="mt_standard">{t.q.extras.meterOne}</label>
                <input
                  type="radio"
                  id="mt_tou"
                  name="meterType"
                  value="tou"
                  defaultChecked={pre.meter === 'tou'}
                  onChange={() => setMeterType('tou')}
                />
                <label htmlFor="mt_tou">{t.q.extras.meterTwo}</label>
              </div>
              <span className="wb-hint">
                {t.q.extras.meterHint}
              </span>
            </fieldset>

            {meterType === 'tou' && (
              <div className="wb-nested">
                <label className="wb-field">
                  <span className="wb-label">
                    <span>{t.q.extras.offPeakLabel}</span>
                  </span>
                  <input
                    className="wb-input"
                    name="offPeakUnits"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    defaultValue={pre.offPeak ?? ''}
                    required={on(7)}
                  />
                  <span className="wb-hint">
                    {t.q.extras.offPeakHint}
                  </span>
                </label>

                <label className="wb-field">
                  <span className="wb-label">
                    <span>{t.q.extras.peakLabel}</span>
                  </span>
                  <input
                    className="wb-input"
                    name="peakUnits"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    defaultValue={pre.peak ?? ''}
                    required={on(7)}
                  />
                </label>

                <label className="wb-field" style={{ marginBottom: 0 }}>
                  <span className="wb-label">
                    <span>{t.q.extras.mdiLabel}</span>
                  </span>
                  <input
                    className="wb-input"
                    name="mdiKw"
                    type="number"
                    inputMode="decimal"
                    step="0.001"
                    min={0}
                  />
                  <span className="wb-hint">
                    {t.q.extras.mdiHint}
                  </span>
                </label>
              </div>
            )}

            <label className="wb-field" style={{ marginBottom: 0 }}>
              <span className="wb-label">
                <span>{t.q.extras.daysLabel}</span>
              </span>
              <input
                className="wb-input"
                name="daysElapsed"
                type="number"
                inputMode="numeric"
                min={1}
                max={40}
                placeholder="20"
              />
              <span className="wb-hint">
                {t.q.extras.daysHint}
              </span>
            </label>
          </Step>
        </div>
        )}

        {!confirming && (
          <StepNav step={step} onBack={() => goTo(Math.max(0, step - 1))} onNext={goNext} t={t} />
        )}
      </form>

      {!state.ok && state.error && (
        <p className="wb-error" role="alert">
          {state.error}
        </p>
      )}

      {state.ok && (
        <div ref={resultsRef} hidden={editing}>
          <div className="wb-redo">
            <button
              type="button"
              className="wb-redo__btn"
              onClick={() => {
                setEditing(true);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              <Pencil size={14} strokeWidth={2} aria-hidden="true" />
              {t.nav.change}
            </button>
          </div>
          <Results result={state} t={t.results} />
        </div>
      )}

      {state.ok && editing && (
        <div className="wb-redo wb-redo--back">
          <button type="button" className="wb-redo__btn" onClick={() => setEditing(false)}>
            <ArrowLeft className="rtl:-scale-x-100" size={14} strokeWidth={2} aria-hidden="true" />
            {t.nav.backToResults}
          </button>
        </div>
      )}
      </div>
    </div>
  );
}
