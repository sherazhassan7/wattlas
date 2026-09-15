'use client';

import { useMemo, useState } from 'react';
import { Check, Minus, Plus, X } from 'lucide-react';

import appliancesJson from '@/data/appliance-wattages.json';
import resourceJson from '@/data/solar-resource.json';
import shapesJson from '@/data/household-load-shape.json';
import { monthlyKwh, seasonFactor } from '@/lib/bill/appliances';
import { trueConsumptionFromMeter } from '@/lib/solar/existingOffset';
import { toCityResource, toLoadShapes } from '@/lib/solar/loadSolarData';
import type { DaytimeOccupancy } from '@/lib/solar/types';
import { useLocale } from '@/lib/i18n/locale-context';
import type { Bill } from '@/lib/i18n/dictionaries/en/bill';

/**
 * What is in the house, asked the way someone would actually describe it.
 *
 * WHAT THIS REPLACES, and why it had to go.
 *
 * Two steps of bare number boxes: twelve rows under "what runs at once" and six
 * under "what do you own". Eighteen near-identical inputs, three of them ceiling
 * fans and six of them air conditioners, presented as if they were eighteen
 * unrelated appliances. Nobody owns "a 1.5 ton inverter air conditioner" and "a
 * 1.5 ton air conditioner" as separate concepts - they own an air conditioner,
 * and its size and kind are properties of it. The form was asking the reader to
 * flatten their own house into our data model before they could answer.
 *
 * It was also silent. You typed eighteen numbers, pressed Next, and found out at
 * the very end whether any of it added up. If the list explained a third of the
 * bill there was nothing on screen to say so.
 *
 * THREE THINGS THIS DOES INSTEAD
 *
 * 1. Pick, then configure. Nothing is on screen but a row of things you might
 *    own. Tapping one opens it, and only then does it ask how many, for how
 *    long, and which kind. An empty form is a short form.
 *
 * 2. One row per appliance, variants underneath. Air conditioner once, with
 *    size and type as two selects; ceiling fan once, with the three efficiency
 *    classes as one; lights once. The variant maps back to the same engine id
 *    it always did, so nothing downstream knows this changed.
 *
 * 3. It answers back. Every card shows what that appliance costs in units, and
 *    the meter at the top shows the whole list against the bill. That figure is
 *    the point: a household that has entered 40 per cent of their own bill can
 *    SEE that something is missing, which is the one thing the old form could
 *    never tell them until it was too late to act on.
 *
 * The meter is computed with the engine's own `monthlyKwh` and `seasonFactor`,
 * imported rather than reimplemented. A second copy of that arithmetic in the
 * browser would drift from the server's within a month, and then the number
 * someone watched while filling the form would stop matching the number they
 * got at the end of it.
 */

type Axis = {
  readonly key: string;
  readonly label: string;
  readonly labelUr: string;
  readonly options: readonly string[];
  /** Same order and length as `options`; a test in the engine suite enforces it. */
  readonly optionsUr: readonly string[];
  readonly default: string;
  readonly help?: string;
  readonly helpUr?: string;
};

type Variant = { readonly id: string } & Record<string, string>;

type Heating = {
  readonly label: string;
  readonly labelUr: string;
  readonly hint: string;
  readonly hintUr: string;
  readonly suffix: string;
  readonly hoursLabel: string;
  readonly hoursLabelUr: string;
};

type Family = {
  readonly id: string;
  readonly label: string;
  readonly labelUr: string;
  readonly group: string;
  readonly blurb?: string;
  readonly blurbUr?: string;
  readonly usageModel: 'simultaneous' | 'count';
  readonly countLabel: string;
  readonly countLabelUr: string;
  readonly countHint?: string;
  readonly countHintUr?: string;
  readonly axes: readonly Axis[];
  readonly variants: readonly Variant[];
  readonly hoursEditable?: boolean;
  readonly hoursLabel?: string;
  readonly hoursLabelUr?: string;
  readonly hoursMax?: number;
  readonly heating?: Heating;
  readonly nameplate?: boolean;
};

type Spec = {
  readonly id: string;
  readonly label: string;
  readonly labelUr: string;
  readonly watts: number;
  readonly typicalHoursPerDay: number;
  readonly season: 'summer' | 'winter' | 'all';
};

const FAMILIES = appliancesJson.families as unknown as readonly Family[];
const SPECS = appliancesJson.appliances as unknown as readonly Spec[];
const SPEC_BY_ID = new Map(SPECS.map((s) => [s.id, s]));

