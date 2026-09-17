'use client';

import { useState } from 'react';

import { parseContext } from '@/lib/chat/context';
import type { HouseholdContext } from '@/lib/chat/context';
import type { Bill } from '@/lib/i18n/dictionaries/en/bill';

import { CITIES, cityLabel } from '../cities';
import { useLocale } from '@/lib/i18n/locale-context';

/**
 * Photograph a bill, read it, confirm it, hand back a context.
 *
 * Shared by the standalone `/bill/photo` page and by the attach control in the
 * chat composer, because they are the same three steps and the second one is
 * where the legal exposure lives. Two implementations would mean two chances to
 * get the confirmation screen wrong.
 *
 * THE IMAGE IS SENT EXACTLY ONCE, on the extraction call below, and is never
 * held afterwards: the base64 string is a local in `onPick` and goes out of
 * scope when it returns. It never reaches the chat route, which has no image
 * parameter at all. Attaching it to later turns would multiply the cost of a
 * conversation by the size of the picture.
 */

interface HistoryMonth {
  label: string;
  units: number;
}

interface Extraction {
  tariffCode: string | null;
  meterRegisters: { units: number }[];
  mdiKw: number | null;
  totalPayablePkr: number | null;
  sanctionedLoadKw: number | null;
  billMonth: number | null;
  disco: string | null;
  history: HistoryMonth[];
}

/** What the extraction MEANS, decided on the server in code rather than by the model. */
interface Reading {
  extraction: Extraction;
  connectionPhase: 'single' | 'three' | 'unknown';
  meterType: 'standard' | 'tou' | null;
  totalUnits: number | null;
  offPeakUnits: number | null;
  peakUnits: number | null;
  defaultCity: string | null;
  conflicts: string[];
  needsUser: boolean;
}

interface Suggestion {
  status: 'lifeline' | 'protected' | 'unprotected';
  monthsOverThreshold: number;
  monthsRead: number;
  explanation: string;
}

/**
 * Downscale and compress before upload.
 *
 * A phone camera writes four or five megabytes. Data costs your users money and
 * a bill is legible at a fraction of that, so the long edge is capped and the
 * result is re-encoded as JPEG. The resulting size is shown before anything is
 * sent, because someone paying per megabyte deserves to know what they are
 * about to spend.
 */
async function downscale(
  file: File,
  errImage: string,
): Promise<{ base64: string; bytes: number }> {
  const bitmap = await createImageBitmap(file);
  const longEdge = Math.max(bitmap.width, bitmap.height);
  const scale = longEdge > 1600 ? 1600 / longEdge : 1;
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(errImage);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();

  const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return { base64, bytes: Math.round((base64.length * 3) / 4) };
}

/** The four bytes every PDF starts with: "%PDF". */
function hasPdfHeader(bytes: Uint8Array): boolean {
  return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}

/**
 * Read a PDF as base64, untouched.
 *
 * No downscaling, because there is nothing to downscale: a DISCO's emailed bill
 * is text, and rasterising it to shrink it would throw away the very thing that
 * makes this path better than a photograph. So the size is checked instead of
 * reduced, and checked here rather than after the upload, so somebody on a
 * metered connection is told before they spend the megabytes.
 *
 * The header is verified too. A file renamed to .pdf otherwise travels all the
 * way to the model and comes back as a vague failure nobody can act on.
 */
const MAX_PDF_BYTES = 5 * 1024 * 1024;

async function readPdf(
  file: File,
  errNotPdf: string,
  errTooBig: string,
): Promise<{ base64: string; bytes: number }> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (!hasPdfHeader(bytes)) {
    throw new Error(errNotPdf);
  }
  if (bytes.length > MAX_PDF_BYTES) {
    throw new Error(errTooBig);
  }

  // Chunked, because spreading a multi-megabyte array into fromCharCode blows
  // the argument limit on every engine.
  let binary = '';
  const CHUNK = 0x2000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)));
  }
  return { base64: btoa(binary), bytes: bytes.length };
}

const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

