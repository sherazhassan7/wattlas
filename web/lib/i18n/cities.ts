/**
 * City names in Urdu.
 *
 * Shared between the bill pages and the solar engine. The engine writes its
 * modelling assumptions in both languages at the point it generates them, and
 * one of those sentences names the city, so the map cannot live inside a
 * component directory.
 */

/**
 * The same fourteen cities, written the way they are written in Urdu.
 *
 * The KEY is the English name and it never changes: it is the lookup into
 * solar-resource.json, it is what the server action receives, and it is what
 * goes in the stored household context. Only the label the reader sees moves.
 * Translating the value the form submits would have broken the resource lookup
 * for every Urdu household on the site.
 *
 * A missing entry falls back to the English name rather than throwing - a new
 * city in the data file should appear in the list untranslated, not take the
 * page down.
 */
const CITY_UR: Record<string, string> = {
  Abbottabad: 'ایبٹ آباد',
  Bahawalpur: 'بہاولپور',
  Faisalabad: 'فیصل آباد',
  Gujranwala: 'گوجرانوالہ',
  Hyderabad: 'حیدرآباد',
  Islamabad: 'اسلام آباد',
  Karachi: 'کراچی',
  Lahore: 'لاہور',
  Multan: 'ملتان',
  Peshawar: 'پشاور',
  Quetta: 'کوئٹہ',
  Rawalpindi: 'راولپنڈی',
  Sialkot: 'سیالکوٹ',
  Sukkur: 'سکھر',
};

export function cityLabel(city: string, lang: string): string {
  return lang === 'ur' ? (CITY_UR[city] ?? city) : city;
}
