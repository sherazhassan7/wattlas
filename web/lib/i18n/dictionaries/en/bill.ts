export const bill = {
  page: {
    metaTitle: 'Where your electricity goes | Wattlas',
    metaDescription: 'Work out where your household units are going, what changing something would actually save, and whether solar is worth it under the 2026 net billing rules. Estimates only. Does not check bills.',
    launchName: 'Ask Bijli Baba',
    launchSub: 'about your bill',
    eyebrow: 'Bill assistant',
    title: 'Where your electricity goes',
    standfirst: 'Show me the bill and I will read it. At the end you get where your units are going, what the next one costs you, and whether solar would pay.',
    foldWhat: 'What this tool does, and what it will not do',
    foldWhere: 'Where your answers go',
    altPhoto: 'Upload my bill (PDF or photo)',
    altChat: 'Just ask Bijli Baba',
  },

  /** The first thing /bill shows: the document, not the form. */
  intake: {
    eyebrow: 'Step one',
    title: 'Show me your bill',
    lede: 'A photo of the paper one, or the PDF your DISCO emailed. I will read the figures off it so you do not have to type them.',
    cta: 'Choose a file',
    drop: 'or drop it here',
    accepts: 'PDF, JPG or PNG',
    manual: 'I would rather type it in myself',
    reading: 'Reading your bill',
    readingSub: 'A few seconds. Do not close this.',
    failedHead: 'I could not read that one',
    retry: 'Try a different file',
    orType: 'or type the figures in instead',
    foundHead: 'Here is what I found',
    foundSub: 'Check it over, you can change anything that looks wrong.',
    foundNothing: 'I could not make much out of that. Have a look and fill in what you can.',
    continue: 'Looks right, carry on',
    sent: 'Sent {size}',
    privacyHead: 'Before you upload',
    reread: 'Read a different bill',
  },

  /** The read-back screen, shown instead of the stepper after a document. */
  confirm: {
    readHead: 'What I read off your bill',
    readLede: 'A tick means I found it on the document. Change anything that looks wrong, and empty anything you would rather not say.',
    meterLabel: 'Meter rows',
    meterOne: 'One row, ordinary meter',
    meterTwo: 'Two rows, time-of-use meter',
    offPeak: 'Off-peak units',
    peak: 'Peak units',
    askHead: 'Two things your bill cannot tell me',
    askLede: 'Neither of these is printed on any bill, so they are the only ones I have to ask.',
    statusLabel: 'Are you on the protected tariff?',
    statusUnprotected: 'No, ordinary rates',
    statusProtected: 'Yes, protected',
    statusHint: 'Your bill prints your tariff category, and that is the one that counts. If you are not sure, leave it as ordinary.',
    submit: 'Show me where my units go',
  },

  /** Bijli Baba beside the form: what he says as you move through it. */
  rail: {
    name: 'Bijli Baba',
    role: 'Bill assistant',
    intake: 'Show me your bill and I will read the numbers off it. You do not have to type anything.',
    reading: 'Reading it now. Give me a few seconds.',
    confirm: 'Check what I read. Change anything that looks wrong, and leave out anything you would rather not say.',
    form: 'Answer what you know. Everything except the units can be skipped, and I will tell you what I assumed.',
    results: 'Here is where your money went. Ask me anything about it.',
    /* Three promises became one line.
       They were true and they were the first thing a stranger read, three
       reassurances deep before being told what the page was for. The rest is
       still on the page, in "Where your answers go", for anyone who wants it. */
    promise: "Your bill isn't saved.",
    promiseMore: 'Read once, then thrown away. Nothing here checks your bill or tells you it is wrong.',
  },

  need: {
    head: 'You will need your electricity bill',
    body: 'Paper, PDF or a photo on your phone: any of them will do. The first three questions come straight off it, from the boxes marked UNITS, SAN LOAD and BILL MONTH. Everything after that is optional.',
    how: 'How this page works',
  },

  /** The three-card nav shared by /bill, /bill/photo and /bill/chat. */
  /** Chat page chrome. Baba's own voice is NOT here — see `voice` below. */
  /** The first-visit tour on /bill. */
  welcome: {
    eyebrow: 'Before you start',
    title: 'Work out where your electricity goes',
    billHead: 'Have your bill with you',
    billBody: 'We ask for a few boxes off it: UNITS, SAN LOAD and BILL MONTH. The paper copy, the PDF or the photo on your phone all work.',
    oneHead: 'One question at a time',
    oneBody: 'Answer, press Next. Nothing is a wall of fields, and anything you are unsure about can be skipped. The answer just gets rougher.',
    babaHead: 'Bijli Baba is in the corner',
    babaBody: 'He has read thirty years of these. Ask him anything in English or Roman Urdu. When you finish the form he gets your figures, so you never type them twice.',
    estHead: 'These are estimates',
    estBody: 'It works out what the published tariff says your units cost. It does not check your bill and will never tell you your bill is wrong.',
    start: 'Got it, start',
    uploadInstead: 'Upload the bill instead',
  },

  chatUi: {
    tryAsking: 'Try asking',
    label: 'Your question',
    placeholder: 'Ask about this bill',
    showBill: 'Show me the bill',
    readAnother: 'Read another bill',
    ask: 'Ask Baba',
    reading: 'Reading…',
    /* `{form}` is where the link to /bill goes. One string with a slot rather
       than three keys around it: Urdu puts the clause in a different order and
       a translator handed fragments cannot reorder them. */
    romanNote: 'Roman Urdu works. If a question does not land, the {form} asks the same things in fields.',
    romanNoteForm: 'form',
    urduAlso: 'اردو میں بھی پوچھ سکتے ہیں۔',
    privacy: 'Your bill details are held in this browser tab until you close it, and are sent to the AI provider when you ask a question.',
    forget: 'Forget them now',
    errGeneric: 'That did not go through.',
    errOffline: 'No connection. The form on the bill page works without me and gives you the same numbers.',

    /* Where a figure came from, as the TOOLTIP on the number.
       These used to render as a word printed after the figure, which in a
       results table reads as a chip and in a sentence reads as part of the
       quantity: "426estimated units". They are titles now, so they are written
       as short phrases a person would say rather than as one-word categories. */
    provMeasured: 'from your bill',
    provDerived: 'worked out from the tariff',
    provEstimated: 'estimate',
    provSynthetic: 'placeholder figure',
    /* A figure the household gave us - a target, a correction, their own
       number. True, and theirs, but not something we read or worked out. */
    provStated: 'you told us this',
    /* Not from their bill and not from the calculator: general knowledge, said
       because refusing to say it was worse. */
    provGeneral: 'not from your bill',

    /* His first line, in his voice. `{units}` and `{city}` are slots because
       Urdu puts the city first, and a translator handed three fragments cannot
       reorder them. */
    greeting: '{units} units in {city}. I have your bill in front of me. Ask.',
    coldGreeting: 'Send me your bill. I have read thirty years of these.',
    /* The last clause used to promise that he "may only quote figures the
       calculator produced". That stopped being true when the guard moved from
       a whitelist to sanity bands: he will now answer a general question with
       a general figure, and the chip beside it says so. The promise is
       rewritten to the one the product actually keeps. */
    coldNote:
      'Show me a photo of it, or fill in the {form}, and I will stop asking you for figures. Common questions are answered instantly and cost nothing; the rest go to a model, and every figure it gives you carries a label saying where it came from.',
    coldNoteForm: 'form',

    /* The suggestion pools. Deliberately longer than the three shown at once:
       a fixed row of four teaches the reader this is a menu with four items on
       it, and they stop looking. The cold pool asks what the tool IS, because
       a stranger has no figures for it to work with; the warm pool asks about
       them, because by then it has. */
    coldOpeners: [
      'What is a unit?',
      'What happens if I go over 200 units?',
      'How do I lower my bill?',
      'Do I need three phase for solar?',
      'What is protected status?',
      'What does SAN LOAD mean?',
      'What is FPA on my bill?',
      'Is solar still worth it in 2026?',
      'What is a time-of-use meter?',
      'Bijli ka bill kam kaise karun?',
    ],
    warmOpeners: [
      'Where are my units going?',
      'What should I change first?',
      'Is solar worth it for me?',
      'How close am I to the next slab?',
      'Which appliance costs me the most?',
      'What would one less hour of AC save me?',
      'When are my peak hours?',
      'What size solar system should I get?',
      'Would a battery be worth it?',
      'Mere units kahan ja rahe hain?',
    ],
  },

  /**
   * The results page.
   *
   * Every sentence the answer is made of. `{slots}` throughout rather than
   * concatenation in the component, because Urdu orders the pieces differently
   * and a component that glues fragments in a fixed order cannot be translated
   * at all - only re-written.
   *
   * What is NOT here: the prose the engine itself produces - caveats, verdict
   * bodies, eligibility messages, appliance labels. Those carry their own Urdu
   * beside the English at the point they are decided, because they are decided
   * from the figures and a dictionary cannot see the figures.
   */
  /**
   * The words this page cannot avoid, in one line each.
   *
   * These used to be explained in paragraphs wherever they first appeared, which
   * meant the reader who already knew what a DISCO was read the paragraph
   * anyway. A term carries its own meaning on hover now, once, and the prose
   * stops apologising for itself.
   */
  terms: {
    disco: 'Your electricity company. LESCO, K-Electric and the rest.',
    tou: 'A meter that charges more in the evening peak than the rest of the day.',
    sanctionedLoad: 'The maximum power your connection is approved for, in kW. Printed on the bill as SAN LOAD.',
    netMetering: 'An arrangement where your panels sell power back to the grid.',
    slab: 'A band of units. Use more and the whole month can move to a dearer rate.',
  },

  results: {
    // Provenance chips, as the tooltip on each one.
    provMeasured: 'Read off your own bill',
    provDerived: 'Calculated from the notified tariff',
    provEstimated: 'Calculated from typical figures, not your own',
    provSynthetic: 'Calculated from a constructed profile, not measured data',
    /* Neither read nor computed: the household typed it. Chipping this
       "measured" was the bug - the unit count claimed to have been read off a
       bill even when it had been typed into the manual form from memory. */
    provStated: 'The figure you gave us',
    /* The effective rate is their bill over their units. Both inputs are
       theirs, which makes it the most grounded number on the page, but the
       division is still a calculation and the tariff plays no part in it. */
    provEffective: 'Your bill divided by your units',

    // The slab ladder.
    rungAbove: '{min} units and above',
    rungRange: '{min} to {max} units',
    rungHere: 'you are here',
    cliffHead: 'The {units}-unit cliff',
    cliffHeadUr: 'دو سو یونٹ کی حد',
    /* Three slots, and the sentence around them is the whole point of the
       page: going one unit over does not cost one unit, it reprices the month. */
    cliffBody:
      'You have {room} of room left this month. Going one unit past {boundary} does not cost one unit. It moves your whole month onto the higher table, which costs about {cost} more.',
    cliffRoomUnits: '{n} units',

    // Grandfathering.
    forfeitHead: 'What you would give up',
    forfeitHeadUr: 'آپ کیا کھو دیں گے',
    perYear: 'a year',
    rateNow: 'Your rate now',
    rateNowValue: 'Rs {rate} a unit sold back',
    rateAfter: 'Rate if you change anything',
    rateAfterValue: 'Rs {rate} a unit',
    youSellBack: 'You sell back',
    youSellBackValue: 'about {units} units a month',
    morePanelsEarn: 'More panels would earn',
    perYearValue: '{amount} a year',

    // The two solar paths, side by side.
    pathPayback: 'pays back in {from} to {to} years',
    pathNone: 'Not available to you.',
    pathSellsBack: 'Sells power back',
    pathSellsBackUr: 'گرڈ سے منسلک',
    pathSellsBackNote:
      'Needs a three-phase connection and an application to your electricity company.',
    pathHouseOnly: 'Just runs your house',
    pathHouseOnlyUr: 'صرف گھر کے لیے',
    pathHouseOnlyNote:
      'No application, no waiting. Anything the house is not using at that moment is wasted.',

    // Battery.
    batteryHead: 'A battery, if you want one',
    batteryNoPayback: 'This does not pay back on savings.',
    batteryNoPaybackBody:
      'At your usage a {kwh} kWh battery earns about {value} a year, which will not cover {low} to {high} inside its life. If you buy one, you are buying power during load shedding, not savings. That may still be worth it to you. This page does not try to price it.',
    batteryWorth: 'A {kwh} kWh battery is worth adding.',
    batteryBiggerArray:
      'It also makes a bigger array worth buying, {without} kW without it against {with} kW with it, because power that would have been wasted now has somewhere to go.',
    costs: 'Costs',
    saves: 'Saves',
    worthPerUnit: 'Worth per unit stored',
    expectedLife: 'Expected life',
    yearsRange: '{from} to {to} years',
    limitedByCycles: ', limited by how hard you cycle it',
    paysBackIn: 'Pays back in',
    rangeTo: '{from} to {to}',

    // Time of use.
    touAria: '{pct} percent off-peak',
    offPeak: 'Off-peak',
    offPeakUr: 'کم قیمت اوقات',
    peak: 'Peak',
    peakUr: 'مہنگے اوقات',
    touUnits: '{n} units',
    touLever: 'Every unit you move out of peak saves {amount}.',
    touBlended: 'About Rs {rate} a unit overall, from your own two meter rows.',

    // Ask-about buttons.
    askAbout: 'Ask about this',
    askSlabs: 'Where do I stand on the slabs this month, and what happens if I go up one?',
    askAppliances: 'Which of my appliances is costing me the most, and why?',
    askActions: 'Of these changes, which one should I do first and what would it save me?',
    askSolar:
      'Explain this solar verdict for my house. Why that size, and how long until it pays for itself?',

    // What we assumed because they skipped a question.
    assumedLede: 'You skipped some questions, so this assumes {list}. Go back and fill any of them in and the figures will follow.',
    assumedLoad:
      'a sanctioned load of {kw} kW, the usual figure for a home (it is printed on your bill as SAN LOAD, and it changes the fixed charge only)',
    assumedCity: '{city}, which only affects the solar estimate',
    assumedStatus: 'the ordinary rates rather than protected ones',
    assumedOccupancy:
      'that somebody is usually home during the day, which affects how much of your own solar you would use',
    assumedMonth: 'this month, which decides whether the geyser or the air conditioner counts',
    assumedPhase: 'nothing about your connection type, which only matters for solar',

    // What he says first, built from their own figures.
    openUnits: '{units} units in {city} this month.',
    openBiggest: 'Your {appliance} is the biggest single thing on it, about {kwh} units.',
    openRate: 'You are paying {rate} a unit all in.',
    openBest: 'The best thing you could do is worth about {amount} a month.',
    openAsk: 'Ask me anything about it.',
    qWhyAppliance: 'Why is my {appliance} costing so much?',
    qPeakHours: 'When are my peak hours?',
    qPastBoundary: 'What happens if I go past {units} units?',
    qGetDownTo: 'How do I get my bill down to {amount}?',
    qSolarWorth: 'Is solar worth it for my house?',

    // Where you stand.
    standHead: 'Where you stand this month',
    unitsLabel: 'Units on your bill',
    unitsLabelUr: 'یونٹ',
    effectiveRate: 'Rs {rate} per unit',
    effectiveLede: 'You are paying about {rate} all in.',
    effectiveDetail:
      'That is your bill divided by your units, so it is the one figure here taken straight off your own paper. It already includes the taxes and surcharges we do not model.',
    dailyBudget: '{days} days left. Stay under about {perDay}.',
    dailyBudgetUnits: '{n} units a day',
    projected: 'At your current pace you will finish around {units}.',
    projectedUnits: '{n} units',

    // Where the units go.
    breakdownHead: 'Where your units go',
    barUnits: '{n} units',
    breakdownTotal: 'Adds up to about {estimate} units against the {actual} on your bill.',
    /* The solar line, as one sentence. It used to run to three and explain the
       whole of net billing to somebody who wanted to know why the numbers
       differed. */
    breakdownSolar: "Includes about {solar} units your panels supplied, so it is more than your bill shows.",

    // What is worth doing.
    actionsHead: 'What is worth doing',
    perMonth: '{amount}/mo',
    actionUnits: 'about {n} units a month',
    actionCost: ' · costs {low} to {high}',
    actionPayback: ' · pays back in {from} to {to} months',
    actionCrosses:
      'This one alone drops you into a cheaper band, which is why it is worth more than the units suggest.',

    // Solar.
    /* The action's own category, printed as a small tag beside it.
       'investment' was the engine's word for it and it read as jargon on a
       page about a household bill; the tag says what it means instead. */
    kindFree: 'free',
    kindCheap: 'cheap',
    kindInvestment: 'costs money',
    solarHead: 'Solar, honestly',
    yourHouseUses: 'Your house uses',
    yourHouseUsesValue: '{pct}% of what it makes',
    flagStop: 'Stop',
    flagCheck: 'Before you commit',

    // The fold, the handoff and the disclaimer.
    assumptionsSummary: 'What this answer assumes ({n})',
    handoffButton: 'Ask about these figures',
    handoffHint:
      'Opens the assistant with everything above already in it: your units, your load, your appliances. You never type them twice, and it stays in this browser tab until you close it.',
    disclaimerHead: 'These are estimates based on typical appliances.',
    disclaimerBody: '',
    /* Everything a section wants to say beyond its one line. */
    moreDetail: 'More detail',
    /* Replaces the badge on every row. One line, once, at the foot. */
    sourceLegend: 'Hover any figure to see where it came from.',
  },

  /** The floating launcher and the dock it opens. */
  launcher: {
    ready: 'Your figures are ready to ask about',
    dialog: 'Bijli Baba, bill assistant',
    name: 'Bijli Baba',
    role: 'Bill assistant',
    close: 'Close the assistant',
  },

  /** The "Before you upload" panel and the file field, on /bill/photo. */
  upload: {
    gotItHead: 'Got it',
    gotItBody: '{units} units in {city}. Your figures are held in this browser tab until you close it.',
    gotItAsk: 'Ask a question about this',
    gotItOr: 'Or {form} to see the full breakdown, add your appliances, and check whether solar is worth it.',
    gotItOrForm: 'open the form',
    beforeHead: 'Before you upload',
    before1: 'The file is sent to a third-party AI provider to be read, whether it is a photo or a PDF. That is the only way this works, and if you would rather not, the form takes the same figures typed in.',
    before2: 'It is never stored. Not on disk, not in a log, not in a database.',
    before3: 'It is sent once, to be read. It is not kept and not sent again when you ask a question afterwards.',
    before4: 'What we read off it stays in this browser tab until you close it, and is sent to the AI provider each time you ask a question about your bill.',
    before5: 'Your name, address and the QR code are not read at all. They are not part of what we ask for, so there is nothing to leak.',
    before6: 'Your reference number is not read either. The company name printed on the bill is enough to know which DISCO you are on.',
    before7: 'Nothing is calculated until you have checked every field on the next screen.',
    /* The review screen behind the chat's "Show me the bill" button.
       It was the last hard-coded English left in the product, and it is the
       screen where somebody hands over their document - the worst place to
       switch language on them. */
    /* The same twelve as `summary.months`, because the review screen is a
       different component with a narrower dictionary slice. A test asserts the
       two lists stay identical rather than trusting them to. */
    months: ['January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'],
    reviewHead: 'Check these before we work anything out',
    reviewLede:
      'Read straight off the {kind}. Anything wrong here makes every figure afterwards wrong, so it is worth ten seconds.',
    reviewPdf: 'PDF',
    reviewPhoto: 'photo',
    meterRows: 'Meter rows on your bill',
    meterOne: 'One row, ordinary meter',
    meterTwo: 'Two rows, time-of-use meter',
    tariffRead: 'Your TARIFF code reads {code}.',
    tariffUnread: 'We could not read your TARIFF code.',
    touNote:
      'A time-of-use connection has no slabs and no 200-unit threshold. We will show you your peak split instead.',
    offPeakLabel: 'Off-peak units (first row)',
    peakLabel: 'Peak units (second row)',
    touTotal:
      'That is {units} units in total. Both rows count: the first is what your bill charges at the lower rate, the second at the higher one.',
    unitsLabel: 'Units this month',
    loadLabel: 'Sanctioned load, kW',
    connectionLabel: 'Connection',
    phaseSingle: 'Single phase',
    phaseThree: 'Three phase',
    phaseUnknown: 'Not sure',
    monthLabel: 'Month this bill covers',
    choose: 'Choose…',
    cityLabel: 'Closest city',
    citySuggested:
      'Your bill is from {disco}, so we have suggested {city}. Change it if you are somewhere else they cover.',
    cityUnknown:
      'We could not tell which company issued this bill, so please pick the city closest to you.',
    yourDisco: 'your DISCO',
    occupancyLabel: 'Is anyone home during the day?',
    occupancyYes: 'Usually yes',
    occupancyNo: 'Usually empty',
    totalPayable: 'Total payable',
    tariffCode: 'Tariff code',
    mdi: 'MDI',
    disco: 'Distribution company',
    couldNotRead: 'could not read',
    historyHead: 'What the history table says',
    statusLabel: 'Tariff status we will use',
    statusProtected: 'Protected',
    statusUnprotected: 'Unprotected',
    statusLifeline: 'Lifeline',
    statusHint:
      'This is what the history suggests, not a finding. Your bill prints your tariff category and that is the one that counts.',
    touNoStatus:
      'A time-of-use connection has no protected status and no slabs, so there is nothing to decide here: you are charged two flat rates whatever you use.',
    discarded:
      'The {kind} has already been discarded. Only the fields above were kept, and only in your browser. They stay in this tab until you close it, and are sent to the AI provider when you ask a question about your bill.',
    useFigures: 'Use these figures',
    /* One requirement, matching the rest of the product. Everything else is
       filled in from a named assumption and disclosed on the results. */
    needUnits: 'The units are the one thing nothing can be worked out without. Fill that in and the rest can stay blank.',
    cancel: 'Cancel',
    fileLabel: 'Your bill, as a PDF or a photo',
    hintPdf: 'If your DISCO emails you a PDF, send that one. It reads more accurately than a photograph, because the figures are text rather than a picture of text.',
    hintPhoto: 'Photographing it instead? Get the whole page in frame, including the twelve-month history table at the bottom. That table is what tells us your tariff status without you having to guess it.',
    sent: 'Sent: {size}',
    sentCompressed: ' after compression.',
    sentAsIs: '. PDFs are sent as they are.',
    readingIt: 'Reading it…',
    errImage: 'Could not read that image on this device.',
    errNotPdf: 'That file is not a PDF, whatever it is named. Send the bill as a PDF or a photo.',
    errTooBig: 'That PDF is larger than we can read. If it has several months in it, send just the one page.',
    errGeneric: 'That did not work. Type the figures in instead.',
  },

  routes: {
    navLabel: 'Ways to use this page',
    here: 'You are here',
    form: {
      label: 'Fill in the form',
      desc: 'Type the figures off your bill. Works offline, sends nothing anywhere.',
    },
    photo: {
      label: 'Upload the bill',
      desc: 'A PDF or a photo fills the fields in. You check them before anything is worked out.',
    },
    chat: {
      label: 'Ask a question',
      desc: 'Plain English or Roman Urdu. Every figure still comes from the calculator.',
    },
  },

  /** The two folded disclosures at the foot of /bill. */
  folds: {
    whatBold: 'It does not check your bill.',
    whatRest: ' It cannot tell you whether you were charged correctly and it does not try to. Every figure is an estimate built from the notified tariff and from typical equipment ratings, not from a reading of your meter. If you think your bill is wrong, that is a matter for your DISCO.',
    whatCharges: 'It works out the energy charge and the fixed charge. It does not model GST, electricity duty, the TV fee, or the surcharges that move month to month. So the figures here will not add up to the amount printed on your bill, and are not meant to. If you enter your bill total we use it to work out your real all-in rate per unit, which is the one honest bridge between the two.',
    whatTariff: 'The tariff is the notified 2026 schedule. Where a rule is genuinely unsettled in the published documents, this tool says so rather than picking a number. The protected-status lookback period is the main one.',
    whereForm: 'The form is worked out on our server and nothing is stored. Your answers are held in this browser tab so the assistant can use them without asking you twice, and they are gone when you close it.',
    whereChat: 'If you ask the assistant a question, that question and those figures go to the AI provider that answers it. Nothing else does. A photograph of a bill is read once and discarded. It is never uploaded anywhere as an image.',
  },

  chat: {
    metaTitle: 'Ask Bijli Baba about your bill | Wattlas',
    metaDescription:
      'Ask about your electricity bill in plain English or Roman Urdu. Every figure comes from the calculator, never from the model. Does not check bills.',
    name: 'Bijli Baba',
    role: 'Bill assistant',
    line: 'Send me your bill. I will tell you where the money went.',
    standfirst: 'English or Roman Urdu. Every number he gives you was produced by the same calculator behind the form, and anything he cannot trace to one gets thrown away before it reaches you.',
    disclaimer: 'Estimates only. This tool does not check bills and will never tell you a bill is wrong. It works out the energy charge and the fixed charge from the notified tariff and does not model GST, duty, surcharges or the TV fee, so nothing here can be compared with the amount printed on your bill. Billing disputes go to your DISCO.',
  },

  photo: {
    metaTitle: 'Upload my electricity bill | Wattlas',
    metaDescription:
      'Send your electricity bill as a PDF or a photo and we will read the figures off it, including the twelve-month history. The file is never stored. Does not check bills.',
    title: 'Upload my bill',
    standfirst: 'The PDF your DISCO emailed, or a photograph of the paper one. Either saves typing seven fields, and the history table at the bottom settles your tariff status from what you actually used rather than from a guess. You check everything before a single number is worked out.',
    disclaimer: 'Estimates only. Reading your bill is not the same as checking it. This tool does not model GST, duty, surcharges or the TV fee, so it cannot produce a figure comparable with the amount printed on your bill and will never tell you a bill is right or wrong. Billing disputes go to your DISCO.',
  },

  /** The rebuilt "what is in the house" step. */
  appliances: {
    groups: {
      cooling: 'Cooling',
      heat: 'Heat and hot water',
      kitchen: 'Kitchen',
      utility: 'Around the house',
      living: 'Living room',
    },
    /* The custom appliance block, and the folded size chips. */
    moreSizes: 'More sizes',
    customHead: 'Anything else?',
    customLede: 'If something heavy is missing from the list above, add it here.',
    customAdd: 'Add something else',
    customName: 'What is it?',
    customNamePlaceholder: 'Sewing machine, water cooler, shop freezer',
    customPower: 'How much power?',
    customWatts: 'Watts, if the sticker says',
    customWattsPlaceholder: 'e.g. 400',
    customOr: 'or pick a size',
    customSmall: 'Small',
    customSmallHint: 'about 100W',
    customMedium: 'Medium',
    customMediumHint: 'about 500W',
    customLarge: 'Large',
    customLargeHint: '1500W or more',
    customCount: 'How many',
    customHours: 'Hours a day',
    customWhen: 'Mostly used',
    customDay: 'Daytime',
    customEvening: 'Evening',
    customNight: 'Night',
    customRemove: 'Remove',
    /* The AC size the catalogue does not carry. Typed in tons and converted
       with the same formula the catalogue sizes use. */
    otherSize: 'Other',
    otherTons: 'How many tons?',
    otherTonsHint: 'Printed on the indoor unit. One ton is 12,000 BTU.',
    addedHead: 'What you have told us',
    meterEmpty: 'Tap what you have. Nothing here is required, skip anything you are unsure about and the answer just gets rougher.',
    meterNoUnits: 'Go back and enter your units for the month and this will tell you how much of your bill the list explains.',
    meterLow: 'That is well under your bill, so something heavy is still missing. The usual culprits are the air conditioner, the fans and the geyser.',
    meterHigh: 'That is more than your whole bill. Check the hours, or whether they really all run at the same time.',
    meterGood: 'Close enough to your bill to work with.',
    meterSolar: 'Your panels supply about {solar} of these units, so the meter only sees the rest, your bill shows {grid}. This list is everything you use, not everything you are billed for.',
    /* "871 of your 820 units, 106%" made the reader do the arithmetic and then
       wonder whether 106% was a mistake. It is not: their list covers what they
       use, and a few percent either way means nothing. So it says that. */
    meterOf: 'of your {units} units',
    meterBare: 'units a month',
    coverAll: 'Your list covers about all of your usage.',
    coverMost: 'Your list covers most of your usage.',
    coverSome: 'Your list covers part of your usage.',
    coverOver: 'Your list covers everything, with a little to spare.',
    rowUnits: '≈ {n} units',
    remove: 'Remove {name}',
    hoursFallback: 'Hours a day',
    hoursSuffix: 'h',
    nameplateLabel: 'Rated watts, if you can read the sticker',
    nameplateHint: 'On the indoor or outdoor unit, printed as W or as amperes at 220 V. Our figure comes from cooling capacity and an assumed efficiency; one reading off your own unit beats it.',
    heatOutOfSeason: 'Counted as zero for this bill, because this is not a winter month. It will matter on a December one.',
    notAllSame: 'They are not all the same',
    optional: 'optional',
  },

  /** The strip of answers that stacks above the current question. */
  summary: {
    months: ['January', 'February', 'March', 'April', 'May', 'June',
             'July', 'August', 'September', 'October', 'November', 'December'],
    units: 'Units this month',
    unitsValue: '{n} units',
    where: 'Bill month and city',
    occupancy: 'Anyone home in the day',
    occupancyYes: 'Usually yes',
    occupancyNo: 'Usually empty',
    solar: 'Solar already',
    solarYes: 'Yes, {kwp} kW',
    solarYesBare: 'Yes',
    solarNone: 'None',
    load: 'Sanctioned load',
    loadValue: '{n} kW',
    amount: 'Bill amount',
    amountValue: 'Rs {n}',
    house: 'In the house',
    houseOne: '1 thing',
    houseMany: '{n} things',
    meter: 'Meter',
    meterTou: 'Time of use, two rows',
    change: 'Change {label}',
  },

  nav: {
    back: 'Back',
    next: 'Next',
    submit: 'Show me where my units go',
    working: 'Working it out…',
    finish: 'Skip the rest and show my results',
    /* A placeholder string, not a function.
       This slice is handed to BillForm, which is a client component, and React
       cannot serialise a function across that boundary, it throws at render.
       Anything crossing the line has to be plain data, so the substitution
       happens in the component. */
    question: 'Question {n} of {total}',
    optional: 'optional',
    change: 'Change my answers',
    backToResults: 'Back to my results',
  },

  q: {
    /* The last of the stepper, which never made it into the dictionary.
       These four fieldsets were written straight into BillForm and so were the
       one part of the guided path an Urdu reader still met in English - and
       they are the questions about the bill's own printed codes, which is
       exactly where somebody is most likely to be unsure. */
    extras: {
      statusLabel: 'Tariff status',
      statusUnprotected: 'Unprotected',
      statusProtected: 'Protected',
      statusLifeline: 'Lifeline',
      statusHint:
        'Protected means your consumption has stayed under the threshold. Your bill prints your tariff category, and that is the one that counts. If you are not sure, leave it as unprotected.',
      phaseLabel: 'Connection',
      phaseSingle: 'Single phase',
      phaseThree: 'Three phase',
      phaseUnknown: 'Not sure',
      phaseHint: 'Only three-phase connections can apply for grid-tied solar under the 2026 rules.',
      meterLabel: 'How many meter rows does your bill show?',
      meterOne: 'One row',
      meterTwo: 'Two rows',
      meterHint:
        'Look at the METER INFO block. Two rows means a time-of-use meter, and your TARIFF code will read A-1b with a T on the end. Two rows changes everything below: you have no slabs and no threshold to stay under, and moving usage out of peak hours is worth real money.',
      offPeakLabel: 'Off-peak units (the first row)',
      offPeakHint: 'The top row of the meter block. On an older bill it is labelled O-PEAK.',
      peakLabel: 'Peak units (the second row)',
      mdiLabel: 'MDI, in kW',
      mdiHint:
        'Printed as MDI. It sets your fixed charge, which is billed on the greater of half your sanctioned load and this figure. Leave it blank and we will assume half your sanctioned load.',
      daysLabel: 'Days into this billing cycle',
      daysHint:
        'Lets us work out how many units a day you can still use without crossing a boundary.',
    },
    units: {
      question: 'How many units this month?',
      lede: 'The single number this whole page is built on.',
      label: 'Units this month',
      hint: 'The number in the box marked UNITS on your bill. Not the rupees. The units.',
    },
    load: {
      question: 'What is your sanctioned load?',
      lede: 'Skip it if you do not know. It only sets the fixed charge, which is a small part of the bill, and we will assume 3 kW.',
      label: 'Sanctioned load',
      hint: 'Printed on the bill as SAN LOAD. Usually 1 to 5 for a home.',
      assumed: 'Assuming 3 kW, because you did not say.',
    },
    where: {
      question: 'Which month, and where are you?',
      lede: 'A geyser belongs in a January bill and a fan does not.',
      monthLabel: 'Month this bill covers',
      monthHint: 'Printed as BILL MONTH. It decides which of your appliances are counted.',
      cityLabel: 'Closest city',
      cityHint: 'Sets how much sun a rooftop system would actually get.',
    },
    occupancy: {
      question: 'How much of the day is someone at home?',
      lede: 'This decides how much of your own solar you would actually use, and when your heaviest load falls. A rough answer is fine.',
      always: 'Someone is always in',
      mostly: 'Usually someone is in',
      half: 'About half the day',
      rarely: 'Usually empty',
      never: 'Empty all day, every day',
      hint: 'Think of a normal weekday. Children at home, someone working from the house, or an elderly relative all count.',
    },
    solar: {
      question: 'Do you already have solar panels?',
      no: 'No',
      yes: 'Yes',
      sizeLabel: 'How big is it?',
      sizeHint: 'In kW. It is on the invoice, or on the inverter.',
      meterLabel: 'Do you have a green meter?',
      meterYes: 'Yes, green meter',
      meterNo: 'No green meter, it just runs the house',
      meterHint: 'A green meter is the net-metering connection that lets you sell units back to your DISCO. Without one your panels only cut what you buy; nothing goes the other way.',
      installedLabel: 'When was the solar installed?',
      installedHint: 'Roughly is fine. It matters because of the buyback rate: green meters connected before 9 February 2026 are still on the old Rs 25.9 a unit, and adding panels now would move you onto Rs 11.',
      exportLabel: 'Units you sell back each month',
      exportHint: 'Optional. On your bill as UNITS EXPORTED. Without it we work the figure out from the size of your system, which is rougher.',
    },
    amount: {
      question: 'What was the bill total?',
      lede: 'Optional, and the most useful optional thing here.',
      label: 'Bill amount',
      hint: 'The total payable, in rupees. It lets us show your real all-in rate per unit, taxes and surcharges included, instead of an estimate of it.',
    },
    house: {
      question: 'What is in the house?',
      lede: 'This is the part that tells you where the money actually goes. Add the heavy things first; the meter at the top shows how much of your bill you have explained.',
    },
    detail: {
      question: 'Anything else off the bill?',
      lede: 'All optional. Each one narrows the answer; skipping them all still works.',
    },
  },
};

export type Bill = typeof bill;