export default function PhotoCapture({
  onConfirm,
  onCancel,
  t,
}: {
  onConfirm: (ctx: HouseholdContext) => void;
  onCancel?: () => void;
  t: Bill['upload'];
}) {
  const [busy, setBusy] = useState(false);
  const [size, setSize] = useState<number | null>(null);
  const [kind, setKind] = useState<'photo' | 'pdf'>('photo');
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);

  /* The fields the household confirms or fills. A bill prints most of these;
     city and daytime occupancy it cannot, so they are asked here rather than
     guessed. */
  const [status, setStatus] = useState<Suggestion['status']>('unprotected');
  /* Empty by default. An unselected dropdown the household must fill is honest;
     defaulting to Lahore would be quietly wrong for everyone outside Punjab. */
  const [city, setCity] = useState<string>('');
  const [occupancy, setOccupancy] = useState<'someone_home' | 'empty_daytime'>('someone_home');
  const [offPeak, setOffPeak] = useState('');
  const [peak, setPeak] = useState('');
  const lang = useLocale();
  const [units, setUnits] = useState('');
  const [load, setLoad] = useState('');
  const [month, setMonth] = useState('');
  const [meterType, setMeterType] = useState<'standard' | 'tou'>('standard');
  const [phase, setPhase] = useState<'single' | 'three' | 'unknown'>('unknown');

  async function onPick(file: File | undefined) {
    if (!file) return;
    setError(null);
    setReading(null);
    setBusy(true);
    try {
      /* Trust the extension as well as the reported type. Some Android file
         pickers hand over an empty `type` for a document, and a bill that
         arrives as application/octet-stream is still the bill. */
      const isPdf =
        file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
      setKind(isPdf ? 'pdf' : 'photo');

      const { base64, bytes } = isPdf
        ? await readPdf(file, t.errNotPdf, t.errTooBig)
        : await downscale(file, t.errImage);
      setSize(bytes);
      const res = await fetch('/api/bill/photo', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ base64, mediaType: isPdf ? 'application/pdf' : 'image/jpeg' }),
      });
      const data = await res.json();
      if (data?.error) {
        setError(String(data.error));
        return;
      }
      const r = data.reading as Reading;
      setReading(r);
      setSuggestion(data.suggestion);
      setStatus(data.suggestion?.status ?? 'unprotected');
      setUnits(r.totalUnits === null ? '' : String(r.totalUnits));
      setLoad(r.extraction.sanctionedLoadKw === null ? '' : String(r.extraction.sanctionedLoadKw));
      setMonth(r.extraction.billMonth === null ? '' : String(r.extraction.billMonth));
      setOffPeak(r.offPeakUnits === null ? '' : String(r.offPeakUnits));
      setPeak(r.peakUnits === null ? '' : String(r.peakUnits));
      setMeterType(r.meterType ?? 'standard');
      setPhase(r.connectionPhase);
      // A pre-selection, not an answer: several DISCOs cover more than one city
      // on this list, so the household's choice is the authority and this only
      // saves them scrolling.
      setCity(r.defaultCity ?? '');
    } catch (e) {
      setError(e instanceof Error ? e.message : t.errGeneric);
    } finally {
      setBusy(false);
    }
    // The base64 string went out of scope with this function. Nothing holds the
    // file, here or on the server.
  }

  const offPeakNum = Number(offPeak);
  const peakNum = Number(peak);
  const isTou = meterType === 'tou';
  const unitsNum = isTou ? offPeakNum + peakNum : Number(units);
  const loadNum = Number(load);
  const monthNum = Number(month);
  /* ONE REQUIREMENT, the same one the rest of the product has.
     This screen used to demand units, sanctioned load, the bill month AND a
     city before the button would light, which meant a household whose bill
     photographed badly could not get an answer at all. Everything except the
     units is now filled in from a named assumption and disclosed on the
     results - see ASSUMED in lib/chat/context.ts. */
  const ready = Number.isFinite(unitsNum) && unitsNum > 0;

  function confirm(r: Reading) {
    const x = r.extraction;
    /* A blank field leaves here as null, not as NaN or an empty string.
       Only the units are required now, so the other three can genuinely be
       missing - and `parseContext` is what decides what to assume in their
       place and records that it did. Passing NaN would have it silently
       assume WITHOUT recording, which is the one outcome worth avoiding: an
       assumption nobody is told about. */
    const load = Number.isFinite(loadNum) && loadNum > 0 ? loadNum : null;
    const month =
      Number.isInteger(monthNum) && monthNum >= 1 && monthNum <= 12 ? monthNum : null;
    /* Built loose and run through `parseContext`, rather than assembled as a
       finished context here. That function is the one place that knows what to
       assume for a missing field AND records that it assumed it, so routing
       through it is what makes the skip honest rather than silent. It returns
       null only when the units are missing, which `ready` has already ruled
       out - but it is checked, because a guess about that is how a null gets
       into the chat. */
    const parsed = parseContext({
      source: 'photo',
      capturedAt: new Date().toISOString(),
      assumed: [],
      household: {
        city: city === '' ? null : city,
        monthlyUnits: Math.round(unitsNum),
        status,
        sanctionedLoadKw: load,
        occupancy,
        connectionPhase: phase,
        meterType,
        ...(isTou
          ? {
              offPeakUnits: Math.round(offPeakNum),
              peakUnits: Math.round(peakNum),
              ...(x.mdiKw !== null ? { mdiKw: x.mdiKw } : {}),
            }
          : {}),
      },
      billMonth: month,
      billAmountPkr: x.totalPayablePkr,
      inventory: [],
      hasTouMeter: isTou,
      daysElapsed: null,
      ...(x.history.length
        ? { consumptionHistory: x.history.map((h) => ({ month: h.label, units: h.units })) }
        : {}),
    });
    if (parsed) onConfirm(parsed);
  }

  return (
    <div className="wb-photo">
      {/* BEFORE the upload control, not behind a link. Someone deciding whether
          to hand over a photograph of their bill needs the facts at the moment
          of the decision, not after it. */}
      <section className="wb-card wb-privacy">
        <h2 className="wb-label">{t.beforeHead}</h2>
        <ul className="wb-privacy__list">
          <li>{t.before1}</li>
          <li>{t.before2}</li>
          <li>{t.before3}</li>
          <li>{t.before4}</li>
          <li>{t.before5}</li>
          <li>{t.before6}</li>
          <li>{t.before7}</li>
        </ul>
      </section>

      {!reading && (
        <section className="wb-card">
          <label className="wb-label" htmlFor="wb-photo-input">
            {t.fileLabel}
          </label>
          {/* No `capture` attribute.
              It used to say capture="environment", which opens the camera
              directly on most phones and never shows the file picker - so the
              PDF the DISCO emailed was unreachable on the device most people
              read their email on. Dropping it gives the normal picker, which
              still offers the camera. */}
          <input
            id="wb-photo-input"
            className="wb-input"
            type="file"
            accept="application/pdf,.pdf,image/*"
            disabled={busy}
            onChange={(e) => onPick(e.target.files?.[0])}
          />
          <p className="wb-hint">{t.hintPdf}</p>
          <p className="wb-hint">{t.hintPhoto}</p>
          {size !== null && (
            <p className="wb-hint">
              {t.sent.replace('{size}', kb(size))}
              {kind === 'photo' ? t.sentCompressed : t.sentAsIs}
            </p>
          )}
          {busy && <p className="wb-hint">{t.readingIt}</p>}
          {error && <p className="wb-error">{error}</p>}
          {onCancel && (
            <button type="button" className="wb-chat__attach" onClick={onCancel}>
              {t.cancel}
            </button>
          )}
        </section>
      )}

      {reading && (
        <section className="wb-card">
          <h2 className="wb-label">{t.reviewHead}</h2>
          <p className="wb-hint">
            {t.reviewLede.replace('{kind}', kind === 'pdf' ? t.reviewPdf : t.reviewPhoto)}
          </p>

          {/* Anything the bill did not settle, or settled two ways at once.
              Surfaced as a question rather than resolved: only the household can
              see the paper. */}
          {reading.conflicts.length > 0 && (
            <div className="wb-correction">
              {reading.conflicts.map((c, i) => (
                <p key={i}>{c}</p>
              ))}
            </div>
          )}

          <label className="wb-field">
            <span className="wb-label">{t.meterRows}</span>
            <select
              className="wb-select"
              value={meterType}
              onChange={(e) => setMeterType(e.target.value as 'standard' | 'tou')}
            >
              <option value="standard">{t.meterOne}</option>
              <option value="tou">{t.meterTwo}</option>
            </select>
            <span className="wb-hint">
              {reading.extraction.tariffCode
                ? t.tariffRead.replace('{code}', reading.extraction.tariffCode)
                : t.tariffUnread}{' '}
              {isTou ? t.touNote : ''}
            </span>
          </label>

          {isTou ? (
            <>
              <label className="wb-field">
                <span className="wb-label">{t.offPeakLabel}</span>
                <input
                  className="wb-input"
                  type="number"
                  inputMode="numeric"
                  value={offPeak}
                  onChange={(e) => setOffPeak(e.target.value)}
                />
              </label>
              <label className="wb-field">
                <span className="wb-label">{t.peakLabel}</span>
                <input
                  className="wb-input"
                  type="number"
                  inputMode="numeric"
                  value={peak}
                  onChange={(e) => setPeak(e.target.value)}
                />
              </label>
              <p className="wb-hint">
                {t.touTotal.replace(
                  '{units}',
                  String(Number.isFinite(unitsNum) ? Math.round(unitsNum) : 0),
                )}
              </p>
            </>
          ) : (
            <label className="wb-field">
              <span className="wb-label">{t.unitsLabel}</span>
              <input
                className="wb-input"
                type="number"
                inputMode="numeric"
                value={units}
                onChange={(e) => setUnits(e.target.value)}
              />
            </label>
          )}

          <label className="wb-field">
            <span className="wb-label">{t.loadLabel}</span>
            <input
              className="wb-input"
              type="number"
              inputMode="decimal"
              step="0.5"
              value={load}
              onChange={(e) => setLoad(e.target.value)}
            />
          </label>

          <label className="wb-field">
            <span className="wb-label">{t.connectionLabel}</span>
            <select
              className="wb-select"
              value={phase}
              onChange={(e) => setPhase(e.target.value as 'single' | 'three' | 'unknown')}
            >
              <option value="single">{t.phaseSingle}</option>
              <option value="three">{t.phaseThree}</option>
              <option value="unknown">{t.phaseUnknown}</option>
            </select>
          </label>

          <label className="wb-field">
            <span className="wb-label">{t.monthLabel}</span>
            <select className="wb-select" value={month} onChange={(e) => setMonth(e.target.value)}>
              <option value="">Choose…</option>
              {t.months.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
          </label>

          {/* A bill names its distribution company, not a city, and several
              companies cover more than one city on this list. So the DISCO only
              pre-selects; the household's choice is the authority. */}
          <label className="wb-field">
            <span className="wb-label">{t.cityLabel}</span>
            <select className="wb-select" value={city} onChange={(e) => setCity(e.target.value)}>
              <option value="">Choose…</option>
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {cityLabel(c, lang)}
                </option>
              ))}
            </select>
            <span className="wb-hint">
              {reading.defaultCity
                ? t.citySuggested
                    .replace('{disco}', reading.extraction.disco ?? t.yourDisco)
                    .replace('{city}', cityLabel(reading.defaultCity, lang))
                : t.cityUnknown}
            </span>
          </label>

          <label className="wb-field">
            <span className="wb-label">{t.occupancyLabel}</span>
            <select
              className="wb-select"
              value={occupancy}
              onChange={(e) => setOccupancy(e.target.value as 'someone_home' | 'empty_daytime')}
            >
              <option value="someone_home">{t.occupancyYes}</option>
              <option value="empty_daytime">{t.occupancyNo}</option>
            </select>
          </label>

          <dl className="wb-readout">
            <div className="wb-readout__row">
              <dt>{t.totalPayable}</dt>
              <dd>
                {reading.extraction.totalPayablePkr === null
                  ? t.couldNotRead
                  : `Rs ${Math.round(reading.extraction.totalPayablePkr).toLocaleString('en-PK')}`}
              </dd>
            </div>
            <div className="wb-readout__row">
              <dt>{t.tariffCode}</dt>
              <dd>{reading.extraction.tariffCode ?? t.couldNotRead}</dd>
            </div>
            {isTou && (
              <div className="wb-readout__row">
                <dt>{t.mdi}</dt>
                <dd>
                  {reading.extraction.mdiKw === null ? t.couldNotRead : `${reading.extraction.mdiKw} kW`}
                </dd>
              </div>
            )}
            <div className="wb-readout__row">
              <dt>{t.disco}</dt>
              <dd>{reading.extraction.disco ?? t.couldNotRead}</dd>
            </div>
          </dl>

          {reading.extraction.history.length > 0 && (
            <>
              <h3 className="wb-label">{t.historyHead}</h3>
              <ul className="wb-history">
                {reading.extraction.history.map((h, i) => (
                  <li key={`${h.label}-${i}`} className="wb-history__row">
                    <span className="wb-history__month">{h.label}</span>
                    <span className="wb-history__units">{h.units}</span>
                  </li>
                ))}
              </ul>
            </>
          )}

          {suggestion && !isTou && (
            <div className="wb-correction">
              <p>{suggestion.explanation}</p>
              <label className="wb-label" htmlFor="wb-photo-status">
                {t.statusLabel}
              </label>
              <select
                id="wb-photo-status"
                className="wb-select"
                value={status}
                onChange={(e) => setStatus(e.target.value as Suggestion['status'])}
              >
                <option value="protected">{t.statusProtected}</option>
                <option value="unprotected">{t.statusUnprotected}</option>
                <option value="lifeline">{t.statusLifeline}</option>
              </select>
              <p className="wb-hint">
                {t.statusHint}
              </p>
            </div>
          )}

          {isTou && (
            <p className="wb-hint">
              {t.touNoStatus}
            </p>
          )}

          <p className="wb-hint">
            {t.discarded.replace('{kind}', kind === 'pdf' ? t.reviewPdf : t.reviewPhoto)}
          </p>

          <button
            type="button"
            className="wb-submit"
            disabled={!ready}
            onClick={() => confirm(reading)}
          >
            {t.useFigures}
          </button>
          {!ready && (
            <p className="wb-hint">
              {t.needUnits}
            </p>
          )}
          {onCancel && (
            <button type="button" className="wb-chat__attach" onClick={onCancel}>
              {t.cancel}
            </button>
          )}
        </section>
      )}
    </div>
  );
}
