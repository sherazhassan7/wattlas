export const failures = {
  ui: {
    shortBy: '{v} MW short',
    freedLine: 'freed a year, about {mw} MW around the clock',
    demandWord: 'demand',
    demandCaption: 'District demand, sized by station peaks (measured + modelled)',
    plantsCaption: '231 plants, sized by capacity (measured)',
    whereUsed: 'Where it is used',
    backReality: 'Back to reality',
    whatIf: 'What if the worst four matched the best?',
    fourMin: '~4 minutes',
    twentyHr: '20+ hours',
    chapter: 'Chapter',
    installed: 'power plants, installed',
    everNeeded: 'most power ever needed at once',
    mwLeft: 'MW left',
    gridSolar: 'grid solar, only 418 MW at most',
    next: 'Next',
    debt24: 'circular debt at the end of 2023-24',
    debt25: 'at the end of 2024-25, after a big government paydown',
    debtAdd: 'added to the debt in one year by grid losses alone',
    whereMade: 'Where the power is made',
  },

  hero: {
    eyebrow: 'Why the grid fails',
    title: 'Why does Pakistan still run out of power?',
    lede: 'On paper, the country has almost twice the power plants it needs. The lights still go out, on bad evenings for hours. Here is where it goes.',
    tryIt: 'Try it in the simulator',
    sources: 'Sources: this project’s model, measured NPCC series, NEPRA’s State of Industry Report 2025, and the Pakistan Electricity Review 2025.',
  },

  nav: { prev: 'Previous', restart: 'Start over', step: 'Step' },

  ch1: {
    title: 'Where the power goes',
    lede: 'Most of that power can’t show up when it matters. Step through the busiest evening of the year, 11pm on 20 June 2025.',
    peakLabel: 'most power ever needed at once',
    note: 'From the engine’s per-fuel availability factors on the mapped fleet; the solar zero is measured (NPCC, all top-10 FY25 demand hours). Steps add up exactly to the model’s 27,528 MW available.',
    s1t: 'Start with everything',
    s1b: '48,316 MW of power plants, every one in the country. The most power ever needed at once was 29,201 MW. On paper, that is plenty.',
    s2t: 'The sun is down',
    s2b: 'Demand peaks at 11pm, after sunset. All the country’s solar, 1,182 MW, makes nothing at that hour. This is measured, not assumed: grid solar output is 0 MW in the year’s ten busiest hours.',
    s3t: 'Wind and water do their own thing',
    s3b: 'Wind only counts for 22% of its 1,842 MW fleet at the evening peak. Hydro is bigger at 12,867 MW, but rivers, dams and irrigation hold it to 55%. Together that is another 7,227 MW gone.',
    s4t: 'Machines age and break',
    s4b: 'Gas, coal and nuclear plants slow down in the heat, sit in repairs, or trip and fail. The model’s availability (60% gas, 70% coal, 85% nuclear) removes another 8,361 MW.',
    s5t: 'Too expensive to switch on',
    s5b: 'Pakistan has 7,621 MW of oil and diesel plants. Oil is the costliest fuel on the system, so these run last. Counted at 45% availability, 4,018 MW sits idle.',
    s6t: 'What is actually left',
    s6b: '27,528 MW left, against 29,201 MW of demand. The country that began with nearly double its needs is now 1,673 MW short, and the power cuts begin.',
  },

  ch2: {
    title: 'Paid even when switched off',
    p1: 'Most power plants here are paid just for being available, even when they are switched off. These are called capacity payments.',
    p2: 'Then the money runs out. Distribution companies don’t collect enough (Chapter 4 shows why), so they can’t fully pay the generators, and the debt piles up through the whole chain.',
    note1: 'Money should flow left to right, and power back the other way. The first arrow is where it breaks.',
    note2: 'Debt figures: NEPRA State of Industry Report 2025. Loss contribution: Pakistan Electricity Review 2025, p.19.',
    people: 'People', peopleNote: 'pay bills, or don’t',
    discos: 'DISCOs', discosNote: 'collect too little',
    buyer: 'Power buyer', buyerNote: 'can’t pay in full',
    gens: 'Generators', gensNote: 'invoices pile up',
    fuel: 'Fuel suppliers', fuelNote: 'want cash up front',
  },

  ch3: {
    title: 'The power is in the wrong place',
    p1: 'Much of the power is made in the south: Thar coal, Karachi’s plants, the wind corridor. But most of the people, and most of the demand, are in the north.',
    mapFail: 'The map couldn’t load. The rest of the chapter still stands.',
    sub: 'But the wires aren’t the problem',
    p2: 'You’d expect the long haul from south to north to be the bottleneck. It isn’t, at least not in the evening. The lines have room; the power to put on them does not exist.',
    note: 'Model finding: required transfers (zonal balance) vs measured PSS/E line limits, FY25 evening peak.',
  },

  ch4: {
    title: 'Power no one pays for',
    p1: 'Between the power station and a paying customer, electricity leaks away: old wires, theft, and bills that never get collected.',
    note: 'Losses measured (NEPRA SIR 2025). The what-if uses those rates and each company’s reported sales: bringing SEPCO, QESCO, PESCO and HESCO down to the best performer’s rate.',
  },

  ch5: {
    title: 'The problem is at night',
    p1: 'Rooftop solar now quietly covers the daytime, so the hours the grid strains hardest have slid into the evening. 47 of the year’s 50 busiest hours now fall between 7pm and 1am.',
    p2: 'So adding more solar does nothing for the evening shortfall, because the shortfall starts after sunset. Only storage or firm capacity moves that number.',
    note: 'Measured: NPCC hourly demand and grid-solar output, 20 June 2025 (the FY25 peak day). Rooftop solar is invisible to the grid operator and is not in this series.',
  },

  ch6: {
    title: 'When the whole grid fails',
    p1: 'The nationwide blackouts of January 2021 and January 2023 were a different problem from the evening squeeze. They happened in minutes, not hours.',
    p2: 'The 2023 blackout shows the imbalance best. Breaking took about four minutes. Putting the country back together took more than twenty hours.',
    losing: 'Losing the grid',
    getting: 'Getting it back',
    note: 'Both bars to the same time scale. Source: NEPRA inquiry report, 23 January 2023.',
  },
};

export type Failures = typeof failures;
