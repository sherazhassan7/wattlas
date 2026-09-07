/** The Contact page and its form. */
export const contact = {
  meta: {
    title: 'Contact',
    description: 'Get in touch with the Wattlas team.',
  },

  eyebrow: 'Contact',
  title: 'Get in touch',
  lede: 'Researcher, planner, at a utility, or just curious about the grid? Send a note and we’ll get back to you.',

  form: {
    sentHeading: 'Message sent',
    sentBody: 'Thanks for getting in touch. Your message is on its way and we’ll get back to you at the email you gave.',
    name: 'Name',
    namePlaceholder: 'Your name',
    email: 'Email',
    emailPlaceholder: 'you@org.com',
    org: 'Organisation',
    orgHint: 'Optional',
    orgPlaceholder: 'Utility, ministry, university…',
    message: 'Message',
    messagePlaceholder: 'What would you like to explore with Wattlas?',
    honeypot: 'Leave this field empty',
    /** `{errors}` is whatever Formspree hands back, which is English either way. */
    failed: 'Sending failed: {errors} Please try again, or email us directly.',
    sending: 'Sending…',
    send: 'Send message',
  },
};

export type Contact = typeof contact;
