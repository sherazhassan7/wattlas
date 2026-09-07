/**
 * Chrome: the nav, the footer, the skip link. Everything on every page.
 *
 * Whole sentences, never fragments. Splitting a sentence into keys around its
 * bold words is the reliable way to produce broken Urdu — word order differs,
 * and a translator handed three pieces cannot reorder them. Where markup falls
 * mid-sentence the value becomes a function taking the slot as a parameter.
 */
export const common = {
  skipToContent: 'Skip to content',

  nav: {
    home: 'Home',
    explore: 'Explore',
    failures: 'Grid Failures',
    facts: 'Fun Facts',
    methodology: 'Methodology',
    about: 'About',
    contact: 'Contact',
    checkMyBill: 'Check my bill',
    launchConsole: 'Launch console',
    openMenu: 'Open menu',
    closeMenu: 'Close menu',
  },

  footer: {
    tagline: 'Pakistan’s power grid, and your electricity bill.',
    description: 'Wattlas does two things. It models Pakistan’s power grid, so you can add a plant or push demand and watch what it does to supply. And it reads your household bill, so you can see where your units went and what the next one costs you.',
    provenance: 'Built from open data plus permissioned NTDC records of Pakistan’s plants and power lines.',
    heading: 'Platform',
    billAssistant: 'Bill assistant',
    madeFor: 'Made for the people who plan Pakistan’s grid.',
    rights: (v: { year: number }) =>
      `© ${v.year} Wattlas · Research & decision-support tool.`,
  },
  /** The launch bar for the bill assistant. Site-wide chrome, so it is
      translated even on the pages whose body is still English. */
  banner: {
    region: 'Announcement',
    tag: 'New',
    name: 'Bijli Baba',
    isHere: 'is here',
    line: 'He reads your electricity bill and tells you where the money went.',
    tryIt: 'Try it',
    dismiss: 'Dismiss this announcement',
  },

  /** Shown on pages that have not been translated yet. */
  englishOnly: 'This page is in English for now.',
};

/* No `as const`. It would make every value its own literal type, so the Urdu
   file could not assign a different string to the same key — the check would
   demand a translation identical to the English. The shape is what needs
   locking, not the words. */
export type Common = typeof common;
