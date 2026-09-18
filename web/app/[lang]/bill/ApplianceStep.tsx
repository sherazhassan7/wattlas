'use client';

import { useCallback, useMemo, useState } from 'react';
import { Check, Minus, Plus, X } from 'lucide-react';

import appliancesJson from '@/data/appliance-wattages.json';
import resourceJson from '@/data/solar-resource.json';
import shapesJson from '@/data/household-load-shape.json';
import { monthlyKwh, seasonFactor } from '@/lib/bill/appliances';
import { trueConsumptionFromMeter } from '@/lib/solar/existingOffset';
import { toCityResource, toLoadShapes } from '@/lib/solar/loadSolarData';
import type { DaytimeOccupancy } from '@/lib/solar/types';
import { useLocale } from '@/lib/i18n/locale-context';
import { POWER_PRESETS, sanitiseCustom } from '@/lib/bill/customAppliances';
import type { CustomAppliance } from '@/lib/bill/customAppliances';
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
  /**
   * How many options to show before folding the rest behind one more chip.
   *
   * Absent means show them all, which is right for a two-option axis. Air
   * conditioners have six sizes and every one is a thing somebody owns, but six
   * chips plus the type chips wraps to three lines on a phone. See `AxisChips`.
   */
  readonly showFirst?: number;
};

type Variant = { readonly id: string } & Record<string, string>;

type TonFormula = {
  readonly eerRegular: number;
  readonly eerInverter: number;
  readonly inverterDutyFactor: number;
};

/**
 * An air conditioner in a size the catalogue does not carry.
 *
 * The catalogue has six sizes and somebody always has a 5 ton, or a 0.75. The
 * wattage is not a lookup, it is arithmetic: one ton of cooling is 12,000 BTU
 * per hour by definition, so input power falls straight out of the tonnage and
 * an assumed efficiency. That is the same formula the six listed sizes were
 * generated with, carried on the family so this cannot drift from them.
 *
 * It becomes a custom appliance rather than a seventh variant, because a
 * variant needs an id that the upgrade table and the breakdown both know, and
 * a size nobody anticipated has neither.
 */
export function wattsForTons(tons: number, inverter: boolean, f: TonFormula): number {
  const w = (tons * 12000) / (inverter ? f.eerInverter : f.eerRegular);
  return Math.round(inverter ? w * f.inverterDutyFactor : w);
}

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
  /** Present on the air conditioner family. See `wattsForTons`. */
  readonly tonFormula?: TonFormula;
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
 * One way of owning an appliance: a configuration and how many of them.
 *
 * A family holds a list of these. Most households have one — four fans, all the
 * same kind — and the list is one entry long. A household with a 1.5 ton
 * inverter in the bedroom and a 1 ton non-inverter in the lounge has two.
 */
interface Entry {
  readonly axis: Record<string, string>;
  readonly count: number;
  readonly hours: number;
  readonly heating: boolean;
  readonly heatingHours: number;
  /** Raw, because an in-progress "1" must not be read as 1 watt. */
  readonly watts: string;
}

interface FamilyState {
  readonly entries: readonly Entry[];
  /** True once the household says their units are not all alike. */
  readonly split: boolean;
}

