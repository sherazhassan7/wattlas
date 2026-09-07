/**
 * The About page, including the audience rotator.
 *
 * `builtForBefore` / `builtForAfter` exist because "Built for researchers"
 * inverts in Urdu: the audience word comes FIRST and the verb phrase last
 * ("محققین کے لیے بنایا گیا"). A single "Built for" prefix with a slot after it
 * cannot express that, and splitting the sentence any other way would have
 * forced the Urdu into English word order.
 */
export const about = {
  meta: {
    title: 'About',
    description:
      "A digital twin of Pakistan's electricity system, who it's for, and the two people building it.",
  },

  eyebrow: 'About',
  title: 'A model of the grid you can explore',
  lede: 'Wattlas is a digital twin of Pakistan’s generation and transmission system. The grid, demand and scenario tools all live in one place, so the people planning the country’s power future can test an idea before anyone builds it.',

  builtForBefore: 'Built for ',
  builtForAfter: '',
  /** Joins the last two items when motion is reduced and the list is flattened. */
  and: 'and',
  audienceNote: '…and anyone trying to make sense of the grid.',
  audience: {
    researchers: 'Researchers',
    planners: 'Grid planners',
    utilities: 'Utilities',
    policymakers: 'Policymakers',
    investors: 'Investors',
  },

  principles: {
    questions: {
      title: 'Built to answer real questions',
      body: 'The kind planners actually ask: where congestion bites, how thin the reserve margin runs, where the next plant should go.',
    },
    uncertainty: {
      title: 'Honest about uncertainty',
      body: 'We don’t fake grid data. Whether a value is measured, derived or forecast, it’s labelled so you can tell them apart.',
    },
    methods: {
      title: 'Power-systems methods first',
      body: 'We reach for graph topology, capacity factors and load shapes before generic software shortcuts.',
    },
  },

  story: {
    heading: 'Why we built it',
    p1: 'Pakistan’s power system runs on hard questions. Where should the next renewables go? Which corridors will congest first? How much storage does the grid actually need, and how fast will demand climb over the next decade?',
    p2: 'Answering any of them usually means stitching together scattered datasets and a pile of proprietary tools. We wanted one model you could open in a browser, with the assumptions behind each number in plain sight rather than buried.',
  },

  team: {
    heading: 'Two people, one grid',
    lede: 'Broad roles with plenty of overlap. We trade off across the whole stack, from the data pipeline to the pixels.',
  },
};

export type About = typeof about;
