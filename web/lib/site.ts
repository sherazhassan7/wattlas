// Central place for shared content so pages stay consistent.
// Stats come from the data pipeline and are labelled by data type so we
// never present derived numbers as measured (per project accuracy rules).

export const SITE = {
  name: "Wattlas",
  tagline: "A working model of Pakistan's power grid.",
  description:
    "Wattlas is a working model of Pakistan's power grid. Look at what's on the ground today, then try a change and watch what it does to supply and demand, from the national picture down to DISCOs and districts.",
};

export type NavLink = { href: string; label: string };

export const NAV_LINKS: NavLink[] = [
  { href: "/", label: "Home" },
  { href: "/explore", label: "Explore" },
  { href: "/failures", label: "Why the grid fails" },
  { href: "/facts", label: "Fun facts" },
  { href: "/methodology", label: "Methodology" },
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
];

// The headline figure: what goes unserved at the FY25 evening peak.
// Inlined literals so the numbers render on first paint, no fetch.
export const HEADLINE = {
  value: "1,673",
  unit: "MW",
  label: "short at the FY25 evening peak",
  note: "modelled from measured demand and capacity · 23:00, 20-Jun-2025",
};

export const STATS = [
  { value: "29,201", unit: "MW", label: "FY25 peak demand at 23:00", note: "measured" },
  { value: "48,316", unit: "MW", label: "Generation capacity mapped", note: "measured" },
  { value: "1,658", unit: "stations", label: "Demand stations placed", note: "measured + modelled" },
  { value: "160", unit: "districts", label: "Demand modelled 11 years out", note: "derived" },
];