const total = (f: FamilyState) => f.entries.reduce((n, e) => n + e.count, 0);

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
  const [state, setState] = useState<Record<string, FamilyState>>({});
  /* Appliances the catalogue does not have. Held here beside the families
     rather than inside `state`, because they have no family, no variants and
     no axes; the only thing they share is that they end up in the same
     inventory. See lib/bill/customAppliances.ts. */
  const [customs, setCustoms] = useState<CustomAppliance[]>([]);

  /* A size the catalogue does not list becomes one of the household's own
     appliances rather than a seventh variant. A variant needs an id the
     upgrade table and the breakdown both recognise, and a tonnage nobody
     anticipated has neither; the wattage, on the other hand, is just
     arithmetic. See `wattsForTons`. */
  const addOtherSize = useCallback(
    (tons: number, inverter: boolean, f: TonFormula) => {
      const rounded = Math.round(tons * 10) / 10;
      setCustoms((prev) => [
        ...prev,
        {
          name: `Air conditioner, ${rounded} ton${inverter ? ' inverter' : ''}`,
          watts: wattsForTons(rounded, inverter, f),
          count: 1,
          hoursPerDay: 6,
          when: 'evening',
        },
      ]);
    },
    [],
  );

  const nameOf = (f: Family) => (ur ? f.labelUr : f.label);

  /* Every entry's contribution and the total, recomputed on each keystroke.
     Cheap: fifteen families, one multiply each. */
  const priced = useMemo(() => {
    const rows: { famId: string; entry: Entry; variant: Variant | null; kwh: number; watts: number | null }[] = [];
    for (const [famId, fam] of Object.entries(state)) {
      const family = FAMILIES.find((f) => f.id === famId);
      if (!family) continue;
      for (const entry of fam.entries) {
        const variant = resolveVariant(family, entry.axis);
        const watts = usableWatts(entry.watts);
        let kwh = rowKwh(
          variant ? SPEC_BY_ID.get(variant.id) : undefined,
          entry.count, entry.hours, watts, billMonth,
        );
        if (entry.heating && family.heating && variant) {
          kwh += rowKwh(
            SPEC_BY_ID.get(variant.id + family.heating.suffix),
            entry.count, entry.heatingHours, watts, billMonth,
          );
        }
        rows.push({ famId, entry, variant, kwh, watts });
      }
    }
    return rows;
  }, [state, billMonth]);

  /* The household's own appliances count toward the coverage meter too.
     Leaving them out would show the list as reading low and tell the reader
     their answers do not add up, which is the exact complaint that adding them
     was meant to fix. Same arithmetic as the engine: watts x hours x count x
     30, and no season factor, because we have no season for a thing we have
     never heard of. */
  const customKwh = useMemo(
    () =>
      sanitiseCustom(customs).reduce(
        (sum, c) => sum + (c.watts * c.hoursPerDay * c.count * 30) / 1000,
        0,
      ),
    [customs],
  );
  const totalKwh = priced.reduce((sum, r) => sum + r.kwh, 0) + customKwh;
  const kwhOf = (famId: string) =>
    priced.filter((r) => r.famId === famId).reduce((sum, r) => sum + r.kwh, 0);

  /* What their own panels take off the meter, solved from the METER rather than
     from the running appliance total — otherwise the bar moves every time a row
     is added, the target sliding away as the form is filled in. */
  const solar = useMemo(() => {
    if (!(existingKwp > 0) || !monthlyUnits || monthlyUnits <= 0) return null;
    try {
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

  const usedUnits =
    monthlyUnits && monthlyUnits > 0 ? monthlyUnits + (solar?.selfConsumedKwh ?? 0) : null;
  const pct = usedUnits ? (totalKwh / usedUnits) * 100 : null;

  /* ---- the four things a row can do ------------------------------------ */

  function patchFamily(id: string, next: (f: FamilyState) => FamilyState) {
    setState((s) => {
      const family = FAMILIES.find((f) => f.id === id);
      if (!family) return s;
      /* An absent family is EMPTY, not one-of. Seeding it with a count of one
         and then letting `add` increment made the first press jump to two. */
      const current: FamilyState = s[id] ?? { entries: [], split: false };
      const updated = next(current);
      if (total(updated) <= 0) {
        const { [id]: _gone, ...rest } = s;
        return rest;
      }
      return { ...s, [id]: updated };
    });
  }

  /** `+` adds one. Split, that is a new configurable unit; whole, one more of the same. */
  function add(family: Family) {
    patchFamily(family.id, (f) => {
      if (f.entries.length === 0) return { entries: [freshEntry(family)], split: false };
      return f.split
        ? { ...f, entries: [...f.entries, freshEntry(family)] }
        : { ...f, entries: [{ ...f.entries[0]!, count: f.entries[0]!.count + 1 }] };
    });
  }

  /** `−` takes one off the last entry, and drops it when it empties. */
  function remove(family: Family) {
    patchFamily(family.id, (f) => {
      const entries = [...f.entries];
      const last = entries[entries.length - 1];
      if (!last) return f;
      if (last.count > 1) {
        entries[entries.length - 1] = { ...last, count: last.count - 1 };
      } else {
        entries.pop();
      }
      return entries.length ? { ...f, entries } : { ...f, entries: [], split: false };
    });
  }

  /**
   * "They're not all the same", both ways.
   *
   * Splitting fans out one at a time is the honest expansion: three fans become
   * three rows you can set differently. Merging back keeps the FIRST one's
   * settings and sums the count, because the alternative is silently throwing
   * away four answers to undo one tick.
   */
  function setSplit(family: Family, split: boolean) {
    patchFamily(family.id, (f) => {
      if (split === f.split) return f;
      if (split) {
        const out: Entry[] = [];
        for (const e of f.entries) {
          for (let i = 0; i < e.count; i++) out.push({ ...e, count: 1 });
        }
        return { entries: out.slice(0, 30), split: true };
      }
      const first = f.entries[0]!;
      return { entries: [{ ...first, count: total(f) }], split: false };
    });
  }

  function patchEntry(famId: string, index: number, change: Partial<Entry>) {
    patchFamily(famId, (f) => ({
      ...f,
      entries: f.entries.map((e, i) => (i === index ? { ...e, ...change } : e)),
    }));
  }

  return (
    <div className="wb-app3">
      <CoverageMeter
        total={totalKwh}
        units={monthlyUnits}
        usedUnits={usedUnits}
        solarKwh={solar ? Math.round(solar.selfConsumedKwh) : 0}
        pct={pct}
        added={priced.length}
        t={t}
      />

      {/* ONE ALWAYS-VISIBLE LIST.
          It used to be a tray of chips that opened a card lower down the page,
          so tapping a thing made something appear somewhere else - which is
          what made it confusing. Everything a household might own is listed
          once, in place, with a stepper beside it, and the settings for a row
          open inside that same row. Nothing moves anywhere. */}
      {GROUPS.map((g) => {
        const inGroup = FAMILIES.filter((f) => f.group === g);
        if (inGroup.length === 0) return null;
        return (
          <section key={g} className="wb-app3__group">
            <h3 className={`wb-app3__grouphead is-${g}`}>{t.groups[g as Group]}</h3>
            <div className="wb-app3__rows">
              {inGroup.map((family) => {
                const fam = state[family.id];
                const n = fam ? total(fam) : 0;
                return (
                  <ApplianceRow
                    key={family.id}
                    family={family}
                    name={nameOf(family)}
                    state={fam ?? null}
                    count={n}
                    kwh={kwhOf(family.id)}
                    billMonth={billMonth}
                    ur={ur}
                    t={t}
                    onAdd={() => add(family)}
                    onRemove={() => remove(family)}
                    onSplit={(v) => setSplit(family, v)}
                    onEntry={(i, change) => patchEntry(family.id, i, change)}
                    onOther={addOtherSize}
                  />
                );
              })}
            </div>
          </section>
        );
      })}

      {/* --- the household's own appliances ------------------------------ */}
      <CustomAppliances items={customs} ur={ur} t={t} onChange={setCustoms} />

      {/* What gets submitted. Indexed by row rather than named after the
          appliance: two entries can legitimately resolve to the same engine id,
          and FormData.get returns only the first value for a name. */}
      <div hidden>
        {priced.flatMap(({ famId, entry, variant, watts }, i) => {
          const family = FAMILIES.find((f) => f.id === famId);
          if (!family || !variant || entry.count <= 0) return [];
          const fields = [
            <Field key={`${i}-c`} i={i * 2} id={variant.id} count={entry.count}
              hours={entry.hours} watts={watts} />,
          ];
          if (entry.heating && family.heating) {
            const heat = SPEC_BY_ID.get(variant.id + family.heating.suffix);
            if (heat) {
              fields.push(
                <Field key={`${i}-h`} i={i * 2 + 1} id={heat.id} count={entry.count}
                  hours={entry.heatingHours} watts={watts} />,
              );
            }
          }
          return fields;
        })}
      </div>
    </div>
  );
}

/**
 * Appliances the catalogue does not have.
 *
 * The fifteen families cover most of a Pakistani house and miss plenty: a
 * sewing machine, a shop freezer, a welding set, an aquarium pump. Those are
 * often the thing the household most wants counted, and with nowhere to put
 * them the coverage meter simply read low and the reader was told their own
 * answers did not add up.
 *
 * Four questions, because a fifth would stop people finishing. Power is the
 * only one anybody hesitates over, so it takes either a number off the sticker
 * or one of three sizes, and the sizes are deliberately coarse: the difference
 * between 100 W and 500 W changes the answer, the difference between 100 W and
 * 120 W does not.
 */
function CustomAppliances({
  items,
  ur,
  t,
  onChange,
}: {
  items: readonly CustomAppliance[];
  ur: boolean;
  t: Bill['appliances'];
  onChange: (next: CustomAppliance[]) => void;
}) {
  const patch = (i: number, change: Partial<CustomAppliance>) =>
    onChange(items.map((c, n) => (n === i ? { ...c, ...change } : c)));

  const WHEN: { key: CustomAppliance['when']; label: string }[] = [
    { key: 'day', label: t.customDay },
    { key: 'evening', label: t.customEvening },
    { key: 'night', label: t.customNight },
  ];

  return (
    <section className="wb-app3__group wb-custom">
      <h3 className="wb-app3__grouphead">{t.customHead}</h3>
      <p className="wb-app3__grouplede">{t.customLede}</p>

      {items.map((c, i) => (
        <div className="wb-custom__row" key={i}>
          <label className="wb-custom__field wb-custom__field--name">
            <span className="wb-app3__axislabel">{t.customName}</span>
            <input
              className="wb-input"
              value={c.name}
              maxLength={40}
              placeholder={t.customNamePlaceholder}
              onChange={(e) => patch(i, { name: e.target.value })}
            />
          </label>

          <div className="wb-custom__field">
            <span className="wb-app3__axislabel">{t.customPower}</span>
            <span className="wb-app3__opts">
              {POWER_PRESETS.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  className={c.watts === preset.watts ? 'wb-app3__opt is-on' : 'wb-app3__opt'}
                  onClick={() => patch(i, { watts: preset.watts })}
                >
                  {preset.key === 'small' ? t.customSmall : preset.key === 'medium' ? t.customMedium : t.customLarge}
                </button>
              ))}
            </span>
            <input
              className="wb-input wb-custom__watts"
              type="number"
              inputMode="numeric"
              min={1}
              max={15000}
              value={c.watts || ''}
              placeholder={t.customWattsPlaceholder}
              aria-label={t.customWatts}
              onChange={(e) => patch(i, { watts: Number(e.target.value) || 0 })}
            />
          </div>

          <label className="wb-custom__field wb-custom__field--n">
            <span className="wb-app3__axislabel">{t.customCount}</span>
            <input
              className="wb-input" type="number" inputMode="numeric" min={1} max={50}
              value={c.count}
              onChange={(e) => patch(i, { count: Math.max(1, Number(e.target.value) || 1) })}
            />
          </label>

          <label className="wb-custom__field wb-custom__field--n">
            <span className="wb-app3__axislabel">{t.customHours}</span>
            <input
              className="wb-input" type="number" inputMode="decimal" min={0} max={24} step="0.5"
              value={c.hoursPerDay}
              onChange={(e) => patch(i, { hoursPerDay: Number(e.target.value) || 0 })}
            />
          </label>

          <div className="wb-custom__field">
            <span className="wb-app3__axislabel">{t.customWhen}</span>
            <span className="wb-app3__opts">
              {WHEN.map((w) => (
                <button
                  key={w.key}
                  type="button"
                  className={c.when === w.key ? 'wb-app3__opt is-on' : 'wb-app3__opt'}
                  onClick={() => patch(i, { when: w.key })}
                >
                  {w.label}
                </button>
              ))}
            </span>
          </div>

          <button
            type="button"
            className="wb-custom__remove"
            onClick={() => onChange(items.filter((_, n) => n !== i))}
          >
            <Minus size={14} strokeWidth={2.6} aria-hidden="true" />
            {t.customRemove}
          </button>

          {/* Submitted the same way the catalogue rows are: indexed, because
              FormData returns one value per name. */}
          <div hidden>
            <input type="hidden" name={`custom_${i}_name`} value={c.name} />
            <input type="hidden" name={`custom_${i}_watts`} value={c.watts} />
            <input type="hidden" name={`custom_${i}_count`} value={c.count} />
            <input type="hidden" name={`custom_${i}_hours`} value={c.hoursPerDay} />
            <input type="hidden" name={`custom_${i}_when`} value={c.when} />
          </div>
        </div>
      ))}

      {items.length < 12 && (
        <button
          type="button"
          className="wb-custom__add"
          onClick={() =>
            onChange([
              ...items,
              { name: '', watts: POWER_PRESETS[1]!.watts, count: 1, hoursPerDay: 2, when: 'evening' },
            ])
          }
        >
          <Plus size={15} strokeWidth={2.6} aria-hidden="true" />
          {t.customAdd}
        </button>
      )}
    </section>
  );
}

