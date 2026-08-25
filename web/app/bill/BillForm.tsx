'use client';

import { useEffect, useRef, useState } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { ArrowLeft, ArrowRight, Check, HelpCircle, Pencil, ReceiptText } from 'lucide-react';
import appliancesJson from '@/data/appliance-wattages.json';
import { getAdvice, type AdviceResult } from './actions';
import { CITIES } from './cities';
import Results from './Results';
import { SHOW_WELCOME } from './Welcome';

type FormAppliance = {
  id: string;
  label: string;
  labelUr: string;
  usageModel: 'simultaneous' | 'count';
  season: 'summer' | 'winter' | 'all';
  /** Sourcing note from the data file. Starts with SOURCED, DERIVED or PLACEHOLDER. */
  _source?: string;
};

const APPLIANCES = appliancesJson.appliances as FormAppliance[];

/**
 * Which rows offer a nameplate override.
 *
 * Read from the data file's own sourcing label rather than hardcoded to the AC
 * ids, so adding a third AC size or deriving another appliance the same way
 * brings the field with it. DERIVED means the figure came out of a formula with
 * an assumed EER in it, and the nameplate on the unit settles that assumption
 * outright.
 */
const NAMEPLATE_ROWS = new Set(
  APPLIANCES.filter((a) => a._source?.startsWith('DERIVED')).map((a) => a.id),
);

/**
 * The fan hint, shown once under the last fan row.
 *
 * MEPS applies to fans SOLD, not fans already hanging. It became mandatory in
 * July 2023, so most fans in Pakistani homes are pre-standard stock at 100 to
 * 150 W. Letting someone pick "star-rated" by default would understate the
 * biggest single lever in a non-AC house by a third or more, and it is the one
 * appliance where the wrong guess changes the top recommendation.
 */
const FAN_IDS = ['fan_ceiling_old', 'fan_ceiling_ac', 'fan_ceiling_dc'];
const LAST_FAN_ID = FAN_IDS.filter((id) => APPLIANCES.some((a) => a.id === id)).pop();

/* The two questions are genuinely different, so they are asked separately and
   each is asked once, as a group heading. Asking "how many do you have" for an
   air conditioner overstated a six-AC house threefold, and the user had no way
   to tell which answer the form wanted. Simultaneous first: those are the big
   consumers. */
const SIMULTANEOUS = APPLIANCES.filter((a) => a.usageModel === 'simultaneous');
const COUNTED = APPLIANCES.filter((a) => a.usageModel === 'count');

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const SEASON_NOTE: Record<FormAppliance['season'], string> = {
  summer: 'summer only',
  winter: 'winter only',
  all: '',
};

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

const STEPS: readonly StepDef[] = [
  { id: 'units', title: 'Units' },
  { id: 'load', title: 'Sanctioned load' },
  { id: 'where', title: 'Month and city' },
  { id: 'occupancy', title: 'Daytime' },
  { id: 'solar', title: 'Solar' },
  { id: 'amount', title: 'Bill amount', optional: true },
  { id: 'running', title: 'What runs at once', optional: true },
  { id: 'owned', title: 'What you own', optional: true },
  { id: 'detail', title: 'Extra detail', optional: true },
];

