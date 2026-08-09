'use client';

import { useState } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import appliancesJson from '@/data/appliance-wattages.json';
import { getAdvice, type AdviceResult } from './actions';
import { CITIES } from './cities';
import Results from './Results';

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

/* useFormStatus only reports the status of the <form> above it in the tree,
   so the button has to be its own component. */
function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button className="wb-submit" type="submit" disabled={pending}>
      {pending ? 'Working it out\u2026' : 'Show me where my units go'}
    </button>
  );
}

/* Rows of number inputs, one group per question. */
function ApplianceGroup({ items }: { items: FormAppliance[] }) {
  /* Counts are tracked only so the nameplate field can stay hidden until the
     row is actually in use. Six air conditioner rows each carrying a permanent
     second input would swamp the form at 360 px for a field most people will
     not fill. The count itself is still submitted by the input's own name. */
  const [counts, setCounts] = useState<Record<string, string>>({});

  return (
    <>
      {items.map((a) => {
        const entered = Number(counts[a.id] ?? '');
        const showNameplate = NAMEPLATE_ROWS.has(a.id) && entered > 0;
        return (
          <div key={a.id}>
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
    </>
  );
}

export default function BillForm() {
  // React 18 / Next 14: useFormState returns no pending flag, so the submit
  // button reads it from useFormStatus inside the form (see SubmitButton).
  const [state, formAction] = useFormState(getAdvice, initial);
  const [hasExisting, setHasExisting] = useState(false);
  const [meterType, setMeterType] = useState<'standard' | 'tou'>('standard');

  return (
    <>
      <form action={formAction}>
        {/* Five required fields. Everything else is behind a disclosure,
            because a form that opens with twenty inputs gets abandoned. */}

        <label className="wb-field">
          <span className="wb-label">
            <span>Units this month</span>
            <span className="ur">یونٹ</span>
          </span>
          <input
            className="wb-input"
            name="monthlyUnits"
            type="number"
            inputMode="numeric"
            min={1}
            max={20000}
            required
            placeholder="271"
          />
          <span className="wb-hint">The number in the UNITS box on your bill.</span>
        </label>

        <label className="wb-field">
          <span className="wb-label">
            <span>Sanctioned load</span>
            <span className="ur">منظور شدہ لوڈ</span>
          </span>
          <input
            className="wb-input"
            name="sanctionedLoadKw"
            type="number"
            inputMode="decimal"
            step="0.1"
            min={0.5}
            required
            placeholder="3"
          />
          <span className="wb-hint">
            Printed as SAN LOAD, usually 1 to 5 for a home. It caps how much solar you may install.
          </span>
        </label>

        <label className="wb-field">
          <span className="wb-label">
            <span>Month this bill covers</span>
            <span className="ur">بل کا مہینہ</span>
          </span>
          <select
            className="wb-select"
            name="billMonth"
            defaultValue={String(new Date().getMonth() + 1)}
            required
          >
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
          <span className="wb-hint">
            Printed as BILL MONTH. A geyser belongs in a January bill and a fan does not, so this
            decides which of your appliances are counted.
          </span>
        </label>

        <label className="wb-field">
          <span className="wb-label">
            <span>Closest city</span>
            <span className="ur">شہر</span>
          </span>
          <select className="wb-select" name="city" defaultValue="Lahore" required>
            {CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <span className="wb-hint">Sets how much sun a rooftop system would actually get.</span>
        </label>

        <fieldset className="wb-field" style={{ border: 0, padding: 0, margin: '1.125rem 0' }}>
          <legend className="wb-label" style={{ padding: 0, marginBottom: '0.375rem' }}>
            <span>Is anyone home during the day?</span>
          </legend>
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
            This decides how much of a solar system&apos;s output your house would actually use, which
            matters more than anything else on this form.
          </span>
        </fieldset>

        {/* Not behind the disclosure. A household that already has panels and
            a pre-February-2026 agreement can lose real money by adding to it,
            and that is the single most valuable thing this page can tell
            anyone. It cannot be told if the form never asks. */}
        <fieldset className="wb-field" style={{ border: 0, padding: 0, margin: '1.125rem 0' }}>
          <legend className="wb-label" style={{ padding: 0, marginBottom: '0.375rem' }}>
            <span>Do you already have solar panels?</span>
            <span className="ur">کیا آپ کے پاس پہلے سے سولر ہے؟</span>
          </legend>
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
                  <input
                    type="radio"
                    id="exp_indep"
                    name="existingPath"
                    value="independent"
                  />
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
                  9 February 2026 you are still on the old buyback rate of Rs 25.9 a unit, and adding
                  panels would move you onto Rs 11.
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
                  Optional. On your bill as UNITS EXPORTED. Without it we work the figure out from
                  the size of your system, which is rougher.
                </span>
              </label>
            </div>
          )}
        </fieldset>

        <label className="wb-field">
          <span className="wb-label">
            <span>Bill amount</span>
            <span className="ur">بل کی رقم</span>
          </span>
          <input
            className="wb-input"
            name="billAmountPkr"
            type="number"
            inputMode="numeric"
            min={0}
            placeholder="13137"
          />
          <span className="wb-hint">
            Optional. The total payable. Lets us show your real all-in rate per unit instead of an
            estimate.
          </span>
        </label>

        <details className="wb-more">
          <summary>Add more detail for a better answer</summary>

          {/* Not asked of a time-of-use household: they have no slabs, so no
              protected status and nothing to choose. Showing the question would
              be asking them to pick a rung on a ladder they are not standing
              on. */}
          <fieldset
            style={{
              border: 0,
              padding: 0,
              margin: '1.125rem 0',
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
                  documents do NOT settle - `protected.lookbackMonths` is null in the tariff file and
                  the Consumer Service Manual is silent - and the rest of the product refuses to
                  state it. The form was quietly asserting it as fact. */}
              Protected means your consumption has stayed under the threshold. Your bill prints your
              tariff category, and that is the one that counts. If you are not sure, leave it as
              unprotected.
            </span>
          </fieldset>

          <fieldset style={{ border: 0, padding: 0, margin: '1.125rem 0' }}>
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
          <fieldset style={{ border: 0, padding: 0, margin: '1.125rem 0' }}>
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
              Look at the METER INFO block. Two rows means a time-of-use meter, and your TARIFF code
              will read A-1b with a T on the end. Two rows changes everything below: you have no
              slabs and no threshold to stay under, and moving usage out of peak hours is worth real
              money.
            </span>
          </fieldset>

          {meterType === 'tou' && (
            <>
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
                  required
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
                  required
                />
              </label>

              <label className="wb-field">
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
                  Printed as MDI. It sets your fixed charge, which is billed on the greater of half
                  your sanctioned load and this figure. Leave it blank and we will assume half your
                  sanctioned load.
                </span>
              </label>
            </>
          )}

          <div className="wb-field">
            <span className="wb-label" style={{ marginBottom: '0.375rem' }}>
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
              Optional. Lets us work out how many units a day you can still use without crossing a
              boundary.
            </span>
          </div>

          <p className="wb-label" style={{ margin: '1.5rem 0 0.5rem' }}>
            <span>How many do you usually run at the same time?</span>
            <span className="ur">ایک وقت میں کتنے چلتے ہیں؟</span>
          </p>
          <p className="wb-hint" style={{ marginTop: 0 }}>
            If you have six fans but usually three are on, enter 3. Leave blank for none.
          </p>
          <ApplianceGroup items={SIMULTANEOUS} />

          <p className="wb-label" style={{ margin: '1.5rem 0 0.5rem' }}>
            <span>How many do you have?</span>
            <span className="ur">آپ کے پاس کتنے ہیں؟</span>
          </p>
          <p className="wb-hint" style={{ marginTop: 0 }}>
            These run whether you are thinking about them or not, so enter all of them.
          </p>
          <ApplianceGroup items={COUNTED} />
        </details>

        <SubmitButton />
      </form>

      {!state.ok && state.error && (
        <p className="wb-error" role="alert">
          {state.error}
        </p>
      )}

      {state.ok && <Results result={state} />}
    </>
  );
}