/** One inventory row, as the four fields the server action reads back. */
function Field({
  i, id, count, hours, watts,
}: {
  i: number; id: string; count: number; hours: number; watts: number | null;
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

const SHAPES = toLoadShapes(shapesJson);

/* -------------------------------------------------------------------------- */

/**
 * One appliance, and everything about it, in one place.
 *
 * Collapsed to a name and a stepper until the count goes above zero. That is
 * what keeps a list of fifteen things from being a wall: an empty list is
 * fifteen short lines, and only what you actually own opens up.
 */
function ApplianceRow({
  family,
  name,
  state,
  count,
  kwh,
  billMonth,
  ur,
  t,
  onAdd,
  onRemove,
  onSplit,
  onEntry,
  onOther,
}: {
  family: Family;
  name: string;
  state: FamilyState | null;
  count: number;
  kwh: number;
  billMonth: number;
  ur: boolean;
  t: Bill['appliances'];
  onAdd: () => void;
  onRemove: () => void;
  onSplit: (v: boolean) => void;
  onEntry: (index: number, change: Partial<Entry>) => void;
  /** Passed through to the size axis. See `wattsForTons`. */
  onOther?: (tons: number, inverter: boolean, f: TonFormula) => void;
}) {
  const on = count > 0 && state !== null;
  const hoursMax = family.hoursMax ?? 24;

  return (
    <div className={on ? 'wb-app3__row is-on' : 'wb-app3__row'}>
      <div className="wb-app3__top">
        <span className="wb-app3__name">{name}</span>
        {on && (
          <span className="wb-app3__kwh">
            {t.rowUnits.replace('{n}', Math.round(kwh).toLocaleString('en-PK'))}
          </span>
        )}
        <span className="wb-app3__stepper">
          <button type="button" onClick={onRemove} disabled={count === 0} aria-label={`− ${name}`}>
            <Minus size={15} strokeWidth={2.6} aria-hidden="true" />
          </button>
          <span className="wb-app3__count">{count}</span>
          <button type="button" onClick={onAdd} disabled={count >= 30} aria-label={`+ ${name}`}>
            <Plus size={15} strokeWidth={2.6} aria-hidden="true" />
          </button>
        </span>
      </div>

      {on && (
        <div className="wb-app3__body">
          {state.entries.map((entry, i) => (
            <EntryFields
              key={i}
              family={family}
              entry={entry}
              index={i}
              numbered={state.split && state.entries.length > 1}
              hoursMax={hoursMax}
              billMonth={billMonth}
              ur={ur}
              t={t}
              onOther={onOther}
              onChange={(change) => onEntry(i, change)}
            />
          ))}

          {/* Offered only when there is more than one AND there is something to
              differ about. Two identical microwaves have nothing to split. */}
          {count > 1 && family.axes.length > 0 && (
            <label className="wb-app3__split">
              <input
                type="checkbox"
                checked={state.split}
                onChange={(e) => onSplit(e.target.checked)}
              />
              <span>{t.notAllSame}</span>
            </label>
          )}
        </div>
      )}
    </div>
  );
}

/** The settings for one configuration: which kind, how long, and the extras. */
/**
 * One axis as a row of chips, with the long tail folded away.
 *
 * Air conditioners now come in six sizes and every one of them is a real thing
 * somebody owns, but six chips plus the type chips wraps to three lines on a
 * phone and buries the row that matters. So an axis may declare `showFirst`,
 * and everything past it sits behind one more chip until asked for.
 *
 * The fold opens by itself when the current value is inside it, which is what
 * makes it safe on a revisit: somebody who picked 4 ton last time sees 4 ton
 * selected, not a collapsed row that looks like it forgot.
 */
function AxisChips({
  axis,
  value,
  ur,
  t,
  onPick,
  onOther,
}: {
  axis: Axis;
  value: string;
  ur: boolean;
  t: Bill['appliances'];
  onPick: (value: string) => void;
  /** Present on the size axis only: a tonnage the catalogue does not list. */
  onOther?: (tons: number) => void;
}) {
  const [asking, setAsking] = useState(false);
  const fold = axis.showFirst ?? 0;
  const hidden = fold > 0 ? axis.options.slice(fold) : [];
  const [open, setOpen] = useState(false);
  const showAll = open || hidden.length === 0 || hidden.includes(value);
  const shown = showAll ? axis.options : axis.options.slice(0, fold);

  return (
    <span className="wb-app3__axis">
      <span className="wb-app3__axislabel">{ur ? axis.labelUr : axis.label}</span>
      <span className="wb-app3__opts">
        {shown.map((opt) => {
          const i = axis.options.indexOf(opt);
          return (
            <button
              key={opt}
              type="button"
              className={value === opt ? 'wb-app3__opt is-on' : 'wb-app3__opt'}
              onClick={() => onPick(opt)}
            >
              {/* The VALUE stays the English option: that is what resolves
                  to a variant id. Only the label is translated. */}
              {ur ? (axis.optionsUr[i] ?? opt) : opt}
            </button>
          );
        })}
        {!showAll && (
          <button
            type="button"
            className="wb-app3__opt wb-app3__opt--more"
            onClick={() => setOpen(true)}
          >
            {t.moreSizes}
          </button>
        )}
        {showAll && onOther && (
          <button
            type="button"
            className={asking ? 'wb-app3__opt is-on' : 'wb-app3__opt wb-app3__opt--more'}
            onClick={() => setAsking((v) => !v)}
          >
            {t.otherSize}
          </button>
        )}
      </span>
      {asking && onOther && (
        <span className="wb-app3__other">
          <input
            className="wb-input wb-app3__tons"
            type="number"
            inputMode="decimal"
            min={0.5}
            max={20}
            step="0.5"
            placeholder="5"
            aria-label={t.otherTons}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              const tons = Number((e.target as HTMLInputElement).value);
              if (tons > 0) {
                onOther(tons);
                setAsking(false);
              }
            }}
            onBlur={(e) => {
              const tons = Number(e.target.value);
              if (tons > 0) {
                onOther(tons);
                setAsking(false);
              }
            }}
          />
          <span className="wb-hint">{t.otherTonsHint}</span>
        </span>
      )}
    </span>
  );
}

