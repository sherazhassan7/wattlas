// Central place for shared content so pages stay consistent.
// Stats come from the data pipeline and are labelled by data type so we
// never present derived numbers as measured (per project accuracy rules).

export const SITE = {
  name: "Wattlas",
  tagline: "A working model of Pakistan's power grid.",
  description:
    "Wattlas is a working model of Pakistan's power grid. Look at what's on the ground today, then try a change and watch what it does to supply and demand, from the national picture down to DISCOs and districts.",
};

// The two of us. Photos live in web/public/team/; a missing file falls back
// to initials. Shared so About and Contact never drift apart.
export const TEAM = [
  { name: "Sami Shahid", email: "samishahid@wattlas.org", photo: "/team/sami.jpg" },
  { name: "Sheraz Hassan", email: "sherazhassan@wattlas.org", photo: "/team/sheraz.jpg" },
];

export type NavLink = { href: string; label: string };

export const NAV_LINKS: NavLink[] = [
  { href: "/", label: "Home" },
  { href: "/explore", label: "Explore" },
  { href: "/failures", label: "Grid Failures" },
  { href: "/facts", label: "Fun Facts" },
  { href: "/methodology", label: "Methodology" },
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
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

export const STATS = [
  { value: "29,201", unit: "MW", label: "FY25 peak demand, at 23:00", note: "measured" },
  { value: "48,316", unit: "MW", label: "Generation capacity mapped", note: "measured" },
  { value: "1,658", unit: "stations", label: "Demand stations placed", note: "measured + modelled" },
  { value: "160", unit: "districts", label: "Demand modelled 11 years out", note: "derived" },
];

// Where the data comes from and how finished it is. Lives in the footer, once.
export const PROVENANCE =
  "Built from open data plus permissioned NTDC records of Pakistan's plants and power lines.";