const LAST = STEPS.length - 1;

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
function readAnswers(form: HTMLFormElement, upTo: number): Answer[] {
  const fd = new FormData(form);
  const g = (k: string) => String(fd.get(k) ?? '').trim();
  const out: Answer[] = [];
  const add = (step: number, label: string, value: string | null) => {
    if (step < upTo && value) out.push({ step, label, value });
  };
  const n = (v: string) => (v ? Number(v).toLocaleString('en-PK') : '');

  add(0, 'Units this month', g('monthlyUnits') ? `${n(g('monthlyUnits'))} units` : null);
  add(1, 'Sanctioned load', g('sanctionedLoadKw') ? `${g('sanctionedLoadKw')} kW` : null);
  const month = Number(g('billMonth'));
  add(
    2,
    'Bill month and city',
    month >= 1 && month <= 12 ? `${MONTHS[month - 1]}, ${g('city')}` : g('city') || null,
  );
  add(
    3,
    'Anyone home in the day',
    g('occupancy') === 'empty_daytime' ? 'Usually empty' : 'Usually yes',
  );
  const kwp = g('existingKwp');
  add(
    4,
    'Solar already',
    g('hasExistingSystem') === 'yes' ? (kwp ? `Yes, ${kwp} kW` : 'Yes') : 'None',
  );
  add(5, 'Bill amount', g('billAmountPkr') ? `Rs ${n(g('billAmountPkr'))}` : null);

  /* One line for the whole inventory. Listing twenty-three appliance rows in a
     summary of what you have answered would recreate the wall this form was
     rebuilt to get rid of. */
  const kinds = (items: readonly FormAppliance[]) =>
    items.filter((a) => Number(g(`appliance_${a.id}`) || 0) > 0).length;
  const running = kinds(SIMULTANEOUS);
  const owned = kinds(COUNTED);
  add(6, 'Running at once', running ? `${running} kind${running === 1 ? '' : 's'}` : null);
  add(7, 'Always running', owned ? `${owned} kind${owned === 1 ? '' : 's'}` : null);
  add(8, 'Meter', g('meterType') === 'tou' ? 'Time of use, two rows' : null);

  return out;
}

/* useFormStatus only reports the status of the <form> above it in the tree,
   so anything that reads it has to be its own component. */
function StepNav({
  step,
  onBack,
  onNext,
}: {
  step: number;
  onBack: () => void;
  onNext: () => void;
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
        <ArrowLeft size={15} strokeWidth={2} aria-hidden="true" />
        Back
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
              'Working it out…'
            ) : (
              'Show me where my units go'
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
              Next
              <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
            </>
          )}
        </button>
      </div>

      {/* Everything from here on is optional, and a form that hides that fact
          makes people abandon it on a question they cannot answer. */}
      {optional && !last && (
        <button className="wb-nav__finish" type="submit" disabled={pending}>
          {pending ? 'Working it out…' : 'Skip the rest and show my results'}
        </button>
      )}
    </div>
  );
}

