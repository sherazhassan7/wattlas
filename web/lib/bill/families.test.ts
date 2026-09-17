import { describe, expect, it } from 'vitest';

import appliancesJson from '@/data/appliance-wattages.json';

/**
 * The family layer is presentation data living in the engine's data file.
 *
 * That is a deliberate trade - a family IS its labels plus its variants, and
 * splitting the two across a JSON file and a TypeScript dictionary is how one
 * gets added without the other. The cost is that the dictionary's compile-time
 * guarantee does not cover it, so these tests are that guarantee instead.
 */

type Axis = {
  key: string;
  label: string;
  labelUr: string;
  options: string[];
  optionsUr: string[];
  default: string;
  help?: string;
  helpUr?: string;
};
type Family = {
  id: string;
  label: string;
  labelUr: string;
  group: string;
  blurb?: string;
  blurbUr?: string;
  countLabel: string;
  countLabelUr: string;
  countHint?: string;
  countHintUr?: string;
  hoursEditable?: boolean;
  hoursLabel?: string;
  hoursLabelUr?: string;
  axes: Axis[];
  variants: ({ id: string } & Record<string, string>)[];
  heating?: {
    label: string;
    labelUr: string;
    hint: string;
    hintUr: string;
    suffix: string;
    hoursLabel: string;
    hoursLabelUr: string;
  };
};

const families = appliancesJson.families as unknown as Family[];
const specs = appliancesJson.appliances as unknown as { id: string }[];
const ids = new Set(specs.map((s) => s.id));

describe('every family resolves to real appliances', () => {
  it('names a spec that exists, for every variant', () => {
    for (const f of families) {
      expect(f.variants.length, f.id).toBeGreaterThan(0);
      for (const v of f.variants) expect(ids.has(v.id), `${f.id} -> ${v.id}`).toBe(true);
    }
  });

  it('covers every appliance exactly once, heating twins aside', () => {
    // A spec with no family is a row the form can no longer reach, which is how
    // an appliance silently disappears from the product.
    const covered = new Set(families.flatMap((f) => f.variants.map((v) => v.id)));
    // Array.from, not a spread: this project targets ES5 and cannot iterate a Set.
    const orphans = Array.from(ids).filter((id) => !covered.has(id) && !id.endsWith('_heat'));
    expect(orphans).toEqual([]);
  });

  it('gives every axis combination somewhere to land', () => {
    for (const f of families) {
      if (f.axes.length === 0) continue;
      const combos = f.axes.reduce((n, a) => n * a.options.length, 1);
      expect(f.variants.length, `${f.id} has ${combos} combinations`).toBe(combos);
      for (const v of f.variants) {
        for (const a of f.axes) {
          expect(a.options, `${f.id}.${a.key}`).toContain(v[a.key]);
        }
      }
    }
  });

  it('defaults to an option that exists', () => {
    for (const f of families) {
      for (const a of f.axes) expect(a.options, `${f.id}.${a.key}`).toContain(a.default);
    }
  });

  it('points its heating twin at a real winter spec', () => {
    for (const f of families) {
      if (!f.heating) continue;
      for (const v of f.variants) {
        const twin = v.id + f.heating.suffix;
        expect(ids.has(twin), `${f.id} -> ${twin}`).toBe(true);
        const spec = specs.find((s) => s.id === twin) as unknown as { season: string };
        expect(spec.season, twin).toBe('winter');
      }
    }
  });
});

