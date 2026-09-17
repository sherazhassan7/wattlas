/**
 * Display names for things on the map.
 *
 * The datasets carry one name each, in whatever language or spelling the
 * surveyor used. Nine plants came through OpenStreetMap with an Urdu name
 * and several carry a misspelling. Both are fixed here, once, so the map,
 * the search index and the info panel all read the same.
 *
 * Every English name below is the one NEPRA's State of Industry Report uses
 * for that plant, so these are the names on the filings rather than a
 * guess: Mangla, Nandipur, Bhikki, Rasul, Nishat Power, Nishat Chunian,
 * Atlas Power, Tarbela, and KAPCO for Kot Addu.
 *
 * The KEY is the raw dataset name and must never change: it is what the map
 * layers and the info panel key off. Only the label the reader sees moves.
 */
const DISPLAY_NAMES: Record<string, string> = {
  // Urdu-named in OpenStreetMap, English on the NEPRA filings
  "کوٹ ادو پاور پلانٹ": "Kot Addu Power Plant",
  "منگلا ہائیڈرو پاور پلانٹ": "Mangla Hydro Power Plant",
  "اٹلس پاور پلانٹ": "Atlas Power Plant",
  "نشاط پاور لمیٹڈ": "Nishat Power Limited",
  "نشاط چونیاں پاور لمٹیڈ": "Nishat Chunian Power Limited",
  "رسول ہائیڈرو پاور پلانٹ": "Rasul Hydro Power Plant",
  "نندی پور تھرمل پاور پروجیکٹ": "Nandipur Thermal Power Project",
  "بھکھی پاور پلانٹ": "Bhikki Power Plant",
  "درال ڈیم": "Daral Dam",

  // Misspelled at source. "Terbela" is how OSM has it; every Pakistani
  // source spells it Tarbela, which is also what people type.
  "Terbela Power Station": "Tarbela Power Station",
};

/**
 * Extra spellings the search should match.
 *
 * A reader typing the correct spelling should find the plant even when the
 * dataset holds a wrong one, and somebody typing the Urdu name should find
 * it too. Keyed by raw dataset name.
 */
const SEARCH_ALIASES: Record<string, string[]> = {
  "Terbela Power Station": ["tarbela", "terbela"],
  "کوٹ ادو پاور پلانٹ": ["kot addu", "kapco"],
  "منگلا ہائیڈرو پاور پلانٹ": ["mangla"],
  "اٹلس پاور پلانٹ": ["atlas"],
  "نشاط پاور لمیٹڈ": ["nishat"],
  "نشاط چونیاں پاور لمٹیڈ": ["nishat chunian"],
  "رسول ہائیڈرو پاور پلانٹ": ["rasul"],
  "نندی پور تھرمل پاور پروجیکٹ": ["nandipur"],
  "بھکھی پاور پلانٹ": ["bhikki"],
  "درال ڈیم": ["daral"],
};

/** The name to show a reader. Falls back to the dataset's own name. */
export function featureName(raw: string | null | undefined): string {
  if (!raw) return "";
  return DISPLAY_NAMES[raw] ?? raw;
}

/** Everything a search should match for this feature, lowercased. */
export function searchTerms(raw: string): string[] {
  const terms = [raw.toLowerCase(), featureName(raw).toLowerCase()];
  for (const a of SEARCH_ALIASES[raw] ?? []) terms.push(a.toLowerCase());
  return terms;
}
