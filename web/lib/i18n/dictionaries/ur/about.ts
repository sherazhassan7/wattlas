import type { About } from '../en/about';

/**
 * About, in Urdu.
 *
 * The audience line inverts. English is "Built for researchers"; Urdu is
 * "محققین کے لیے بنایا گیا" — the audience word first, the verb phrase last. So
 * `builtForBefore` is empty here and the whole phrase lives in
 * `builtForAfter`, which is exactly why the rotator takes two slots instead of
 * a hardcoded prefix.
 */
export const about: About = {
  meta: {
    title: 'ہمارے بارے میں',
    description:
      'پاکستان کے بجلی کے نظام کا ڈیجیٹل ماڈل، یہ کن کے لیے ہے، اور اسے بنانے والے دو لوگ۔',
  },

  eyebrow: 'ہمارے بارے میں',
  title: 'گرڈ کا ایسا ماڈل، جسے آپ خود کھنگال سکیں',
  lede: 'Wattlas پاکستان میں بجلی بنانے اور اسے پہنچانے کے نظام کا ڈیجیٹل ماڈل ہے۔ گرڈ، طلب اور منظرنامے آزمانے کے اوزار سب ایک ہی جگہ ہیں، تاکہ ملک کے بجلی کے مستقبل کی منصوبہ بندی کرنے والے کوئی بھی تجویز عمل میں آنے سے پہلے جانچ سکیں۔',

  builtForBefore: '',
  builtForAfter: ' کے لیے بنایا گیا',
  and: 'اور',
  audienceNote: '…اور ہر اُس شخص کے لیے جو گرڈ کو سمجھنا چاہتا ہے۔',
  audience: {
    researchers: 'محققین',
    planners: 'گرڈ کے منصوبہ ساز',
    // Not "یوٹیلیٹیز": in Pakistan the household word for these companies is
    // simply "بجلی کی کمپنیاں", which is what a DISCO is called day to day.
    utilities: 'بجلی کی کمپنیاں',
    policymakers: 'پالیسی ساز',
    investors: 'سرمایہ کار',
  },

  principles: {
    questions: {
      title: 'حقیقی سوالوں کے جواب دینے کے لیے',
      body: 'وہی سوال جو منصوبہ ساز واقعی پوچھتے ہیں: کہاں لائنوں پر بوجھ حد سے بڑھتا ہے، ریزرو مارجن کتنا کم رہ جاتا ہے، اور اگلا پاور پلانٹ کہاں لگنا چاہیے۔',
    },
    uncertainty: {
      // "Honest about uncertainty" has no crisp Urdu noun phrase; said
      // plainly, it becomes "what is not certain, we say so".
      title: 'جو یقینی نہیں، ہم وہ بتا دیتے ہیں',
      body: 'ہم گرڈ کا ڈیٹا خود سے نہیں گھڑتے۔ کوئی عدد ماپا گیا ہو، اخذ کردہ ہو یا پیش گوئی — اس پر لیبل لگا ہوتا ہے تاکہ آپ فرق کر سکیں۔',
    },
    methods: {
      title: 'پہلے پاور سسٹم کے طریقے، پھر سافٹ ویئر',
      body: 'ہم عام سافٹ ویئر کے شارٹ کٹ سے پہلے گراف ٹوپولوجی، کیپیسٹی فیکٹر اور لوڈ شیپ کی طرف جاتے ہیں۔',
    },
  },

  story: {
    heading: 'ہم نے یہ کیوں بنایا',
    p1: 'پاکستان کا بجلی کا نظام مشکل سوالوں پر کھڑا ہے۔ اگلے قابلِ تجدید منصوبے کہاں لگیں؟ کون سی ترسیلی لائنیں پہلے بھر جائیں گی؟ گرڈ کو اصل میں کتنی بیٹری اسٹوریج چاہیے، اور اگلی دہائی میں طلب کتنی تیزی سے بڑھے گی؟',
    p2: 'ان میں سے کسی ایک سوال کا جواب دینے کے لیے بھی عام طور پر بکھرے ہوئے ڈیٹا سیٹ اور مہنگے، بند سافٹ ویئر جوڑنے پڑتے ہیں۔ ہم ایک ایسا ماڈل چاہتے تھے جو براؤزر میں کھل جائے، اور جس میں ہر عدد کے پیچھے کی مفروضات دبی ہوئی نہیں بلکہ سامنے ہوں۔',
  },

  team: {
    heading: 'دو لوگ، ایک گرڈ',
    lede: 'ذمہ داریاں کھلی ہیں اور کافی حد تک مشترک۔ ڈیٹا پائپ لائن سے لے کر اسکرین کے پکسل تک، ہم پورے کام میں باری باری ہاتھ بٹاتے ہیں۔',
  },
};
