export const bill = {
  page: {
    metaTitle: 'Where your electricity goes | Wattlas',
    metaDescription: 'Work out where your household units are going, what changing something would actually save, and whether solar is worth it under the 2026 net billing rules. Estimates only. Does not check bills.',
    launchName: 'Ask Baba',
    launchSub: 'about your bill',
    eyebrow: 'Bill assistant',
    title: 'Where your electricity goes',
    standfirst: 'One question at a time, and only the first one is needed. At the end you get where your units are going, what the next one costs you, and whether solar would pay.',
    foldWhat: 'What this tool does, and what it will not do',
    foldWhere: 'Where your answers go',
    altPhoto: 'Upload my bill (PDF or photo)',
    altChat: 'Just ask Bijli Baba',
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
    addedHead: 'What you have told us',
    meterEmpty: 'Tap what you have. Nothing here is required — skip anything you are unsure about and the answer just gets rougher.',
    meterNoUnits: 'Go back and enter your units for the month and this will tell you how much of your bill the list explains.',
    meterLow: 'That is well under your bill, so something heavy is still missing. The usual culprits are the air conditioner, the fans and the geyser.',
    meterHigh: 'That is more than your whole bill. Check the hours, or whether they really all run at the same time.',
    meterGood: 'Close enough to your bill to work with.',
    meterSolar: 'Your panels supply about {solar} of these units, so the meter only sees the rest — your bill shows {grid}. This list is everything you use, not everything you are billed for.',
    meterOf: 'of your {units} units',
    meterBare: 'units a month',
    rowUnits: '≈ {n} units',
    remove: 'Remove {name}',
    hoursFallback: 'Hours a day',
    hoursSuffix: 'h',
    nameplateLabel: 'Rated watts, if you can read the sticker',
    nameplateHint: 'On the indoor or outdoor unit, printed as W or as amperes at 220 V. Our figure comes from cooling capacity and an assumed efficiency; one reading off your own unit beats it.',
    heatOutOfSeason: 'Counted as zero for this bill, because this is not a winter month. It will matter on a December one.',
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
       cannot serialise a function across that boundary — it throws at render.
       Anything crossing the line has to be plain data, so the substitution
       happens in the component. */
    question: 'Question {n} of {total}',
    optional: 'optional',
    change: 'Change my answers',
    backToResults: 'Back to my results',
  },

  q: {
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
      hint: 'Printed on the bill as SAN LOAD, usually 1 to 5 for a home. Worth finding if you are thinking about solar, because it caps how much you may install.',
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
      question: 'Is anyone home during the day?',
      lede: 'This matters more than anything else on the form.',
      yes: 'Usually yes',
      no: 'Usually empty',
      hint: 'Solar makes power at midday. Whether anyone is home to use it decides how much of a system pays for itself, which moves the answer further than any other question here.',
    },
    solar: {
      question: 'Do you already have solar panels?',
      no: 'No',
      yes: 'Yes',
      sizeLabel: 'How big is it?',
      sizeHint: 'In kW. It is on the invoice, or on the inverter.',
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
