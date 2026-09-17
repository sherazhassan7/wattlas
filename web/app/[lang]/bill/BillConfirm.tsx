'use client';

import { Check, FileText, RotateCcw } from 'lucide-react';

import type { Bill } from '@/lib/i18n/dictionaries/en/bill';

import ApplianceStep from './ApplianceStep';
import { OccupancyField, SolarField } from './BillFields';
import { CITIES } from './cities';
import type { DocumentResult } from './readDocument';

/**
 * What the bill said, and the handful of things it could not say.
 *
 * WHY THIS IS NOT THE STEPPER. Somebody who has just handed over their document
 * should not then be walked through eight questions, five of which we have
 * already answered from it. The stepper is right for a person typing from
 * scratch — one thing at a time, no wall — and wrong for a person checking work
 * that is already done, where the whole point is to see it all at once and fix
 * the one figure that came out wrong.
 *
 * So there are two ways through this page and they are shaped differently on
 * purpose: the guided stepper for the manual path, and this for the document
 * path. The two questions a bill can never answer are the same controls in both
 * (see BillFields), because the field names are the contract with the server
 * action and two copies of a form control is two chances for them to drift.
 *
 * NOTHING HERE IS COMPULSORY. Every field can be emptied and the answer still
 * comes, with the assumption named on the results. The reader is checking, not
 * being interrogated.
 */
