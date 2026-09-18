import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import ApplianceStep, { wattsForTons } from './ApplianceStep';
import appliancesJson from '@/data/appliance-wattages.json';
import { bill as en } from '@/lib/i18n/dictionaries/en/bill';

/**
 * The form, as it first renders.
 *
 * Interactions are not testable this way, but the wiring is, and the wiring is
 * what broke: an appliance that existed in the data and never reached the list,
 * a size axis that grew to six and pushed everything off the row, a whole
 * section with nowhere to submit from.
 *
 * JULY on purpose. Every seasonal assertion here is about a heating appliance
 * being offered and counted in the middle of summer, which is the thing that
 * was reported.
 */
const render = (billMonth: number) =>
  renderToStaticMarkup(
    <ApplianceStep
      billMonth={billMonth}
      monthlyUnits={900}
      city="Lahore"
      occupancy="someone_home"
      existingKwp={0}
      t={en.appliances}
    />,
  );

describe('the appliance form offers everything, in every month', () => {
  const july = render(7);

  it('offers the geyser in July', () => {
    expect(july).toContain('Electric geyser');
  });

  it('offers a room heater at all, which it never used to', () => {
    expect(july).toContain('Room heater');
  });

  it('offers the same list in July as in January', () => {
    // The list is not filtered by month and never was; what changed is whether
    // what you add survives into the arithmetic. This guards the list anyway,
    // because a future "tidy up" that hides them would undo the fix invisibly.
    const strip = (html: string) => (html.match(/wb-app3__name">([^<]+)</g) ?? []).sort();
    expect(strip(july)).toEqual(strip(render(1)));
  });
});

describe('air conditioner sizes', () => {
  /* The chips only exist once the row is switched on, which a static render
     cannot do. What a static render CAN check is the contract they are built
     from, and that is where the requirement actually lives: six sizes, with
     the three common ones on the row and the rest folded away. */
  const ac = (appliancesJson.families as { id: string; axes: { key: string; options: string[]; showFirst?: number; optionsUr: string[] }[] }[])
    .find((f) => f.id === 'ac')!;
  const size = ac.axes.find((a) => a.key === 'size')!;

  it('carries all six sizes', () => {
    expect(size.options).toEqual(['1 ton', '1.5 ton', '2 ton', '2.5 ton', '3 ton', '4 ton']);
  });

  it('shows three and folds the rest', () => {
    expect(size.showFirst).toBe(3);
  });

  it('keeps the Urdu labels in step with them', () => {
    // A mismatch here shows the wrong size on the Urdu page, silently.
    expect(size.optionsUr).toHaveLength(size.options.length);
  });

  it('has a real variant behind every size, in both types', () => {
    // A size with no variant resolves to nothing and the row silently stops
    // counting, which is the seasonal bug in a different costume.
    const ids = new Set((ac as unknown as { variants: { id: string }[] }).variants.map((v) => v.id));
    for (const s of ['1', '1_5', '2', '2_5', '3', '4']) {
      expect(ids.has(`ac_${s}ton`), `ac_${s}ton`).toBe(true);
      expect(ids.has(`ac_${s}ton_inverter`), `ac_${s}ton_inverter`).toBe(true);
    }
  });

  it('prices a size the catalogue does not carry', () => {
    // "Other" is arithmetic, not a lookup: 12,000 BTU per ton over the EER.
    const f = { eerRegular: 9.5, eerInverter: 13, inverterDutyFactor: 0.7 };
    expect(wattsForTons(1, false, f)).toBe(1263);
    expect(wattsForTons(1, true, f)).toBe(646);
    // And it agrees with the catalogue for a size the catalogue does have.
    const spec = (appliancesJson.appliances as { id: string; watts: number }[]).find((a) => a.id === 'ac_2ton')!;
    expect(wattsForTons(2, false, f)).toBe(spec.watts);
  });
});

describe('adding your own appliance', () => {
  const html = render(7);

  it('offers the button', () => {
    expect(html).toContain(en.appliances.customAdd);
  });

  it('starts with no rows, so nothing is submitted until they add one', () => {
    // An empty row would post a blank name and be dropped server-side, which
    // works but reads as the form inventing an appliance nobody asked for.
    expect(html).not.toContain('name="custom_0_name"');
  });

  it('explains itself without being asked', () => {
    expect(html).toContain(en.appliances.customHead);
  });
});