/* Rows of number inputs, one group per question. */
function ApplianceGroup({ items }: { items: readonly FormAppliance[] }) {
  /* Counts are tracked only so the nameplate field can stay hidden until the
     row is actually in use. Six air conditioner rows each carrying a permanent
     second input would swamp the form at 360 px for a field most people will
     not fill. The count itself is still submitted by the input's own name. */
  const [counts, setCounts] = useState<Record<string, string>>({});

  return (
    <div className="wb-appliances">
      {items.map((a) => {
        const entered = Number(counts[a.id] ?? '');
        const showNameplate = NAMEPLATE_ROWS.has(a.id) && entered > 0;
        return (
          <div key={a.id} className={entered > 0 ? 'wb-appliance-row is-set' : 'wb-appliance-row'}>
            <label className="wb-appliance">
              <span>
                {a.label} <span className="ur">{a.labelUr}</span>
                {SEASON_NOTE[a.season] && (
                  <span className="wb-appliance__season">{SEASON_NOTE[a.season]}</span>
                )}
              </span>
              <input
                className="wb-input wb-appliance__input"
                name={`appliance_${a.id}`}
                type="number"
                inputMode="numeric"
                min={0}
                max={50}
                placeholder="0"
                value={counts[a.id] ?? ''}
                onChange={(e) => setCounts((c) => ({ ...c, [a.id]: e.target.value }))}
              />
            </label>

            {showNameplate && (
              <label className="wb-appliance wb-appliance--nested">
                <span>
                  Rated input watts, if you can read it
                  <span className="wb-appliance__season">optional</span>
                </span>
                <input
                  className="wb-input wb-appliance__input"
                  name={`appliance_watts_${a.id}`}
                  type="number"
                  inputMode="numeric"
                  min={100}
                  max={6000}
                  placeholder="—"
                />
              </label>
            )}

            {showNameplate && (
              <p className="wb-hint wb-appliance__hint">
                It is on the sticker on the indoor or outdoor unit, printed as W or as amperes at
                220 V. Our figure is worked out from cooling capacity and an assumed efficiency;
                one reading off your own unit beats that.
              </p>
            )}

            {a.id === LAST_FAN_ID && (
              <p className="wb-hint wb-appliance__hint">
                If you do not know which kind you have, choose &ldquo;older type&rdquo; unless you
                bought it in the last two years. The efficiency standard applies to fans sold, not
                fans already hanging, so most fans in Pakistani homes are the older kind.
                <span className="ur wb-appliance__hintUr">
                  اگر معلوم نہ ہو تو &rdquo;پرانا پنکھا&ldquo; چنیں، سوائے اس کے کہ آپ نے پچھلے دو
                  سال میں خریدا ہو۔
                </span>
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** One question. Hidden steps stay in the DOM so their fields still submit. */
function Step({
  n,
  step,
  question,
  questionUr,
  lede,
  children,
}: {
  n: number;
  step: number;
  question: string;
  questionUr?: string;
  lede?: React.ReactNode;
  children: React.ReactNode;
}) {
  const active = n === step;
  return (
    <section className="wb-step" hidden={!active} aria-hidden={!active}>
      <h2 className="wb-step__q">
        {question}
        {questionUr && <span className="ur wb-step__qUr">{questionUr}</span>}
      </h2>
      {lede && <p className="wb-step__lede">{lede}</p>}
      {children}
    </section>
  );
}

export default function BillForm() {
  // React 18 / Next 14: useFormState returns no pending flag, so anything that
  // needs it reads useFormStatus from inside the form (see StepNav).
  const [state, formAction] = useFormState(getAdvice, initial);
  const [hasExisting, setHasExisting] = useState(false);
  const [meterType, setMeterType] = useState<'standard' | 'tou'>('standard');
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
    if (form) setAnswers(readAnswers(form, Math.max(next, step)));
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

  return (
    <>
      {!showingResults && (
        <div className="wb-progress">
          <p className="wb-progress__count">
            Question {step + 1} of {STEPS.length}
            {STEPS[step]?.optional && <span className="wb-progress__opt">optional</span>}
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
              You will need your electricity bill
            </p>
            <p className="wb-need__body">
              Paper, PDF or a photo on your phone: any of them will do. The first three questions
              come straight off it, from the boxes marked <b>UNITS</b>, <b>SAN LOAD</b> and{' '}
              <b>BILL MONTH</b>. Everything after that is optional.
            </p>
            <button
              type="button"
              className="wb-need__how"
              onClick={() => window.dispatchEvent(new CustomEvent(SHOW_WELCOME))}
            >
              <HelpCircle size={14} strokeWidth={2} aria-hidden="true" />
              How this page works
            </button>
          </aside>
        )}

        {answers.length > 0 && !showingResults && (
          <ul className="wb-answers">
            {answers.map((a) => (
              <li key={a.label} className="wb-answers__row">
                <Check size={13} strokeWidth={2.6} aria-hidden="true" className="wb-answers__ok" />
                <span className="wb-answers__label">{a.label}</span>
                <span className="wb-answers__value">{a.value}</span>
                <button type="button" className="wb-answers__edit" onClick={() => goTo(a.step)}>
                  <Pencil size={12} strokeWidth={2} aria-hidden="true" />
                  <span className="wb-sr">Change {a.label}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="wb-card-step" ref={cardRef} tabIndex={-1}>
          <Step
            n={0}
            step={step}
            question="How many units this month?"
            questionUr="اس مہینے کتنے یونٹ؟"
            lede="The single number this whole page is built on."
          >
            <label className="wb-field">
              <span className="wb-label">
                <span>Units this month</span>
                <span className="ur">یونٹ</span>
              </span>
              <input
                className="wb-input wb-input--lead"
                name="monthlyUnits"
                type="number"
                inputMode="numeric"
                min={1}
                max={20000}
                required={on(0)}
                autoComplete="off"
                placeholder="271"
              />
              <span className="wb-hint">
                The number in the box marked UNITS on your bill. Not the rupees. The units.
              </span>
            </label>
          </Step>

          <Step
            n={1}
            step={step}
            question="What is your sanctioned load?"
            questionUr="منظور شدہ لوڈ کتنا ہے؟"
            lede="The most your connection is allowed to draw, in kW."
          >
            <label className="wb-field">
              <span className="wb-label">
                <span>Sanctioned load</span>
                <span className="ur">منظور شدہ لوڈ</span>
              </span>
              <input
                className="wb-input wb-input--lead"
                name="sanctionedLoadKw"
                type="number"
                inputMode="decimal"
                step="0.1"
                min={0.5}
                required={on(1)}
                autoComplete="off"
                placeholder="3"
              />
              <span className="wb-hint">
                Printed as SAN LOAD, usually 1 to 5 for a home. It caps how much solar you may
                install.
              </span>
            </label>
          </Step>

          <Step
            n={2}
            step={step}
            question="Which month, and where are you?"
            questionUr="کون سا مہینہ، اور آپ کہاں ہیں؟"
            lede="A geyser belongs in a January bill and a fan does not."
          >
            <label className="wb-field">
              <span className="wb-label">
                <span>Month this bill covers</span>
                <span className="ur">بل کا مہینہ</span>
              </span>
              <select
                className="wb-select"
                name="billMonth"
                defaultValue={String(new Date().getMonth() + 1)}
                required={on(2)}
              >
                {MONTHS.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m}
                  </option>
                ))}
              </select>
              <span className="wb-hint">
                Printed as BILL MONTH. It decides which of your appliances are counted.
              </span>
            </label>

            <label className="wb-field">
              <span className="wb-label">
                <span>Closest city</span>
                <span className="ur">شہر</span>
              </span>
              <select className="wb-select" name="city" defaultValue="Lahore" required={on(2)}>
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <span className="wb-hint">Sets how much sun a rooftop system would actually get.</span>
            </label>
          </Step>

          <Step
            n={3}
            step={step}
            question="Is anyone home during the day?"
            questionUr="کیا دن میں کوئی گھر ہوتا ہے؟"
            lede="This matters more than anything else on the form."
          >
            <fieldset className="wb-field" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="wb-sr">Is anyone home during the day?</legend>
              <div className="wb-choice">
                <input
                  type="radio"
                  id="occ_home"
                  name="occupancy"
                  value="someone_home"
                  defaultChecked
                />
                <label htmlFor="occ_home">Usually yes</label>
                <input type="radio" id="occ_empty" name="occupancy" value="empty_daytime" />
                <label htmlFor="occ_empty">Usually empty</label>
              </div>
              <span className="wb-hint">
                Solar makes power at midday. Whether anyone is home to use it decides how much of a
                system pays for itself, which moves the answer further than any other question here.
              </span>
            </fieldset>
          </Step>

          {/* Not optional, and not tucked away. A household that already has
              panels and a pre-February-2026 agreement can lose real money by
              adding to it, and that is the single most valuable thing this page
              can tell anyone. It cannot be told if the form never asks. */}
          <Step
            n={4}
            step={step}
            question="Do you already have solar panels?"
            questionUr="کیا آپ کے پاس پہلے سے سولر ہے؟"
          >
            <fieldset className="wb-field" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="wb-sr">Do you already have solar panels?</legend>
              <div className="wb-choice">
                <input
                  type="radio"
                  id="ex_no"
                  name="hasExistingSystem"
                  value="no"
                  defaultChecked
                  onChange={() => setHasExisting(false)}
                />
                <label htmlFor="ex_no">No</label>
                <input
                  type="radio"
                  id="ex_yes"
                  name="hasExistingSystem"
                  value="yes"
                  onChange={() => setHasExisting(true)}
                />
                <label htmlFor="ex_yes">Yes</label>
              </div>

              {hasExisting && (
                <div className="wb-nested">
                  <label className="wb-field" style={{ margin: '0 0 0.875rem' }}>
                    <span className="wb-label">
                      <span>How big is it?</span>
                    </span>
                    <input
                      className="wb-input"
                      name="existingKwp"
                      type="number"
                      inputMode="decimal"
                      step="0.1"
                      min={0.1}
                      max={50}
                      placeholder="5"
                    />
                    <span className="wb-hint">In kW. It is on the invoice, or on the inverter.</span>
                  </label>

                  <div className="wb-field" style={{ margin: '0 0 0.875rem' }}>
                    <span className="wb-label" style={{ marginBottom: '0.375rem' }}>
                      <span>Is it connected for selling power back?</span>
                    </span>
                    <div className="wb-choice">
                      <input
                        type="radio"
                        id="exp_grid"
                        name="existingPath"
                        value="grid_tied"
                        defaultChecked
                      />
                      <label htmlFor="exp_grid">Yes, net metered</label>
                      <input type="radio" id="exp_indep" name="existingPath" value="independent" />
                      <label htmlFor="exp_indep">No, it just runs the house</label>
                    </div>
                  </div>

                  <label className="wb-field" style={{ margin: '0 0 0.875rem' }}>
                    <span className="wb-label">
                      <span>When did you sign the agreement?</span>
                    </span>
                    <input className="wb-input" name="existingAgreementDate" type="date" />
                    <span className="wb-hint">
                      This one matters more than anything else on the form. If you signed before
                      9 February 2026 you are still on the old buyback rate of Rs 25.9 a unit, and
                      adding panels would move you onto Rs 11.
                    </span>
                  </label>

                  <label className="wb-field" style={{ margin: 0 }}>
                    <span className="wb-label">
                      <span>Units you sell back each month</span>
                    </span>
                    <input
                      className="wb-input"
                      name="existingMonthlyExportKwh"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={5000}
                      placeholder="200"
                    />
                    <span className="wb-hint">
                      Optional. On your bill as UNITS EXPORTED. Without it we work the figure out
                      from the size of your system, which is rougher.
                    </span>
                  </label>
                </div>
              )}
            </fieldset>
          </Step>

          <Step
            n={5}
            step={step}
            question="What was the bill total?"
            questionUr="بل کی کل رقم؟"
            lede="Optional, and the most useful optional thing here."
          >
            <label className="wb-field">
              <span className="wb-label">
                <span>Bill amount</span>
                <span className="ur">بل کی رقم</span>
              </span>
              <input
                className="wb-input wb-input--lead"
                name="billAmountPkr"
                type="number"
                inputMode="numeric"
                min={0}
                autoComplete="off"
                placeholder="13137"
              />
              <span className="wb-hint">
                The total payable, in rupees. It lets us show your real all-in rate per unit,
                taxes and surcharges included, instead of an estimate of it.
              </span>
            </label>
          </Step>

          <Step
            n={6}
            step={step}
            question="How many of these run at the same time?"
            questionUr="ایک وقت میں کتنے چلتے ہیں؟"
            lede="If you have six fans but usually three are on, enter 3. Leave the rest blank."
          >
            <ApplianceGroup items={SIMULTANEOUS} />
          </Step>

          <Step
            n={7}
            step={step}
            question="How many of these do you have?"
            questionUr="آپ کے پاس کتنے ہیں؟"
            lede="These run whether you are thinking about them or not, so enter all of them."
          >
            <ApplianceGroup items={COUNTED} />
          </Step>

          <Step
            n={8}
            step={step}
            question="Anything else off the bill?"
            lede="All optional. Each one narrows the answer; skipping them all still works."
          >
            {/* Not asked of a time-of-use household: they have no slabs, so no
                protected status and nothing to choose. Showing the question
                would be asking them to pick a rung on a ladder they are not
                standing on. */}
            <fieldset
              className="wb-field"
              style={{
                border: 0,
                padding: 0,
                margin: '0 0 1.25rem',
                display: meterType === 'tou' ? 'none' : undefined,
              }}
            >
              <legend className="wb-label" style={{ padding: 0, marginBottom: '0.375rem' }}>
                <span>Tariff status</span>
              </legend>
              <div className="wb-choice">
                <input
                  type="radio"
                  id="st_unprot"
                  name="status"
                  value="unprotected"
                  defaultChecked
                />
                <label htmlFor="st_unprot">Unprotected</label>
                <input type="radio" id="st_prot" name="status" value="protected" />
                <label htmlFor="st_prot">Protected</label>
                <input type="radio" id="st_life" name="status" value="lifeline" />
                <label htmlFor="st_life">Lifeline</label>
              </div>
              <span className="wb-hint">
                {/* This said "for the last six months". That is the lookback period the notified
                    documents do NOT settle - `protected.lookbackMonths` is null in the tariff file
                    and the Consumer Service Manual is silent - and the rest of the product refuses
                    to state it. The form was quietly asserting it as fact. */}
                Protected means your consumption has stayed under the threshold. Your bill prints
                your tariff category, and that is the one that counts. If you are not sure, leave it
                as unprotected.
              </span>
            </fieldset>

            <fieldset className="wb-field" style={{ border: 0, padding: 0, margin: '0 0 1.25rem' }}>
              <legend className="wb-label" style={{ padding: 0, marginBottom: '0.375rem' }}>
                <span>Connection</span>
              </legend>
              <div className="wb-choice">
                <input type="radio" id="ph_single" name="connectionPhase" value="single" />
                <label htmlFor="ph_single">Single phase</label>
                <input type="radio" id="ph_three" name="connectionPhase" value="three" />
                <label htmlFor="ph_three">Three phase</label>
                <input
                  type="radio"
                  id="ph_unknown"
                  name="connectionPhase"
                  value="unknown"
                  defaultChecked
                />
                <label htmlFor="ph_unknown">Not sure</label>
              </div>
              <span className="wb-hint">
                Only three-phase connections can apply for grid-tied solar under the 2026 rules.
              </span>
            </fieldset>

            {/* The meter type, not "do you have a TOU meter". It is the same
                question, but this one is answerable from the paper: the TARIFF
                code says A-1a or A-1b, and the meter block has one row or two.
                And it is a different TARIFF, not a preference - a time-of-use
                household has no slabs at all. */}
            <fieldset className="wb-field" style={{ border: 0, padding: 0, margin: '0 0 1.25rem' }}>
              <legend className="wb-label" style={{ padding: 0, marginBottom: '0.375rem' }}>
                <span>How many meter rows does your bill show?</span>
              </legend>
              <div className="wb-choice">
                <input
                  type="radio"
                  id="mt_standard"
                  name="meterType"
                  value="standard"
                  defaultChecked
                  onChange={() => setMeterType('standard')}
                />
                <label htmlFor="mt_standard">One row</label>
                <input
                  type="radio"
                  id="mt_tou"
                  name="meterType"
                  value="tou"
                  onChange={() => setMeterType('tou')}
                />
                <label htmlFor="mt_tou">Two rows</label>
              </div>
              <span className="wb-hint">
                Look at the METER INFO block. Two rows means a time-of-use meter, and your TARIFF
                code will read A-1b with a T on the end. Two rows changes everything below: you have
                no slabs and no threshold to stay under, and moving usage out of peak hours is worth
                real money.
              </span>
            </fieldset>

            {meterType === 'tou' && (
              <div className="wb-nested">
                <label className="wb-field">
                  <span className="wb-label">
                    <span>Off-peak units (the first row)</span>
                  </span>
                  <input
                    className="wb-input"
                    name="offPeakUnits"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    required={on(8)}
                  />
                  <span className="wb-hint">
                    The top row of the meter block. On an older bill it is labelled O-PEAK.
                  </span>
                </label>

                <label className="wb-field">
                  <span className="wb-label">
                    <span>Peak units (the second row)</span>
                  </span>
                  <input
                    className="wb-input"
                    name="peakUnits"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    required={on(8)}
                  />
                </label>

                <label className="wb-field" style={{ marginBottom: 0 }}>
                  <span className="wb-label">
                    <span>MDI, in kW</span>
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
                    Printed as MDI. It sets your fixed charge, which is billed on the greater of
                    half your sanctioned load and this figure. Leave it blank and we will assume
                    half your sanctioned load.
                  </span>
                </label>
              </div>
            )}

            <label className="wb-field" style={{ marginBottom: 0 }}>
              <span className="wb-label">
                <span>Days into this billing cycle</span>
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
                Lets us work out how many units a day you can still use without crossing a boundary.
              </span>
            </label>
          </Step>
        </div>

        <StepNav step={step} onBack={() => goTo(Math.max(0, step - 1))} onNext={goNext} />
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
              Change my answers
            </button>
          </div>
          <Results result={state} />
        </div>
      )}

      {state.ok && editing && (
        <div className="wb-redo wb-redo--back">
          <button type="button" className="wb-redo__btn" onClick={() => setEditing(false)}>
            <ArrowLeft size={14} strokeWidth={2} aria-hidden="true" />
            Back to my results
          </button>
        </div>
      )}
    </>
  );
}
