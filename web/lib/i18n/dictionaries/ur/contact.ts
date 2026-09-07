import type { Contact } from '../en/contact';

export const contact: Contact = {
  meta: {
    title: 'رابطہ',
    description: 'Wattlas کی ٹیم سے رابطہ کریں۔',
  },

  eyebrow: 'رابطہ',
  title: 'ہم سے رابطہ کریں',
  lede: 'آپ محقق ہیں، منصوبہ ساز ہیں، کسی بجلی کمپنی میں ہیں، یا بس گرڈ کے بارے میں جاننا چاہتے ہیں؟ ہمیں لکھ بھیجیے، ہم جواب دیں گے۔',

  form: {
    sentHeading: 'پیغام بھیج دیا گیا',
    sentBody: 'رابطہ کرنے کا شکریہ۔ آپ کا پیغام روانہ ہو چکا ہے، اور ہم آپ کو اُسی ای میل پر جواب دیں گے جو آپ نے لکھی ہے۔',
    name: 'نام',
    namePlaceholder: 'آپ کا نام',
    email: 'ای میل',
    // Stays Latin: it is the shape of an address, not a word to translate.
    emailPlaceholder: 'you@org.com',
    org: 'ادارہ',
    orgHint: 'اختیاری',
    orgPlaceholder: 'بجلی کمپنی، وزارت، یونیورسٹی…',
    message: 'پیغام',
    messagePlaceholder: 'آپ Wattlas کے ساتھ کیا دیکھنا چاہیں گے؟',
    honeypot: 'یہ خانہ خالی چھوڑ دیں',
    failed: 'پیغام نہیں بھیجا جا سکا: {errors} دوبارہ کوشش کریں، یا ہمیں براہِ راست ای میل کر دیں۔',
    sending: 'بھیجا جا رہا ہے…',
    send: 'پیغام بھیجیں',
  },
};