function EntryFields({
  family,
  entry,
  index,
  numbered,
  onOther,
  hoursMax,
  billMonth,
  ur,
  t,
  onChange,
}: {
  family: Family;
  entry: Entry;
  index: number;
  numbered: boolean;
  hoursMax: number;
  billMonth: number;
  ur: boolean;
  t: Bill['appliances'];
  onChange: (change: Partial<Entry>) => void;
  /** Size the catalogue does not carry. See `wattsForTons`. */
  onOther?: (tons: number, inverter: boolean, f: TonFormula) => void;
}) {
  const variant = resolveVariant(family, entry.axis);
  const spec = variant ? SPEC_BY_ID.get(variant.id) : undefined;

  /* Changing the size should move the hours with it if the reader has not
     touched them, and must not overwrite hours they set themselves. Equal to
     the outgoing spec's own typical figure means untouched. */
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
    <div className={numbered ? 'wb-app3__entry is-numbered' : 'wb-app3__entry'}>
      {numbered && <span className="wb-app3__no">{index + 1}</span>}

      <div className="wb-app3__controls">
        {family.axes.map((axis) => (
          <AxisChips
            key={axis.key}
            axis={axis}
            value={entry.axis[axis.key] ?? ''}
            ur={ur}
            t={t}
            onPick={(v) => setAxis(axis.key, v)}
            {...(axis.key === 'size' && family.tonFormula && onOther
              ? {
                  onOther: (tons: number) =>
                    onOther(tons, entry.axis.kind === 'Inverter', family.tonFormula!),
                }
              : {})}
          />
        ))}

        {family.hoursEditable && (
          <span className="wb-app3__axis wb-app3__axis--hours">
            <span className="wb-app3__axislabel">
              {(ur ? family.hoursLabelUr : family.hoursLabel) ?? t.hoursFallback}
            </span>
            <Hours
              value={entry.hours}
              max={hoursMax}
              suffix={t.hoursSuffix}
              onChange={(hours) => onChange({ hours })}
            />
          </span>
        )}
      </div>

      {family.axes.some((a) => (ur ? a.helpUr : a.help)) && (
        <p className="wb-app3__help">
          {family.axes.map((a) => (ur ? a.helpUr : a.help)).filter(Boolean).join(' ')}
        </p>
      )}

      {family.heating && (
        <div className="wb-app3__extra">
          <label className="wb-app3__check">
            <input
              type="checkbox"
              checked={entry.heating}
              onChange={(e) => onChange({ heating: e.target.checked })}
            />
            <span>{ur ? family.heating.labelUr : family.heating.label}</span>
          </label>
          {entry.heating && (
            <>
              <span className="wb-app3__axis wb-app3__axis--hours">
                <span className="wb-app3__axislabel">
                  {ur ? family.heating.hoursLabelUr : family.heating.hoursLabel}
                </span>
                <Hours
                  value={entry.heatingHours}
                  max={24}
                  suffix={t.hoursSuffix}
                  onChange={(heatingHours) => onChange({ heatingHours })}
                />
              </span>
              {/* Ticking this on a June bill changes the figure by nothing,
                  because heating is a winter load. That is correct and it looks
                  broken, so it is said out loud. */}
              {seasonFactor('winter', billMonth) === 0 && (
                <p className="wb-app3__help">{t.heatOutOfSeason}</p>
              )}
            </>
          )}
        </div>
      )}

      {family.nameplate && (
        <div className="wb-app3__extra">
          <label className="wb-app3__plate">
            <span className="wb-app3__axislabel">
              {t.nameplateLabel}
              <span className="wb-app3__optional">{t.optional}</span>
            </span>
            <input
              className="wb-input"
              type="number"
              inputMode="numeric"
              min={100}
              max={6000}
              placeholder={spec ? String(spec.watts) : '—'}
              value={entry.watts}
              onChange={(e) => onChange({ watts: e.target.value })}
            />
          </label>
        </div>
      )}
    </div>
  );
}

