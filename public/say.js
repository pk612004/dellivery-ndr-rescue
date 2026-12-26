// Demo only: answers a tester can give as the customer, in the customer's own language.
const DAYS = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], hinglish: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  hi: ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'], ta: ['ஞாயிறு', 'திங்கள்', 'செவ்வாய்', 'புதன்', 'வியாழன்', 'வெள்ளி', 'சனி'],
};
const TEXT = {
  en: { day: (d) => `Deliver on ${d} evening`, rto: 'I never ordered this, cancel it', pay: 'I will pay online' },
  hinglish: { day: (d) => `${d} shaam ko bhej do`, rto: 'Maine order nahi kiya, cancel kar do', pay: 'Online payment karna hai' },
  hi: { day: (d) => `${d} शाम को भेज दीजिए`, rto: 'मैंने ऑर्डर नहीं किया, कैंसल कर दो', pay: 'ऑनलाइन पेमेंट करना है' },
  ta: { day: (d) => `${d} மாலை அனுப்புங்கள்`, rto: 'நான் ஆர்டர் செய்யவில்லை, ரத்து செய்யுங்கள்', pay: 'ஆன்லைனில் பணம் செலுத்துகிறேன்' },
};
/** The suggested day is always bookable: the day after tomorrow in India, or tomorrow when that is a Sunday. */
export function sayings(lang, now = Date.now()) {
  const today = new Date(now + 330 * 60e3).getUTCDay(), day = (today + 2) % 7 || (today + 1) % 7, l = TEXT[lang] ? lang : 'en';
  return { ...TEXT[l], day: TEXT[l].day(DAYS[l][day]) };
}
