export const home = {
  baba: {
    name: 'Bijli Baba',
    eyebrow: 'Hear him out',
    role: 'Bill assistant',
    quote: '“Send me your bill. I will tell you where the money went.”',
    body: 'Thirty years of these bills, and opinions about all of them. Press a question and see what you get back.',
    checkBill: 'Check my bill',
    justAsk: 'Just ask him',
    askHim: 'Ask him something',
    sampleAnswers: 'Sample answers',
    reading: 'Reading that…',
    q1: 'What is a unit?',
    a1: 'One kilowatt-hour. An appliance rated at one kilowatt, running for one hour, uses one unit. The UNITS box on your bill is the number everything else is worked out from.',
    q2: 'Am I close to 200 units?',
    a2: 'You crossed into the next slab by 14 units. Fourteen. Past that line the whole month reprices, not just the units above it.',
    q3: 'How do I get the bill under 15,000?',
    a3: 'Set the air conditioner to 26 instead of 22 and you save roughly Rs 3,600 a month. That one change gets you there on its own, beta.',
    q4: 'Is solar worth it for me?',
    a4: 'Depends on whether anyone is home at midday. If the house is empty until seven, most of what the panels make goes to the grid at Rs 11, and the payback stretches out.',
  },

  hero: {
    titleTop: 'Pakistan’s power grid',
    titleBottom: 'and your electricity bill',
    lede:
      'Wattlas is two tools. One puts the national grid on a map, so you can build a plant, push demand up somewhere and watch the numbers move. The other reads your household bill and tells you where the money went.',
    launchConsole: 'Launch the console',
    checkMyBill: 'Check my bill',
  },

  doors: {
    grid: {
      audience: 'For planners, students and the curious',
      title: 'The grid console',
      body:
        'Every power station, transmission line and substation in the country on one map. Add solar, wind or storage, close a plant, push demand up, and watch what it does to supply, province by province.',
      cta: 'Launch the console',
    },
    bill: {
      audience: 'For a household with a bill in front of them',
      title: 'Bijli Baba, the bill assistant',
      body:
        'Type the figures off your bill, or photograph it. He works out where your units went, what the next one actually costs you, and whether solar would pay. English or Roman Urdu.',
      cta: 'Check my bill',
    },
  },

  headline: {
    label: 'the grid could not deliver at 11pm on 20 June 2025, the busiest night of the year',
    compare: 'Bigger than any power station in the country except Tarbela. Gone, every evening.',
    note: 'measured demand · modelled availability · mapped fleet',
  },

  /* Keyed by unit rather than by index, so a reordering of the row cannot
     silently pair a label with the wrong figure. */
  stats: {
    peakDemand: 'FY25 peak demand, at 23:00',
    capacity: 'Generation capacity mapped',
    stations: 'Demand stations placed',
    districts: 'Demand modelled 11 years out',
    measured: 'measured',
    measuredModelled: 'measured + modelled',
    derived: 'derived',
    unitStations: 'stations',
    unitDistricts: 'districts',
  },

  capabilities: {
    title: 'Six things the console answers',
    lede: 'Some of it is what already exists. The rest is what happens if you change it.',
    map: {
      title: 'The grid, on a map',
      body: 'Every plant, every substation, every line. Coloured by what it burns and how much it carries.',
    },
    network: {
      title: 'Wired up properly',
      body: 'The high-voltage network is a real graph here, 66 kV through 500 kV. That includes the Matiari-to-Lahore HVDC link and everything the national backbone hangs off.',
    },
    scenarios: {
      title: 'Break something and watch',
      body: 'Put up a solar farm. Shut a thermal plant. Crank demand in one province. The rest of the system reacts.',
    },
    forecasts: {
      title: 'Forecasts you can argue with',
      body: 'Quantile forecasts with honest uncertainty bands, trained on ten years of measured Pakistani hourly demand and weather.',
    },
    tight: {
      title: 'Where it gets tight',
      body: 'Find the transmission that runs hot, and how much storage it takes to firm up renewables when the reserve margin thins.',
    },
    transition: {
      title: 'What the transition costs',
      body: 'Try a build-out. See what it does to reliability, to congestion, and to the emissions curve.',
    },
  },

  steps: {
    title: 'From raw records to an answer',
    pull: {
      title: 'Pull the records',
      body: 'Generation assets and the transmission network come out of open data and permissioned NTDC files, then get knitted into one national model.',
    },
    change: {
      title: 'Change something',
      body: 'Drop a new asset onto the grid, or move demand. The engine recomputes the provincial balances.',
    },
    read: {
      title: 'Read what happened',
      body: 'Before and after, on supply and on balance. Every estimate says what kind of number it is.',
    },
  },

  cta: {
    title: 'Go and break the grid',
    body:
      'Open the map. Turn on the layers you want. Run a scenario and follow it from the provinces down to individual districts.',
    button: 'Launch the console',
  },

  caveat:
    'This is planning-grade, not a live feed. It runs on open data, permissioned NTDC records and a set of modelling assumptions. Estimates and forecasts are labelled as such wherever they appear.',
};

/* No `as const`. It would make every value its own literal type, so the Urdu
   file could not assign a different string to the same key — the check would
   demand a translation identical to the English. The shape is what needs
   locking, not the words. */
export type Home = typeof home;
