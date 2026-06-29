// Central place for shared content so pages stay consistent.
// Stats are pulled from the project README — labelled by data type so we never
// present derived/synthetic numbers as measured (per project accuracy rules).

export const SITE = {
  name: "Wattlas",
  tagline: "The digital twin of Pakistan's power grid.",
  description:
    "Wattlas is an interactive national-scale simulator for Pakistan's electricity generation and transmission system — visualize the grid, model what-if scenarios, and plan the energy transition.",
};

export type NavLink = { href: string; label: string };

export const NAV_LINKS: NavLink[] = [
  { href: "/", label: "Home" },
  { href: "/explore", label: "Explore" },
  { href: "/methodology", label: "Methodology" },
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
];

// Headline numbers — all sourced from the data pipeline (README).
export const STATS = [
  { value: "48,316", unit: "MW", label: "Installed capacity mapped", note: "measured" },
  { value: "231", unit: "plants", label: "Generation assets located", note: "measured" },
  { value: "3,924", unit: "lines", label: "Transmission edges modelled", note: "measured" },
  { value: "2.13", unit: "% MAPE", label: "Demand forecast error (LSTM)", note: "test set" },
];

// Scenario tools — the simulation engine your teammate is building.
// Rendered as disabled placeholders for now.
export const SCENARIO_TOOLS = [
  { id: "solar", label: "Add solar farm", icon: "Sun" },
  { id: "wind", label: "Add wind corridor", icon: "Wind" },
  { id: "battery", label: "Add battery storage", icon: "BatteryCharging" },
  { id: "line", label: "Add transmission line", icon: "Cable" },
  { id: "retire", label: "Retire a plant", icon: "PowerOff" },
  { id: "demand", label: "Raise provincial demand", icon: "TrendingUp" },
] as const;

// Map view modes (the visualization requirements from the brief).
export const VIEW_MODES = [
  { id: "geographic", label: "Geographic", icon: "Map" },
  { id: "network", label: "Network", icon: "Share2" },
  { id: "flow", label: "Energy flow", icon: "Zap" },
  { id: "heatmap", label: "Demand heatmap", icon: "Flame" },
] as const;
