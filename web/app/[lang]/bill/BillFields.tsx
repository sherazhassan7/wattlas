'use client';

import type { Bill } from '@/lib/i18n/dictionaries/en/bill';

/**
 * The two questions a bill can never answer.
 *
 * Occupancy and solar are not printed on any DISCO's paper, so they are the
 * only things still worth asking a household that has just handed us their
 * document. They live here rather than inside BillForm because there are now
 * two ways through this page - the guided stepper for somebody typing, and the
 * one-page confirm screen for somebody who uploaded - and both have to ask
 * exactly these two things in exactly the same way. Two copies of a form
 * control is two chances for the field names to drift apart, and the field
 * names are the contract with the server action.
 */

/**
 * "How much of the day is someone home", as five points on a line.
 *
 * The value is the share of the daytime somebody is there. The engine blends
 * its two MEASURED load profiles by it; see `blendProfile` in
 * lib/solar/selfConsumption.ts for why five options do not mean five curves.
 */
export const PRESENCE = [
  { id: 'occ_always', value: 1, key: 'always' },
  { id: 'occ_mostly', value: 0.75, key: 'mostly' },
  { id: 'occ_half', value: 0.5, key: 'half' },
  { id: 'occ_rarely', value: 0.25, key: 'rarely' },
  { id: 'occ_never', value: 0, key: 'never' },
] as const;

export function OccupancyField({
  t,
  presence,
  onChange,
}: {
  t: Bill['q']['occupancy'];
  presence: number;
  onChange: (presence: number, occupancy: 'someone_home' | 'empty_daytime') => void;
}) {
  /* A dial, not a switch.
     Two buttons could not tell a house with a baby in it from one locked from
     eight to six, and those are different load curves. The five map onto a 0-1
     presence which the engine interpolates between its two MEASURED profiles -
     no third curve is invented. `occupancy` still submits alongside, so
     anything reading the old two-value field keeps working. */
  return (
    <fieldset className="wb-field" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className="wb-sr">{t.question}</legend>
      <div className="wb-choice wb-choice--stack">
        {PRESENCE.map(({ id, value, key }) => (
          <span key={id} className="wb-choice__pair">
            <input
              type="radio"
              id={id}
              name="daytimePresence"
              value={String(value)}
              defaultChecked={value === 1}
              onChange={() =>
                onChange(value, value >= 0.5 ? 'someone_home' : 'empty_daytime')
              }
            />
            <label htmlFor={id}>{t[key]}</label>
          </span>
        ))}
      </div>
      {/* The binary the rest of the engine still speaks, derived from
          the dial rather than asked a second time. */}
      <input
        type="hidden"
        name="occupancy"
        value={presence >= 0.5 ? 'someone_home' : 'empty_daytime'}
      />
      <span className="wb-hint">{t.hint}</span>
    </fieldset>
  );
}

export function SolarField({
  t,
  hasExisting,
  setHasExisting,
  greenMeter,
  setGreenMeter,
  onKwp,
}: {
  t: Bill['q']['solar'];
  hasExisting: boolean;
  setHasExisting: (v: boolean) => void;
  greenMeter: boolean;
  setGreenMeter: (v: boolean) => void;
  onKwp: (kwp: number) => void;
}) {
  return (
    <fieldset className="wb-field" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className="wb-sr">{t.question}</legend>
      <div className="wb-choice">
        <input
          type="radio"
          id="ex_no"
          name="hasExistingSystem"
          value="no"
          defaultChecked
          onChange={() => setHasExisting(false)}
        />
        <label htmlFor="ex_no">{t.no}</label>
        <input
          type="radio"
          id="ex_yes"
          name="hasExistingSystem"
          value="yes"
          onChange={() => setHasExisting(true)}
        />
        <label htmlFor="ex_yes">{t.yes}</label>
      </div>

      {hasExisting && (
        <div className="wb-nested">
          <label className="wb-field" style={{ margin: '0 0 0.875rem' }}>
            <span className="wb-label">
              <span>{t.sizeLabel}</span>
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
              onChange={(e) => {
                const v = Number(e.target.value);
                onKwp(Number.isFinite(v) && v > 0 ? v : 0);
              }}
            />
            <span className="wb-hint">{t.sizeHint}</span>
          </label>

          <div className="wb-field" style={{ margin: '0 0 0.875rem' }}>
            <span className="wb-label" style={{ marginBottom: '0.375rem' }}>
              <span>{t.meterLabel}</span>
            </span>
            {/* "Green meter" is what this is called in Pakistan and what
                everybody recognises; "net metered" is the regulator's
                word for the same thing and meant nothing to half the
                people reading it. */}
            <div className="wb-choice">
              <input
                type="radio"
                id="exp_grid"
                name="existingPath"
                value="grid_tied"
                defaultChecked
                onChange={() => setGreenMeter(true)}
              />
              <label htmlFor="exp_grid">{t.meterYes}</label>
              <input
                type="radio"
                id="exp_indep"
                name="existingPath"
                value="independent"
                onChange={() => setGreenMeter(false)}
              />
              <label htmlFor="exp_indep">{t.meterNo}</label>
            </div>
            <span className="wb-hint">{t.meterHint}</span>
          </div>

          {/* Only for a green meter, because without one neither
              question has an answer: there is no agreement, no buyback
              rate to be grandfathered on, and nothing exported to
              count. Asking anyway was asking about a contract they do
              not have. */}
          {greenMeter && (
            <>
              <label className="wb-field" style={{ margin: '0 0 0.875rem' }}>
                <span className="wb-label">
                  <span>{t.installedLabel}</span>
                </span>
                <input className="wb-input" name="existingAgreementDate" type="date" />
                <span className="wb-hint">{t.installedHint}</span>
              </label>

              <label className="wb-field" style={{ margin: 0 }}>
                <span className="wb-label">
                  <span>{t.exportLabel}</span>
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
                <span className="wb-hint">{t.exportHint}</span>
              </label>
            </>
          )}
        </div>
      )}
    </fieldset>
  );
}