/** Group order, coldest-hardest-hitting first. Headings come from the dictionary. */
const GROUPS = ['cooling', 'heat', 'kitchen', 'utility', 'living'] as const;
type Group = (typeof GROUPS)[number];

interface Entry {
  /** Chosen option per axis key. Empty for single-variant families. */
  readonly axis: Record<string, string>;
  readonly count: number;
  readonly hours: number;
  readonly heating: boolean;
  readonly heatingHours: number;
  /** Raw, because an in-progress "1" must not be read as 1 watt. */
  readonly watts: string;
}

/** The variant whose tags all match the current axis selection. */
function resolveVariant(family: Family, axis: Record<string, string>): Variant | null {
  if (family.axes.length === 0) return family.variants[0] ?? null;
  return (
    family.variants.find((v) => family.axes.every((a) => v[a.key] === axis[a.key])) ?? null
  );
}

function freshEntry(family: Family): Entry {
  const axis: Record<string, string> = {};
  for (const a of family.axes) axis[a.key] = a.default;
  const variant = resolveVariant(family, axis);
  const spec = variant ? SPEC_BY_ID.get(variant.id) : undefined;
  const heatSpec = variant && family.heating
    ? SPEC_BY_ID.get(variant.id + family.heating.suffix)
    : undefined;
  return {
    axis,
    count: 1,
    hours: spec?.typicalHoursPerDay ?? 1,
    heating: false,
    heatingHours: heatSpec?.typicalHoursPerDay ?? 4,
    watts: '',
  };
}

/** A nameplate reading only overrides the assumption when it is plausible. */
function usableWatts(raw: string): number | null {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 100 && n <= 6000 ? n : null;
}

/** Units a month for one configured row, seasonally weighted for this bill. */
function rowKwh(spec: Spec | undefined, count: number, hours: number, watts: number | null,
  billMonth: number): number {
  if (!spec || count <= 0) return 0;
  return monthlyKwh(watts ?? spec.watts, hours, count) * seasonFactor(spec.season, billMonth);
}

/**
 * One configured appliance. A family may have several.
 *
 * THIS IS WHY THE STATE IS A LIST AND NOT A MAP KEYED BY FAMILY.
 *
 * It was a map, and that quietly made the form unable to describe an ordinary
 * house. A home with a 1.5 ton inverter in the bedroom and a 1 ton
 * non-inverter in the lounge could enter exactly one of them, and the same was
 * true of a house with four old fans and two DC ones, or a mix of LED bulbs and
 * old tube lights - which is most houses. Collapsing the variants onto one row
 * per family was the right fix for the wall of eighteen number boxes and the
 * wrong data model for the thing being described.
 */
interface Row extends Entry {
  readonly rowId: string;
  readonly familyId: string;
}

let rowSeq = 0;

const SHAPES = toLoadShapes(shapesJson);

