import type { Locale } from "./config";

/**
 * Names of things on the map, in the reader's language.
 *
 * WHY THIS FILE IS MOSTLY EMPTY
 *
 * Map feature names do not come from us. They come from the datasets: OSM via
 * OpenGridPK for power plants, the NTDC KMZ for substations and lines, the
 * MTLF spatial layer for demand stations, OCHA admin boundaries for districts.
 * Each of those carries exactly ONE name field, written in whatever language
 * the surveyor happened to use, and none of them carries a second language.
 *
 * So a translation cannot be looked up — it has to be held here, deliberately,
 * one entry at a time, sourced from a document we can cite. Machine-translating
 * or transliterating a plant name would put a name on the map that no NEPRA
 * filing, no NTDC drawing and no sign at the gate actually uses, which is worse
 * than showing the reader the one real name we have.
 *
 * THE RULE
 *
 * An entry goes in below only when both names come from a source. Anything
 * absent falls back to the dataset's own name. `nameGaps()` reports what is
 * still missing so the gap stays visible rather than quietly becoming policy.
 *
 * The KEY is the raw dataset name and must never change: it is what the map
 * layers, the search index and the info panel all key off. Only the label the
 * reader sees moves.
 */
const FEATURE_NAMES: Record<string, { en?: string; ur?: string }> = {
  // Intentionally empty. See the note above: entries are added from a cited
  // source, never generated. The nine Urdu-named plants listed by
  // `URDU_SOURCED_PLANTS` are the first candidates — NEPRA's State of Industry
  // Report carries English names for eight of them.
};

/**
 * The plants whose only name, in every repo source, is Urdu.
 *
 * These are OSM names carried through OpenGridPK into plants_master.csv and
 * grid.json. Listed here so the English-mode gap is documented in code rather
 * than only in a report, and so a reviewer can see the exact scope of it.
 */
export const URDU_SOURCED_PLANTS = [
  "کوٹ ادو پاور پلانٹ",
  "منگلا ہائیڈرو پاور پلانٹ",
  "اٹلس پاور پلانٹ",
  "نشاط پاور لمیٹڈ",
  "نشاط چونیاں پاور لمٹیڈ",
  "رسول ہائیڈرو پاور پلانٹ",
  "نندی پور تھرمل پاور پروجیکٹ",
  "بھکھی پاور پلانٹ",
  "درال ڈیم",
] as const;

const URDU_RANGE = /[؀-ۿݐ-ݿ]/;

/** True when a string is written in Arabic-script (Urdu) characters. */
export function isUrduScript(s: string): boolean {
  return URDU_RANGE.test(s);
}

/**
 * The name to show a reader in `locale`.
 *
 * Falls back to the dataset's own name when we hold no sourced translation,
 * which today is nearly always. Never invents one.
 */
export function featureName(raw: string | null | undefined, locale: Locale): string {
  if (!raw) return "";
  return FEATURE_NAMES[raw]?.[locale] ?? raw;
}

/**
 * Whether the name shown to `locale` is actually in another language.
 *
 * Used to mark a fallback in the interface, so a reader in English mode who
 * meets an Urdu plant name can tell it is the dataset's only name rather than
 * a bug.
 */
export function isNameFallback(raw: string | null | undefined, locale: Locale): boolean {
  if (!raw) return false;
  if (FEATURE_NAMES[raw]?.[locale]) return false;
  return locale === "en" ? isUrduScript(raw) : !isUrduScript(raw);
}

/** Names with no entry for `locale` — the audit list. */
export function nameGaps(raws: readonly string[], locale: Locale): string[] {
  return raws.filter((r) => isNameFallback(r, locale));
}