/**
 * Hours a day: pressable, and typeable for anything in between.
 *
 * `step="any"` rather than a fixed increment. Three of the defaults in the data
 * file are 0.3, 0.5 and 0.7, and an input whose value is 0.7 with a step of 0.5
 * is INVALID by the browser's reckoning — which stopped the whole form dead,
 * because the guided path validates a step before it will advance.
 */
function Hours({
  value,
  max,
  suffix,
  onChange,
}: {
  value: number;
  max: number;
  suffix: string;
  onChange: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const step = max <= 8 ? 0.5 : 1;
  const clamp = (v: number) => Math.min(max, Math.max(0, v));
  // One decimal, and only to kill float noise: 0.7 + 0.5 is 1.2000000000000002.
  const tidy = (v: number) => Math.round(v * 10) / 10;

  return (
    <span className="wb-app3__hours">
      <button
        type="button"
        onClick={() => { setDraft(null); onChange(tidy(clamp(value - step))); }}
        disabled={value <= 0}
        aria-label="−"
      >
        <Minus size={13} strokeWidth={2.6} aria-hidden="true" />
      </button>
      <input
        type="number"
        inputMode="decimal"
        min={0}
        max={max}
        step="any"
        value={draft ?? String(value)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => {
          setDraft(null);
          const n = Number(e.target.value);
          if (e.target.value.trim() !== '' && Number.isFinite(n)) onChange(tidy(clamp(n)));
        }}
      />
      <span className="wb-app3__hsuffix">{suffix}</span>
      <button
        type="button"
        onClick={() => { setDraft(null); onChange(tidy(clamp(value + step))); }}
        disabled={value >= max}
        aria-label="+"
      >
        <Plus size={13} strokeWidth={2.6} aria-hidden="true" />
      </button>
    </span>
  );
}

/* -------------------------------------------------------------------------- */

/**
 * How much of the bill the list explains.
 *
 * The most valuable thing on the screen, and the thing the old form could not
 * do at all: a household at 40 per cent has forgotten something big, and a
 * household at 180 per cent has said everything runs all day when it does not.
 * Both are recoverable while the form is still open.
 *
 * No bar without their units — a percentage of an unknown is not a number.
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
  solarKwh: number;
  pct: number | null;
  added: number;
  t: Bill['appliances'];
}) {
  if (added === 0) {
    return (
      <div className="wb-app3__meter is-empty">
        <p className="wb-app3__meterlede">{t.meterEmpty}</p>
      </div>
    );
  }

  const state = pct === null ? 'unknown' : pct < 60 ? 'low' : pct > 120 ? 'high' : 'good';
  const note =
    state === 'unknown' ? t.meterNoUnits
    : state === 'low' ? t.meterLow
    : state === 'high' ? t.meterHigh
    : t.meterGood;

  /* A percentage told the reader to check arithmetic nobody asked them to do,
     and 106% read as an error rather than as "close enough". */
  const cover =
    pct === null ? null
    : pct > 120 ? t.coverOver
    : pct >= 90 ? t.coverAll
    : pct >= 60 ? t.coverMost
    : t.coverSome;

  return (
    <div className={`wb-app3__meter is-${state}`}>
      <p className="wb-app3__meterfig">
        <span className="wb-app3__meterunits">
          {Math.round(total).toLocaleString('en-PK')}
        </span>
        <span className="wb-app3__meterlabel">
          {/* The figures are still here, small, for anyone who wants them. What
              the reader gets told in words is whether the list is done. */}
          {usedUnits
            ? t.meterOf.replace('{units}', Math.round(usedUnits).toLocaleString('en-PK'))
            : t.meterBare}
        </span>
      </p>
      {cover && <p className="wb-app3__cover">{cover}</p>}
      {pct !== null && (
        <div className="wb-app3__bar" role="presentation">
          <span className="wb-app3__barfill" style={{ width: `${Math.min(100, pct)}%` }} />
        </div>
      )}
      {/* Said before the coverage note: without it a solar household reads
          "1,169 of your 600 units" and concludes the tool is broken. The gap IS
          their solar, and it is why they bought it. */}
      {solarKwh > 0 && units !== null && (
        <p className="wb-app3__meterlede wb-app3__metersolar">
          {t.meterSolar
            .replace('{solar}', solarKwh.toLocaleString('en-PK'))
            .replace('{grid}', units.toLocaleString('en-PK'))}
        </p>
      )}
      <p className="wb-app3__meterlede">{note}</p>
    </div>
  );
}