export default function BillConfirm({
  doc,
  t,
  billMonth,
  monthlyUnits,
  city,
  presence,
  hasExisting,
  greenMeter,
  existingKwp,
  meterType,
  onUnits,
  onMonth,
  onCity,
  onPresence,
  onHasExisting,
  onGreenMeter,
  onKwp,
  onMeterType,
  onReread,
}: {
  doc: DocumentResult;
  t: Bill;
  billMonth: number;
  monthlyUnits: number | null;
  city: string;
  presence: number;
  hasExisting: boolean;
  greenMeter: boolean;
  existingKwp: number;
  meterType: 'standard' | 'tou';
  onUnits: (v: number | null) => void;
  onMonth: (v: number) => void;
  onCity: (v: string) => void;
  onPresence: (presence: number, occupancy: 'someone_home' | 'empty_daytime') => void;
  onHasExisting: (v: boolean) => void;
  onGreenMeter: (v: boolean) => void;
  onKwp: (v: number) => void;
  onMeterType: (v: 'standard' | 'tou') => void;
  onReread: () => void;
}) {
  const x = doc.reading.extraction;
  const isTou = meterType === 'tou';

  /** A figure the reader found, or a gap it left. Drives the tick or the dash. */
  const got = (v: unknown) => v !== null && v !== undefined && v !== '';

  return (
    <div className="wb-confirm">
      {/* --- what the document said ------------------------------------- */}
      <section className="wb-confirm__block">
        <header className="wb-confirm__head">
          <FileText size={17} strokeWidth={1.9} aria-hidden="true" />
          <h2>{t.confirm.readHead}</h2>
          <button type="button" className="wb-confirm__reread" onClick={onReread}>
            <RotateCcw size={13} strokeWidth={2} aria-hidden="true" />
            {t.intake.reread}
          </button>
        </header>
        <p className="wb-confirm__lede">{t.confirm.readLede}</p>

        <div className="wb-confirm__grid">
          <Row label={t.summary.units} ok={got(doc.reading.totalUnits)}>
            <input
              className="wb-input"
              name="monthlyUnits"
              type="number"
              inputMode="numeric"
              min={1}
              max={20000}
              defaultValue={doc.reading.totalUnits ?? ''}
              onChange={(e) => {
                const v = Number(e.target.value);
                onUnits(Number.isFinite(v) && v > 0 ? v : null);
              }}
            />
          </Row>

          <Row label={t.q.where.monthLabel} ok={got(x.billMonth)}>
            <select
              className="wb-select"
              name="billMonth"
              defaultValue={String(x.billMonth ?? billMonth)}
              onChange={(e) => onMonth(Number(e.target.value) || 1)}
            >
              {t.summary.months.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
          </Row>

          <Row label={t.q.where.cityLabel} ok={got(doc.reading.defaultCity)}>
            <select
              className="wb-select"
              name="city"
              defaultValue={doc.reading.defaultCity ?? city}
              onChange={(e) => onCity(e.target.value)}
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Row>

          <Row label={t.q.load.label} ok={got(x.sanctionedLoadKw)}>
            <input
              className="wb-input"
              name="sanctionedLoadKw"
              type="number"
              inputMode="decimal"
              step="0.1"
              min={0.5}
              placeholder="3"
              defaultValue={x.sanctionedLoadKw ?? ''}
            />
          </Row>

          <Row label={t.q.amount.label} ok={got(x.totalPayablePkr)}>
            <input
              className="wb-input"
              name="billAmountPkr"
              type="number"
              inputMode="numeric"
              min={0}
              defaultValue={x.totalPayablePkr ?? ''}
            />
          </Row>

          <Row label={t.confirm.meterLabel} ok={got(doc.reading.meterType)}>
            <select
              className="wb-select"
              name="meterType"
              defaultValue={doc.reading.meterType ?? 'standard'}
              onChange={(e) => onMeterType(e.target.value === 'tou' ? 'tou' : 'standard')}
            >
              <option value="standard">{t.confirm.meterOne}</option>
              <option value="tou">{t.confirm.meterTwo}</option>
            </select>
          </Row>

          {isTou && (
            <>
              <Row label={t.confirm.offPeak} ok={got(doc.reading.offPeakUnits)}>
                <input
                  className="wb-input"
                  name="offPeakUnits"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  defaultValue={doc.reading.offPeakUnits ?? ''}
                />
              </Row>
              <Row label={t.confirm.peak} ok={got(doc.reading.peakUnits)}>
                <input
                  className="wb-input"
                  name="peakUnits"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  defaultValue={doc.reading.peakUnits ?? ''}
                />
              </Row>
            </>
          )}
        </div>

        {/* The reader's own doubts, printed as it wrote them. A tariff code it
            could not square with the meter rows is worth one sentence here
            rather than a silently wrong answer at the end. */}
        {doc.reading.conflicts.length > 0 && (
          <ul className="wb-confirm__conflicts">
            {doc.reading.conflicts.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        )}

        {/* Only where it can apply. Above 200 units the question has exactly
            one answer, and a time-of-use household has no slabs to be on a rung
            of — the same rule the guided stepper follows. */}
        {!isTou && (monthlyUnits === null || monthlyUnits < 200) ? (
          <div className="wb-confirm__status">
            <p className="wb-confirm__q">{t.confirm.statusLabel}</p>
            <div className="wb-choice">
              <input type="radio" id="cf_unprot" name="status" value="unprotected" defaultChecked />
              <label htmlFor="cf_unprot">{t.confirm.statusUnprotected}</label>
              <input type="radio" id="cf_prot" name="status" value="protected" />
              <label htmlFor="cf_prot">{t.confirm.statusProtected}</label>
            </div>
            <p className="wb-confirm__hint">{t.confirm.statusHint}</p>
          </div>
        ) : (
          <input type="hidden" name="status" value="unprotected" />
        )}

        <input type="hidden" name="connectionPhase" value={doc.reading.connectionPhase} />
        {/* What the reader actually read, carried so the action can tell a
            figure off the bill from one the household typed or corrected. Only
            the document path emits it; the manual stepper never does, which is
            exactly right - nothing there was read off anything. */}
        {doc.reading.totalUnits !== null && (
          <input type="hidden" name="documentUnits" value={doc.reading.totalUnits} />
        )}
      </section>

      {/* --- what it could not say --------------------------------------- */}
      <section className="wb-confirm__block">
        <header className="wb-confirm__head">
          <h2>{t.confirm.askHead}</h2>
        </header>
        <p className="wb-confirm__lede">{t.confirm.askLede}</p>

        <p className="wb-confirm__q">{t.q.occupancy.question}</p>
        <OccupancyField t={t.q.occupancy} presence={presence} onChange={onPresence} />

        <p className="wb-confirm__q">{t.q.solar.question}</p>
        <SolarField
          t={t.q.solar}
          hasExisting={hasExisting}
          setHasExisting={onHasExisting}
          greenMeter={greenMeter}
          setGreenMeter={onGreenMeter}
          onKwp={onKwp}
        />
      </section>

      {/* --- the house --------------------------------------------------- */}
      <section className="wb-confirm__block">
        <header className="wb-confirm__head">
          <h2>{t.q.house.question}</h2>
        </header>
        <p className="wb-confirm__lede">{t.q.house.lede}</p>
        <ApplianceStep
          billMonth={billMonth}
          monthlyUnits={monthlyUnits}
          city={city}
          occupancy={presence >= 0.5 ? 'someone_home' : 'empty_daytime'}
          existingKwp={hasExisting ? existingKwp : 0}
          t={t.appliances}
        />
      </section>
    </div>
  );
}

/**
 * One read-back field.
 *
 * The tick is the whole point of the screen: it separates what the document
 * actually said from what it could not find, so a household knows which boxes
 * are worth checking and which are already theirs.
 */
function Row({
  label,
  ok,
  children,
}: {
  label: string;
  ok: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className={ok ? 'wb-confirm__row is-read' : 'wb-confirm__row'}>
      <span className="wb-confirm__label">
        {ok ? (
          <Check size={12} strokeWidth={3} aria-hidden="true" className="wb-confirm__tick" />
        ) : (
          <span className="wb-confirm__gap" aria-hidden="true" />
        )}
        {label}
      </span>
      {children}
    </label>
  );
}