export default function ApplianceStep({
  billMonth,
  monthlyUnits,
  city,
  occupancy,
  existingKwp,
  t,
}: {
  billMonth: number;
  /** Their own metered units, for the coverage meter. Null until they type it. */
  monthlyUnits: number | null;
  city: string;
  occupancy: DaytimeOccupancy;
  /** Size of the system they already have, or 0. Drives the solar offset. */
  existingKwp: number;
  t: Bill['appliances'];
}) {
  const lang = useLocale();
  const ur = lang === 'ur';
  const [rows, setRows] = useState<Row[]>([]);

  const nameOf = (f: Family) => (ur ? f.labelUr : f.label);
  const familyOf = (id: string) => FAMILIES.find((f) => f.id === id);

  /** What this row resolves to in the engine, and what it costs a month. */
  const resolved = useMemo(
    () =>
      rows.map((row) => {
        const family = familyOf(row.familyId);
        const variant = family ? resolveVariant(family, row.axis) : null;
        const watts = usableWatts(row.watts);
        const spec = variant ? SPEC_BY_ID.get(variant.id) : undefined;
        const heatSpec =
          variant && family?.heating && row.heating
            ? SPEC_BY_ID.get(variant.id + family.heating.suffix)
            : undefined;
        const kwh =
          rowKwh(spec, row.count, row.hours, watts, billMonth) +
          (heatSpec ? rowKwh(heatSpec, row.count, row.heatingHours, watts, billMonth) : 0);
        return { row, family, variant, watts, heatSpec, kwh };
      }),
    [rows, billMonth],
  );

  const total = resolved.reduce((sum, r) => sum + r.kwh, 0);

  /* What their own panels take off the meter, so the list is measured against
     what they USED rather than what they were billed for.

     Without this a household with a 5 kW system and a 600-unit bill enters an
     appliance list worth 1,200 units and is told they are at 200 per cent and
     something is wrong. Nothing is wrong: the roof served the other 600, which
     is the entire reason they bought it. The overlap of load and generation is
     computed by the same function the solar advice uses, so the meter on this
     screen and the answer at the end cannot disagree. */
  const solar = useMemo(() => {
    if (!(existingKwp > 0) || !monthlyUnits || monthlyUnits <= 0) return null;
    try {
      /* Solved from the METER, not from the running appliance total. Deriving
         it from the list would make the bar move every time a row was added -
         the target sliding away as you fill the form in - and would make the
         size of someone's solar array depend on how much of the form they had
         got through. */
      return trueConsumptionFromMeter({
        meteredUnits: monthlyUnits,
        kwp: existingKwp,
        occupancy,
        billMonth,
        resource: toCityResource(resourceJson, city),
        shapes: SHAPES,
      });
    } catch {
      // An unmapped city. Better a meter with no solar line than no meter.
      return null;
    }
  }, [existingKwp, monthlyUnits, occupancy, billMonth, city]);

  /* The denominator. Metered units plus whatever the roof supplied is what the
     household actually used, and that is what the list should add up to. */
  const usedUnits =
    monthlyUnits && monthlyUnits > 0 ? monthlyUnits + (solar?.selfConsumedKwh ?? 0) : null;
  const pct = usedUnits ? (total / usedUnits) * 100 : null;

  /* How many rows a family already has, so the chip can say so. Tapping a chip
     that is already in use adds ANOTHER of that appliance rather than being
     ignored, which is the whole point of the list. */
  const countByFamily = new Map<string, number>();
  for (const row of rows) {
    countByFamily.set(row.familyId, (countByFamily.get(row.familyId) ?? 0) + 1);
  }

  function add(family: Family) {
    setRows((r) => [
      ...r,
      { ...freshEntry(family), rowId: `r${++rowSeq}`, familyId: family.id },
    ]);
  }
  function remove(rowId: string) {
    setRows((r) => r.filter((x) => x.rowId !== rowId));
  }
  function patch(rowId: string, change: Partial<Entry>) {
    setRows((r) => r.map((x) => (x.rowId === rowId ? { ...x, ...change } : x)));
  }

  return (
    <div className="wb-app2">
      <CoverageMeter
        total={total}
        units={monthlyUnits}
        usedUnits={usedUnits}
        solarKwh={solar ? Math.round(solar.selfConsumedKwh) : 0}
        pct={pct}
        added={rows.length}
        t={t}
      />

      {/* The picker. Grouped, because fifteen chips in one heap is the wall
          this rebuild exists to remove. Nothing is ever removed from it: a
          second air conditioner is a second tap on the same chip. */}
      <div className="wb-app2__picker">
        {GROUPS.map((g) => {
          const inGroup = FAMILIES.filter((f) => f.group === g);
          if (inGroup.length === 0) return null;
          return (
            <div key={g} className="wb-app2__group">
              <p className="wb-app2__grouphead">{t.groups[g as Group]}</p>
              <div className="wb-app2__chips">
                {inGroup.map((f) => {
                  const have = countByFamily.get(f.id) ?? 0;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      className={have > 0 ? 'wb-app2__chip is-added' : 'wb-app2__chip'}
                      onClick={() => add(f)}
                    >
                      <Plus size={13} strokeWidth={2.4} aria-hidden="true" />
                      {nameOf(f)}
                      {have > 0 && <span className="wb-app2__chipcount">{have}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {rows.length > 0 && (
        <div className="wb-app2__added">
          <p className="wb-app2__addedhead">{t.addedHead}</p>
          {resolved.map(({ row, family, kwh }) =>
            family ? (
              <FamilyCard
                key={row.rowId}
                family={family}
                entry={row}
                kwh={kwh}
                name={nameOf(family)}
                ur={ur}
                billMonth={billMonth}
                t={t}
                onChange={(c) => patch(row.rowId, c)}
                onRemove={() => remove(row.rowId)}
              />
            ) : null,
          )}
        </div>
      )}

      {/* What gets submitted.

          Indexed by ROW rather than named after the appliance. Two rows can
          legitimately resolve to the same engine id - two 1.5 ton inverters
          running different hours in different rooms - and under the old
          `appliance_<id>` scheme the second one silently overwrote the first,
          because FormData.get returns only the first value for a name. The
          engine has never minded two entries for one id; only the round trip
          through the form did. */}
      <div hidden>
        {resolved.flatMap(({ row, family, variant, watts, heatSpec }, i) => {
          if (!family || !variant || row.count <= 0) return [];
          const fields = [
            <Field key={`${row.rowId}-c`} i={i * 2} id={variant.id} count={row.count}
              hours={row.hours} watts={watts} />,
          ];
          if (heatSpec) {
            fields.push(
              <Field key={`${row.rowId}-h`} i={i * 2 + 1} id={heatSpec.id} count={row.count}
                hours={row.heatingHours} watts={watts} />,
            );
          }
          return fields;
        })}
      </div>
    </div>
  );
}

/** One inventory row, as the four fields the server action reads back. */
function Field({
  i,
  id,
  count,
  hours,
  watts,
}: {
  i: number;
  id: string;
  count: number;
  hours: number;
  watts: number | null;
}) {
  return (
    <>
      <input type="hidden" name={`appliance_${i}_id`} value={id} />
      <input type="hidden" name={`appliance_${i}_count`} value={count} />
      <input type="hidden" name={`appliance_${i}_hours`} value={hours} />
      {watts !== null && <input type="hidden" name={`appliance_${i}_watts`} value={watts} />}
    </>
  );
}

/* -------------------------------------------------------------------------- */

/**
 * How much of the bill the list explains.
 *
 * The single most useful thing on this screen, and the thing the old form could
 * not do at all. A household at 40 per cent has forgotten something big; a
 * household at 180 per cent has said everything runs all day when it does not.
 * Both are recoverable while the form is still open, and neither was visible
 * until the results page.
 *
 * No bar without their units - a percentage of an unknown is not a number.
 */
function CoverageMeter({
  total,
  units,
  usedUnits,
  solarKwh,
  pct,
  added,
  t,
}: {
  total: number;
  /** What the meter recorded. */
  units: number | null;
  /** Metered units plus the solar offset: what they actually used. */
  usedUnits: number | null;
  /** What their own panels supplied. Zero without solar. */
  solarKwh: number;
  pct: number | null;
  added: number;
  t: Bill['appliances'];
}) {
  const rounded = Math.round(total);
  if (added === 0) {
    return (
      <div className="wb-app2__meter is-empty">
        <p className="wb-app2__meterlede">{t.meterEmpty}</p>
      </div>
    );
  }

  const state = pct === null ? 'unknown' : pct < 60 ? 'low' : pct > 120 ? 'high' : 'good';
  const note =
    state === 'unknown' ? t.meterNoUnits
    : state === 'low' ? t.meterLow
    : state === 'high' ? t.meterHigh
    : t.meterGood;

  return (
    <div className={`wb-app2__meter is-${state}`}>
      <p className="wb-app2__meterfig">
        <span className="wb-app2__meterunits">{rounded.toLocaleString('en-PK')}</span>
        <span className="wb-app2__meterlabel">
          {usedUnits
            ? t.meterOf.replace('{units}', Math.round(usedUnits).toLocaleString('en-PK'))
            : t.meterBare}
        </span>
        {pct !== null && <span className="wb-app2__meterpct">{Math.round(pct)}%</span>}
      </p>
      {pct !== null && (
        <div className="wb-app2__bar" role="presentation">
          <span className="wb-app2__barfill" style={{ width: `${Math.min(100, pct)}%` }} />
        </div>
      )}
      {/* Said before the coverage note, because without it the household reads
          "1,200 of your 600 units" and concludes the tool is broken. The gap IS
          their solar, and it is the reason they bought it. */}
      {solarKwh > 0 && units !== null && (
        <p className="wb-app2__meterlede wb-app2__metersolar">
          {t.meterSolar
            .replace('{solar}', solarKwh.toLocaleString('en-PK'))
            .replace('{grid}', units.toLocaleString('en-PK'))}
        </p>
      )}
      <p className="wb-app2__meterlede">{note}</p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */

function FamilyCard({
  family,
  entry,
  kwh,
  name,
  ur,
  billMonth,
  t,
  onChange,
  onRemove,
}: {
  family: Family;
  entry: Entry;
  kwh: number;
  name: string;
  /* Family strings live in the data file beside the wattages rather than in the
     dictionary, because a family IS its labels plus its variants and splitting
     them across two files is how one gets added without the other. The Urdu
     twins sit next to them and a test fails the build if any is missing. */
  ur: boolean;
  billMonth: number;
  t: Bill['appliances'];
  onChange: (change: Partial<Entry>) => void;
  onRemove: () => void;
}) {
  const variant = resolveVariant(family, entry.axis);
  const spec = variant ? SPEC_BY_ID.get(variant.id) : undefined;
  const hoursMax = family.hoursMax ?? 24;

  /* Changing the size of an air conditioner should move the hours with it if
     the reader has not touched them, but must not overwrite an hours figure
     they set themselves. Tracked by comparing against the outgoing spec's own
     typical figure: equal means untouched. */
  function setAxis(key: string, value: string) {
    const nextAxis = { ...entry.axis, [key]: value };
    const nextVariant = resolveVariant(family, nextAxis);
    const nextSpec = nextVariant ? SPEC_BY_ID.get(nextVariant.id) : undefined;
    const untouched = spec !== undefined && entry.hours === spec.typicalHoursPerDay;
    onChange({
      axis: nextAxis,
      ...(untouched && nextSpec ? { hours: nextSpec.typicalHoursPerDay } : {}),
    });
  }

  return (
    <div className="wb-app2__card">
      <div className="wb-app2__cardhead">
        <span className="wb-app2__cardname">
          {name}
          {/* Which one this is, now that a family can have several cards. Two
              air conditioners otherwise sit under identical headings and the
              only way to tell them apart is to read the buttons inside. */}
          {family.axes.length > 0 && (
            <span className="wb-app2__cardvariant">
              {family.axes
                .map((a) => {
                  const i = a.options.indexOf(entry.axis[a.key] ?? '');
                  return ur && i >= 0 ? (a.optionsUr[i] ?? entry.axis[a.key]) : entry.axis[a.key];
                })
                .filter(Boolean)
                .join(' \u00b7 ')}
            </span>
          )}
        </span>
        <span className="wb-app2__cardkwh">
          {t.rowUnits.replace('{n}', Math.round(kwh).toLocaleString('en-PK'))}
        </span>
        <button
          type="button"
          className="wb-app2__remove"
          onClick={onRemove}
          aria-label={t.remove.replace('{name}', name)}
        >
          <X size={14} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>

      {family.axes.map((axis) => (
        <div key={axis.key} className="wb-app2__axis">
          <span className="wb-app2__axislabel">{ur ? axis.labelUr : axis.label}</span>
          <div className="wb-app2__opts">
            {axis.options.map((opt, i) => (
              <button
                key={opt}
                type="button"
                className={
                  entry.axis[axis.key] === opt
                    ? 'wb-app2__opt is-on'
                    : 'wb-app2__opt'
                }
                onClick={() => setAxis(axis.key, opt)}
              >
                {entry.axis[axis.key] === opt && (
                  <Check size={12} strokeWidth={3} aria-hidden="true" />
                )}
                {/* The VALUE stays the English option, which is what resolves to
                    a variant id. Only the label is translated. */}
                {ur ? (axis.optionsUr[i] ?? opt) : opt}
              </button>
            ))}
          </div>
          {axis.help && (
            <p className="wb-app2__help">{ur ? (axis.helpUr ?? axis.help) : axis.help}</p>
          )}
        </div>
      ))}

      <Stepper
        label={ur ? family.countLabelUr : family.countLabel}
        hint={ur ? family.countHintUr : family.countHint}
        value={entry.count}
        min={1}
        max={30}
        onChange={(count) => onChange({ count })}
      />

      {family.hoursEditable && (
        <Stepper
          label={(ur ? family.hoursLabelUr : family.hoursLabel) ?? t.hoursFallback}
          value={entry.hours}
          min={0}
          max={hoursMax}
          step={hoursMax <= 8 ? 0.5 : 1}
          suffix={t.hoursSuffix}
          onChange={(hours) => onChange({ hours })}
        />
      )}

      {family.heating && (
        <div className="wb-app2__heat">
          <label className="wb-app2__toggle">
            <input
              type="checkbox"
              checked={entry.heating}
              onChange={(e) => onChange({ heating: e.target.checked })}
            />
            <span>{ur ? family.heating.labelUr : family.heating.label}</span>
          </label>
          <p className="wb-app2__help">{ur ? family.heating.hintUr : family.heating.hint}</p>
          {entry.heating && (
            <>
              <Stepper
                label={ur ? family.heating.hoursLabelUr : family.heating.hoursLabel}
                value={entry.heatingHours}
                min={0}
                max={24}
                suffix={t.hoursSuffix}
                onChange={(heatingHours) => onChange({ heatingHours })}
              />
              {/* Ticking this on a June bill changes the figure by nothing,
                  because heating is a winter load and this is a summer bill.
                  That is correct and it looks broken, so it is said out loud
                  rather than left as a control that appears to do nothing. */}
              {seasonFactor('winter', billMonth) === 0 && (
                <p className="wb-app2__help">{t.heatOutOfSeason}</p>
              )}
            </>
          )}
        </div>
      )}

      {family.nameplate && (
        <label className="wb-app2__plate">
          <span className="wb-app2__axislabel">
            {t.nameplateLabel}
            <span className="wb-app2__opt-note">{t.optional}</span>
          </span>
          <input
            className="wb-input wb-app2__plateinput"
            type="number"
            inputMode="numeric"
            min={100}
            max={6000}
            placeholder={spec ? String(spec.watts) : '—'}
            value={entry.watts}
            onChange={(e) => onChange({ watts: e.target.value })}
          />
          <span className="wb-hint">{t.nameplateHint}</span>
        </label>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */

/**
 * A number you press rather than type.
 *
 * Every figure on this screen is small, and on a phone a stepper is one tap
 * where a number field is a keyboard, a mistyped digit and a dismissal. The
 * input stays, so a household with nine fans is not tapping nine times.
 *
 * TWO THINGS THIS HAD WRONG, both of which stopped the form dead.
 *
 * It carried `step={0.5}` on short-running appliances, and three of the
 * defaults in the data file are 0.3, 0.5 and 0.7 - a microwave, an iron, a
 * washing machine. An input whose value is 0.7 with a step of 0.5 is INVALID by
 * the browser's own reckoning, and `goNext` in BillForm refuses to advance past
 * a step containing an invalid field. So the appliance list opened with its own
 * default values and would not let anyone leave. `step="any"` is the fix: the
 * buttons still move in useful increments, but no typed value is refused.
 *
 * And it rendered through `toFixed(1)`, which fought anyone typing. Entering
 * "1.75" rewrote itself to "1.8" mid-keystroke, and "0." could not be typed at
 * all because it parses to 0 and came back as "0". The raw keystrokes are now
 * held as a string until the field is left, and only the committed value is a
 * number.
 */
function Stepper({
  label,
  hint,
  value,
  min,
  max,
  step = 1,
  suffix,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (v: number) => void;
}) {
  /* Null means "not being edited": show the real value. A string means the
     reader is part-way through typing one and it is theirs until they leave. */
  const [draft, setDraft] = useState<string | null>(null);

  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  /* One decimal place, and only to kill float noise: 0.7 + 0.5 is
     1.2000000000000002 in binary floating point, and that is what would be
     submitted and displayed without this. */
  const tidy = (v: number) => Math.round(v * 10) / 10;

  const commit = (raw: string) => {
    setDraft(null);
    const n = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(n)) onChange(tidy(clamp(n)));
  };

  const bump = (by: number) => {
    setDraft(null);
    onChange(tidy(clamp(value + by)));
  };

  return (
    <div className="wb-app2__row">
      <span className="wb-app2__rowlabel">
        {label}
        {hint && <span className="wb-app2__help">{hint}</span>}
      </span>
      <span className="wb-app2__stepper">
        <button
          type="button"
          onClick={() => bump(-step)}
          disabled={value <= min}
          aria-label="\u2212"
        >
          <Minus size={14} strokeWidth={2.6} aria-hidden="true" />
        </button>
        <input
          className="wb-app2__num"
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          /* "any", not `step`. See the note above: a 0.7 default against a 0.5
             step is an invalid field, and an invalid field inside a step this
             form validates on the way past is a dead end. */
          step="any"
          value={draft ?? String(value)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit((e.target as HTMLInputElement).value);
            }
          }}
        />
        {suffix && <span className="wb-app2__suffix">{suffix}</span>}
        <button
          type="button"
          onClick={() => bump(step)}
          disabled={value >= max}
          aria-label="+"
        >
          <Plus size={14} strokeWidth={2.6} aria-hidden="true" />
        </button>
      </span>
    </div>
  );
}