describe('nothing on this screen can ship without its Urdu', () => {
  it('translates every string the form renders', () => {
    for (const f of families) {
      expect(f.labelUr, `${f.id}.labelUr`).toBeTruthy();
      expect(f.countLabelUr, `${f.id}.countLabelUr`).toBeTruthy();
      if (f.blurb) expect(f.blurbUr, `${f.id}.blurbUr`).toBeTruthy();
      if (f.countHint) expect(f.countHintUr, `${f.id}.countHintUr`).toBeTruthy();
      if (f.hoursEditable) expect(f.hoursLabelUr, `${f.id}.hoursLabelUr`).toBeTruthy();
      for (const a of f.axes) {
        expect(a.labelUr, `${f.id}.${a.key}.labelUr`).toBeTruthy();
        // Same length AND same order: the index is what maps a translated
        // button back to the English option that resolves to a variant id.
        expect(a.optionsUr, `${f.id}.${a.key}.optionsUr`).toHaveLength(a.options.length);
        for (const o of a.optionsUr) expect(o, `${f.id}.${a.key}`).toBeTruthy();
        if (a.help) expect(a.helpUr, `${f.id}.${a.key}.helpUr`).toBeTruthy();
      }
      if (f.heating) {
        expect(f.heating.labelUr, `${f.id}.heating.labelUr`).toBeTruthy();
        expect(f.heating.hintUr, `${f.id}.heating.hintUr`).toBeTruthy();
        expect(f.heating.hoursLabelUr, `${f.id}.heating.hoursLabelUr`).toBeTruthy();
      }
    }
  });

  it('does not leave Latin prose in a field meant to be Urdu', () => {
    // A copy-paste that forgot to translate passes a truthiness check and fails
    // this one.
    const arabic = /[؀-ۿ]/;
    for (const f of families) {
      expect(arabic.test(f.labelUr), `${f.id}.labelUr is not Urdu`).toBe(true);
      expect(arabic.test(f.countLabelUr), `${f.id}.countLabelUr is not Urdu`).toBe(true);
      for (const a of f.axes) {
        expect(arabic.test(a.labelUr), `${f.id}.${a.key}.labelUr is not Urdu`).toBe(true);
      }
    }
  });

  it('gives every upgrade an Urdu label too', () => {
    /* The upgrades are the ranked actions - "replace a non-inverter AC with an
       inverter model" is the single most valuable sentence this tool prints -
       and they are data, so a new one added to the file without a translation
       would reach an Urdu reader in English and nothing would have complained.
       This is what complains. */
    const arabic = /[؀-ۿ]/;
    const upgrades = (appliancesJson as unknown as { _upgrades: { from: string; to: string; label: string; labelUr?: string }[] })._upgrades;
    expect(upgrades.length).toBeGreaterThan(0);
    for (const u of upgrades) {
      const where = `${u.from} -> ${u.to}`;
      expect(u.labelUr, `${where}.labelUr`).toBeTruthy();
      expect(arabic.test(u.labelUr ?? ''), `${where}.labelUr is not Urdu`).toBe(true);
    }
  });
});

describe('an air conditioner that also heats is counted once per bill', () => {
  it('offers the inverter upgrade on exactly one row, whatever the month', async () => {
    /* The cooling row and the heating row are the same physical purchase, and
       both carry an upgrade path. They cannot both fire, because the season
       factor zeroes one of them - but that is a property of the engine rather
       than of the data, so it is asserted rather than assumed. */
    const { buildBreakdown, rankedActions } = await import('./appliances');
    const { loadTariff } = await import('./loadTariff');
    const tariffJson = (await import('@/data/2026-CY.json')).default;
    // The same four settings the bill page loads it with; see actions.ts.
    const tariff = loadTariff(tariffJson as never, {
      protectedSlabModel: 'telescopic',
      unprotectedSlabModel: 'repricing',
      lifelineSlabModel: 'repricing',
      fixedChargeBasis: 'perKw',
    });
    const specs = appliancesJson.appliances as never;
    const upgrades = appliancesJson._upgrades as never;

    for (const billMonth of [1, 7]) {
      const breakdown = buildBreakdown(
        [
          { id: 'ac_1_5ton', count: 1 },
          { id: 'ac_1_5ton_heat', count: 1 },
        ],
        specs,
        451,
        { billMonth },
      );
      const actions = rankedActions(breakdown, upgrades, specs, {
        monthlyUnits: 451,
        status: 'unprotected',
        sanctionedLoadKw: 3,
        tariff,
        meterType: 'standard',
      });
      const swaps = actions.filter((a) => a.id.startsWith('upgrade_ac_'));
      expect(swaps, `month ${billMonth}`).toHaveLength(1);
    }
  });
});
