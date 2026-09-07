import type { Common } from '../en/common';

/**
 * Urdu chrome.
 *
 * Translated for sense, not word for word. Where the literal Urdu would be
 * clumsy the intent wins:
 *
 *   "Grid Failures"  -> بجلی کی بندش  ("power outages"). The literal
 *                       گرڈ ناکامیاں is not something anyone says, and the page
 *                       is about why the lights go out.
 *   "Fun Facts"      -> دلچسپ حقائق  ("interesting facts"). مزے کے حقائق reads
 *                       as a machine translation.
 *   "Explore"        -> گرڈ کا نقشہ  ("the grid map"), which is what the page
 *                       actually is; a transliterated ایکسپلور says nothing.
 *
 * Wattlas and Bijli Baba are never translated — they are names.
 */
export const common: Common = {
  skipToContent: 'مواد پر جائیں',

  nav: {
    home: 'ہوم',
    explore: 'گرڈ کا نقشہ',
    failures: 'بجلی کی بندش',
    facts: 'دلچسپ حقائق',
    methodology: 'طریقۂ کار',
    about: 'تعارف',
    contact: 'رابطہ',
    checkMyBill: 'میرا بل دیکھیں',
    launchConsole: 'کنسول کھولیں',
    openMenu: 'مینو کھولیں',
    closeMenu: 'مینو بند کریں',
  },

  footer: {
    tagline: 'پاکستان کا بجلی گرڈ، اور آپ کا بجلی کا بل۔',
    description: 'ویٹلس دو کام کرتا ہے۔ ایک، یہ پاکستان کے بجلی گرڈ کا ماڈل بناتا ہے، تاکہ آپ پاور پلانٹ شامل کر کے یا طلب بڑھا کر دیکھ سکیں کہ سپلائی پر کیا اثر پڑتا ہے۔ دوسرا، یہ آپ کا گھریلو بل پڑھتا ہے، تاکہ آپ دیکھ سکیں کہ آپ کے یونٹ کہاں گئے اور اگلا یونٹ کتنے کا پڑے گا۔',
    provenance: 'کھلے ڈیٹا اور اجازت کے ساتھ حاصل کردہ NTDC ریکارڈ سے بنایا گیا، جن میں پاکستان کے پاور پلانٹ اور بجلی کی لائنیں شامل ہیں۔',
    heading: 'صفحات',
    billAssistant: 'بل اسسٹنٹ',
    madeFor: 'اُن لوگوں کے لیے جو پاکستان کے گرڈ کی منصوبہ بندی کرتے ہیں۔',
    // The year stays in Latin digits, like every other figure on the site.
    rights: (v: { year: number }) =>
      `© ${v.year} ویٹلس · تحقیق اور فیصلہ سازی کا ذریعہ۔`,
  },
  banner: {
    region: 'اعلان',
    // "naya" — the adjective, which is how a product launch is flagged in
    // Urdu; the noun "nayapan" would read as novelty.
    tag: 'نیا',
    name: 'بجلی بابا',
    // Urdu puts the verb last, so "Bijli Baba is here" is one clause split
    // across two spans in the markup. "aa gaye" (has arrived) is warmer and
    // more idiomatic than a literal "yahan hai".
    isHere: 'آ گئے ہیں',
    line: 'وہ آپ کا بجلی کا بل پڑھ کر بتاتے ہیں کہ پیسہ کہاں گیا۔',
    tryIt: 'آزما کر دیکھیں',
    dismiss: 'یہ اعلان بند کریں',
  },

  englishOnly: 'یہ صفحہ فی الحال انگریزی میں ہے۔',
};
