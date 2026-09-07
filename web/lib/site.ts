// Central place for shared content so pages stay consistent.
// Stats come from the data pipeline and are labelled by data type so we
// never present derived numbers as measured (per project accuracy rules).

// Both halves, in both fields. These feed every page's <title> and description,
// and until now they described only the grid simulator — which is half the
// product and the half a household arriving with a bill does not want. A
// stranger reading either string should be able to name both things.
export const SITE = {
  name: "Wattlas",
  tagline: "Pakistan's power grid, and your electricity bill.",
  description:
    "Wattlas does two things. It models Pakistan's power grid, so you can add a plant or push demand and watch what it does to supply. And it reads your household bill, so you can see where your units went and what the next one costs you.",
};

// The two of us. Photos live in web/public/team/; a missing file falls back
// to initials. Shared so About and Contact never drift apart.
export const TEAM = [
  { name: "Sami Shahid", email: "samishahid@wattlas.org", photo: "/team/sami.jpg" },
  { name: "Sheraz Hassan", email: "sherazhassan@wattlas.org", photo: "/team/sheraz.jpg" },
];

/**
 * The nav, as hrefs and dictionary keys.
 *
 * The English labels used to live here. They now live in
 * the per-locale common.ts dictionaries, keyed by `key`, so one array drives
 * both languages and a new page cannot be added to the nav without a label in
 * each. Hrefs stay UNPREFIXED — the locale is applied at render by the
 * locale-aware <Link>, so this array never needs to know which language it is.
 */
export type NavKey =
  | "home"
  | "explore"
  | "failures"
  | "facts"
  | "methodology"
  | "about"
  | "contact";

export type NavLink = { href: string; key: NavKey };

export const NAV_LINKS: NavLink[] = [
  { href: "/", key: "home" },
  { href: "/explore", key: "explore" },
  { href: "/failures", key: "failures" },
  { href: "/facts", key: "facts" },
  { href: "/methodology", key: "methodology" },
  { href: "/about", key: "about" },
  { href: "/contact", key: "contact" },
];

// The headline figure: what goes unserved at the FY25 evening peak.
// Inlined literals so the numbers render on first paint, no fetch.
// `compare` gives a cold reader a yardstick: against this project's own mapped
// fleet, only Tarbela (3,478 MW) is bigger than the gap — the next largest
// station is Ghazi Barotha at 1,450 MW.
export const HEADLINE = {
  value: "1,673",
  unit: "MW",
  label:
    "the grid could not deliver at 11pm on 20 June 2025, the busiest night of the year",
  compare:
    "Bigger than any power station in the country except Tarbela. Gone, every evening.",
  note: "measured demand · modelled availability · mapped fleet",
};

/**
 * The four numbers, and the dictionary keys for their words.
 *
 * `value` stays here: a figure is the same in both languages and lives with the
 * data pipeline that produces it. The label, the provenance note and any unit
 * that is a WORD rather than a symbol move to the dictionary.
 *
 * `unitKey` is null for MW, kW and the rest — a symbol is not translated. Only
 * "stations" and "districts" are English words that need an Urdu twin.
 */
export const STATS = [
  { value: "29,201", unit: "MW", unitKey: null, labelKey: "peakDemand", noteKey: "measured" },
  { value: "48,316", unit: "MW", unitKey: null, labelKey: "capacity", noteKey: "measured" },
  { value: "1,658", unit: "stations", unitKey: "unitStations", labelKey: "stations", noteKey: "measuredModelled" },
  { value: "160", unit: "districts", unitKey: "unitDistricts", labelKey: "districts", noteKey: "derived" },
] as const;

// Where the data comes from and how finished it is. Lives in the footer, once.
export const PROVENANCE =
  "Built from open data plus permissioned NTDC records of Pakistan's plants and power lines.";
