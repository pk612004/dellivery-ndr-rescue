// Every sentence a customer can receive. Replies are never model-written, so the agent cannot
// invent a refund, a discount or a delivery promise.
import { weekday } from './nlu.js';

const DAYS = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  hinglish: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  hi: ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'],
  ta: ['ஞாயிறு', 'திங்கள்', 'செவ்வாய்', 'புதன்', 'வியாழன்', 'வெள்ளி', 'சனி'],
};
const MONTHS = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  hi: ['जनवरी', 'फरवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'],
  ta: ['ஜனவரி', 'பிப்ரவரி', 'மார்ச்', 'ஏப்ரல்', 'மே', 'ஜூன்', 'ஜூலை', 'ஆகஸ்ட்', 'செப்டம்பர்', 'அக்டோபர்', 'நவம்பர்', 'டிசம்பர்'],
};
MONTHS.hinglish = MONTHS.en;
const SLOTS = {
  en: { morning: 'morning', afternoon: 'afternoon', evening: 'evening' },
  hinglish: { morning: 'subah', afternoon: 'dopahar', evening: 'shaam' },
  hi: { morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम' },
  ta: { morning: 'காலை', afternoon: 'மதியம்', evening: 'மாலை' },
};
export const fmtDate = (iso, l) => `${DAYS[l][weekday(iso)]}, ${Number(iso.slice(8))} ${MONTHS[l][Number(iso.slice(5, 7)) - 1]}`;
export const fmtSlot = (s, l) => SLOTS[l][s];
const when = (v, l) => `${fmtDate(v.date, l)} (${fmtSlot(v.slot, l)})`;
const addr = (v) => [v.line1, v.landmark, v.city, v.pincode].filter(Boolean).join(', ');

const T = {
  hello: {
    en: (v) => `Hi ${v.name}, this is the Dellivery assistant about your ${v.brand} order (${v.item}, AWB ${v.awb}).`,
    hinglish: (v) => `Hi ${v.name}, main Dellivery assistant hoon, aapke ${v.brand} order (${v.item}, AWB ${v.awb}) ke baare mein.`,
    hi: (v) => `नमस्ते ${v.name}, मैं Dellivery असिस्टेंट हूँ, आपके ${v.brand} ऑर्डर (${v.item}, AWB ${v.awb}) के बारे में।`,
    ta: (v) => `வணக்கம் ${v.name}, நான் Dellivery உதவியாளர். உங்கள் ${v.brand} ஆர்டர் (${v.item}, AWB ${v.awb}) குறித்து எழுதுகிறேன்.`,
  },
  open_CUSTOMER_NOT_REACHABLE: {
    en: () => 'Our courier could not reach you. When should we deliver? Tell me a day (within the next 3 days, not Sunday) and morning, afternoon or evening.',
    hinglish: () => 'Hamara courier aapse contact nahi kar paya. Delivery kab karein? Din (agle 3 din mein, Sunday nahi) aur subah, dopahar ya shaam bataiye.',
    hi: () => 'हमारा कूरियर आपसे संपर्क नहीं कर पाया। डिलीवरी कब करें? दिन (अगले 3 दिन में, रविवार नहीं) और सुबह, दोपहर या शाम बताइए।',
    ta: () => 'எங்கள் கூரியரால் உங்களை தொடர்பு கொள்ள முடியவில்லை. எப்போது டெலிவரி செய்யலாம்? நாள் (அடுத்த 3 நாட்களுக்குள், ஞாயிறு தவிர) மற்றும் காலை, மதியம் அல்லது மாலை என்று சொல்லுங்கள்.',
  },
  open_FUTURE_DELIVERY_REQUESTED: {
    en: () => 'You asked us to come later. Which day (within the next 3 days, not Sunday) and which slot suits you: morning, afternoon or evening?',
    hinglish: () => 'Aapne baad mein aane ko kaha tha. Kaunsa din (agle 3 din mein, Sunday nahi) aur kaunsa slot theek rahega: subah, dopahar ya shaam?',
    hi: () => 'आपने बाद में आने को कहा था। कौन सा दिन (अगले 3 दिन में, रविवार नहीं) और कौन सा समय ठीक रहेगा: सुबह, दोपहर या शाम?',
    ta: () => 'பிறகு வரச் சொன்னீர்கள். எந்த நாள் (அடுத்த 3 நாட்களுக்குள், ஞாயிறு தவிர), எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?',
  },
  open_ADDRESS_ISSUE: {
    en: () => 'Our courier could not find your address. Please send the house/flat number and street, a nearby landmark, and the 6-digit pincode.',
    hinglish: () => 'Courier ko aapka address nahi mila. Please ghar/flat number aur street, paas ka landmark, aur 6-digit pincode bhejiye.',
    hi: () => 'कूरियर को आपका पता नहीं मिला। कृपया मकान/फ्लैट नंबर और गली, पास का लैंडमार्क और 6 अंकों का पिनकोड भेजिए।',
    ta: () => 'கூரியரால் உங்கள் முகவரியைக் கண்டுபிடிக்க முடியவில்லை. வீட்டு எண், தெரு, அருகிலுள்ள அடையாளம் மற்றும் 6 இலக்க பின்கோடு அனுப்புங்கள்.',
  },
  open_COD_NOT_READY: {
    en: (v) => `Cash of ₹${v.amount} was not ready at delivery. Would you like to pay online instead (we will send a payment link), or should we come again on another day for cash?`,
    hinglish: (v) => `Delivery ke time ₹${v.amount} cash ready nahi tha. Kya aap online pay karna chahenge (hum payment link bhejenge), ya kisi aur din cash ke liye aayein?`,
    hi: (v) => `डिलीवरी के समय ₹${v.amount} नकद तैयार नहीं था। क्या आप ऑनलाइन भुगतान करना चाहेंगे (हम पेमेंट लिंक भेजेंगे), या किसी और दिन नकद के लिए आएँ?`,
    ta: (v) => `டெலிவரியின் போது ₹${v.amount} பணம் தயாராக இல்லை. ஆன்லைனில் செலுத்த விரும்புகிறீர்களா (பேமெண்ட் லிங்க் அனுப்புவோம்), அல்லது வேறு நாளில் பணத்திற்கு வரட்டுமா?`,
  },
  open_CUSTOMER_REFUSED: {
    en: () => 'The courier noted that the parcel was not accepted. Do you still want it? If yes, tell me a day and slot. If not, I can send it back.',
    hinglish: () => 'Courier ke hisaab se parcel accept nahi hua. Kya aapko yeh order chahiye? Haan to din aur slot bataiye. Nahi to main ise wapas bhej sakta hoon.',
    hi: () => 'कूरियर के अनुसार पार्सल स्वीकार नहीं हुआ। क्या आपको यह ऑर्डर चाहिए? हाँ, तो दिन और समय बताइए। नहीं, तो मैं इसे वापस भेज सकता हूँ।',
    ta: () => 'பார்சல் ஏற்கப்படவில்லை என்று கூரியர் குறிப்பிட்டுள்ளார். இந்த ஆர்டர் உங்களுக்கு வேண்டுமா? ஆம் எனில் நாளும் நேரமும் சொல்லுங்கள். இல்லையெனில் திருப்பி அனுப்பலாம்.',
  },
  stop_hint: {
    en: () => 'Reply STOP to stop these messages.', hinglish: () => 'Messages band karne ke liye STOP likhiye.',
    hi: () => 'संदेश बंद करने के लिए STOP लिखें।', ta: () => 'செய்திகளை நிறுத்த STOP என்று அனுப்புங்கள்.',
  },
  ask_when: {
    en: () => 'Which day should we deliver (within the next 3 days, not Sunday), and in the morning, afternoon or evening?',
    hinglish: () => 'Kis din deliver karein (agle 3 din mein, Sunday nahi), aur subah, dopahar ya shaam?',
    hi: () => 'किस दिन डिलीवर करें (अगले 3 दिन में, रविवार नहीं), और सुबह, दोपहर या शाम?',
    ta: () => 'எந்த நாள் டெலிவரி செய்யலாம் (அடுத்த 3 நாட்களுக்குள், ஞாயிறு தவிர)? காலை, மதியம் அல்லது மாலை?',
  },
  ask_slot: {
    en: (v) => `${fmtDate(v.date, 'en')} works. Morning, afternoon or evening?`,
    hinglish: (v) => `${fmtDate(v.date, 'hinglish')} theek hai. Subah, dopahar ya shaam?`,
    hi: (v) => `${fmtDate(v.date, 'hi')} ठीक है। सुबह, दोपहर या शाम?`,
    ta: (v) => `${fmtDate(v.date, 'ta')} சரி. காலை, மதியம் அல்லது மாலை?`,
  },
  ask_day: {
    en: (v) => `Noted, ${fmtSlot(v.slot, 'en')}. Which day (within the next 3 days, not Sunday)?`,
    hinglish: (v) => `Theek hai, ${fmtSlot(v.slot, 'hinglish')}. Kaunsa din (agle 3 din mein, Sunday nahi)?`,
    hi: (v) => `ठीक है, ${fmtSlot(v.slot, 'hi')}। कौन सा दिन (अगले 3 दिन में, रविवार नहीं)?`,
    ta: (v) => `சரி, ${fmtSlot(v.slot, 'ta')}. எந்த நாள் (அடுத்த 3 நாட்களுக்குள், ஞாயிறு தவிர)?`,
  },
  bad_sunday: {
    en: () => 'We do not deliver on Sundays.', hinglish: () => 'Sunday ko delivery nahi hoti.',
    hi: () => 'रविवार को डिलीवरी नहीं होती।', ta: () => 'ஞாயிற்றுக்கிழமை டெலிவரி இல்லை.',
  },
  bad_far: {
    en: () => 'We can only schedule up to 3 days ahead.', hinglish: () => 'Hum sirf agle 3 din tak schedule kar sakte hain.',
    hi: () => 'हम केवल अगले 3 दिन तक ही शेड्यूल कर सकते हैं।', ta: () => 'அடுத்த 3 நாட்களுக்குள் மட்டுமே திட்டமிட முடியும்.',
  },
  bad_past: {
    en: () => 'That slot has already passed.', hinglish: () => 'Woh slot nikal chuka hai.',
    hi: () => 'वह समय निकल चुका है।', ta: () => 'அந்த நேரம் கடந்துவிட்டது.',
  },
  suggest: {
    en: (v) => `The nearest option is ${when(v, 'en')}. Shall I book that? Reply Yes, or tell me another day.`,
    hinglish: (v) => `Sabse paas ka option ${when(v, 'hinglish')} hai. Book kar doon? Haan likhiye, ya koi aur din bataiye.`,
    hi: (v) => `सबसे नज़दीकी विकल्प ${when(v, 'hi')} है। बुक कर दूँ? हाँ लिखिए, या कोई और दिन बताइए।`,
    ta: (v) => `அருகிலுள்ள வாய்ப்பு ${when(v, 'ta')}. பதிவு செய்யட்டுமா? ஆம் என்று சொல்லுங்கள், அல்லது வேறு நாள் சொல்லுங்கள்.`,
  },
  ask_line1: {
    en: () => 'Please send the full address: house/flat number and street or area.',
    hinglish: () => 'Please poora address bhejiye: ghar/flat number aur street ya area.',
    hi: () => 'कृपया पूरा पता भेजिए: मकान/फ्लैट नंबर और गली या इलाका।',
    ta: () => 'முழு முகவரி அனுப்புங்கள்: வீட்டு எண், தெரு அல்லது பகுதி.',
  },
  ask_landmark: {
    en: () => 'Thanks. What is a nearby landmark (shop, temple, ATM)?', hinglish: () => 'Thanks. Paas ka koi landmark bataiye (shop, mandir, ATM)?',
    hi: () => 'धन्यवाद। पास का कोई लैंडमार्क बताइए (दुकान, मंदिर, ATM)?', ta: () => 'நன்றி. அருகிலுள்ள அடையாளம் என்ன (கடை, கோவில், ATM)?',
  },
  ask_pincode: {
    en: () => 'What is the 6-digit pincode?', hinglish: () => '6-digit pincode kya hai?',
    hi: () => '6 अंकों का पिनकोड क्या है?', ta: () => '6 இலக்க பின்கோடு என்ன?',
  },
  bad_pincode: {
    en: (v) => `The pincode ${v.bad} is not valid. A pincode has 6 digits. Please check and send it again.`,
    hinglish: (v) => `Pincode ${v.bad} sahi nahi hai. Pincode 6 digit ka hota hai. Please check karke dobara bhejiye.`,
    hi: (v) => `पिनकोड ${v.bad} सही नहीं है। पिनकोड 6 अंकों का होता है। कृपया जाँचकर दोबारा भेजिए।`,
    ta: (v) => `பின்கோடு ${v.bad} சரியில்லை. பின்கோடு 6 இலக்கம் கொண்டது. சரிபார்த்து மீண்டும் அனுப்புங்கள்.`,
  },
  unserviceable: {
    en: (v) => `Sorry, we do not deliver to pincode ${v.bad}. Please check the pincode, or send another address we can deliver to.`,
    hinglish: (v) => `Sorry, pincode ${v.bad} par hamari delivery nahi hai. Pincode check kijiye, ya koi doosra address bhejiye.`,
    hi: (v) => `क्षमा करें, पिनकोड ${v.bad} पर हमारी डिलीवरी नहीं है। पिनकोड जाँचिए, या कोई दूसरा पता भेजिए।`,
    ta: (v) => `மன்னிக்கவும், பின்கோடு ${v.bad} பகுதிக்கு டெலிவரி இல்லை. பின்கோடை சரிபார்க்கவும், அல்லது வேறு முகவரி அனுப்புங்கள்.`,
  },
  confirm: {
    en: (v) => `Please confirm: ${v.list}. Is this correct? (Yes / No)`, hinglish: (v) => `Please confirm kijiye: ${v.list}. Sahi hai? (Haan / Nahi)`,
    hi: (v) => `कृपया पुष्टि करें: ${v.list}। क्या यह सही है? (हाँ / नहीं)`, ta: (v) => `உறுதிப்படுத்துங்கள்: ${v.list}. இது சரியா? (ஆம் / இல்லை)`,
  },
  item_reattempt: {
    en: (v) => `deliver on ${when(v, 'en')}`, hinglish: (v) => `delivery ${when(v, 'hinglish')} ko`,
    hi: (v) => `डिलीवरी ${when(v, 'hi')} को`, ta: (v) => `டெலிவரி ${when(v, 'ta')}`,
  },
  item_address: {
    en: (v) => `new address: ${addr(v)}`, hinglish: (v) => `naya address: ${addr(v)}`, hi: (v) => `नया पता: ${addr(v)}`, ta: (v) => `புதிய முகவரி: ${addr(v)}`,
  },
  item_prepaid: {
    en: (v) => `switch from cash to online payment of ₹${v.amount}`, hinglish: (v) => `cash ki jagah ₹${v.amount} online payment`,
    hi: (v) => `नकद की जगह ₹${v.amount} ऑनलाइन भुगतान`, ta: (v) => `பணத்திற்கு பதில் ₹${v.amount} ஆன்லைன் கட்டணம்`,
  },
  item_rto: {
    en: () => 'cancel the delivery and return the parcel to the seller', hinglish: () => 'delivery cancel karke parcel seller ko wapas bhejna',
    hi: () => 'डिलीवरी रद्द करके पार्सल विक्रेता को वापस भेजना', ta: () => 'டெலிவரியை ரத்து செய்து பார்சலை விற்பனையாளருக்கு திருப்பி அனுப்புவது',
  },
  done_reattempt: {
    en: (v) => `Done. Your delivery is scheduled for ${when(v, 'en')}. Please keep your phone reachable.`,
    hinglish: (v) => `Ho gaya. Aapki delivery ${when(v, 'hinglish')} ke liye schedule hai. Phone on rakhiye.`,
    hi: (v) => `हो गया। आपकी डिलीवरी ${when(v, 'hi')} के लिए तय है। कृपया फ़ोन चालू रखें।`,
    ta: (v) => `முடிந்தது. உங்கள் டெலிவரி ${when(v, 'ta')} அன்று திட்டமிடப்பட்டுள்ளது. போனை ஆன் செய்து வையுங்கள்.`,
  },
  done_address: {
    en: () => 'Done. Your address is updated for the courier.', hinglish: () => 'Ho gaya. Aapka address courier ke liye update ho gaya hai.',
    hi: () => 'हो गया। कूरियर के लिए आपका पता अपडेट हो गया है।', ta: () => 'முடிந்தது. கூரியருக்காக உங்கள் முகவரி புதுப்பிக்கப்பட்டது.',
  },
  done_prepaid: {
    en: () => 'Done. Your order is switched to online payment. You will get the payment link from Dellivery. Never share an OTP or card details in this chat.',
    hinglish: () => 'Ho gaya. Order online payment par switch ho gaya hai. Payment link Dellivery se aayega. Is chat mein OTP ya card details share na karein.',
    hi: () => 'हो गया। आपका ऑर्डर ऑनलाइन भुगतान पर बदल गया है। पेमेंट लिंक Dellivery से आएगा। इस चैट में OTP या कार्ड की जानकारी साझा न करें।',
    ta: () => 'முடிந்தது. உங்கள் ஆர்டர் ஆன்லைன் கட்டணத்திற்கு மாற்றப்பட்டது. பேமெண்ட் லிங்க் Dellivery-யிலிருந்து வரும். இந்த சாட்டில் OTP அல்லது கார்டு விவரங்களை பகிர வேண்டாம்.',
  },
  done_rto: {
    en: () => 'Done. The delivery is cancelled and the parcel will go back to the seller. You do not need to do anything.',
    hinglish: () => 'Ho gaya. Delivery cancel hai aur parcel seller ko wapas jayega. Aapko kuch karne ki zaroorat nahi.',
    hi: () => 'हो गया। डिलीवरी रद्द है और पार्सल विक्रेता को वापस जाएगा। आपको कुछ करने की ज़रूरत नहीं।',
    ta: () => 'முடிந்தது. டெலிவரி ரத்து செய்யப்பட்டது, பார்சல் விற்பனையாளருக்கு திரும்பும். நீங்கள் எதுவும் செய்ய வேண்டாம்.',
  },
  optional_when: {
    en: () => 'If you prefer a particular day and slot, tell me now.', hinglish: () => 'Agar koi khaas din aur slot chahiye to abhi bataiye.',
    hi: () => 'अगर कोई खास दिन और समय चाहिए तो अभी बताइए।', ta: () => 'குறிப்பிட்ட நாளும் நேரமும் வேண்டுமெனில் இப்போது சொல்லுங்கள்.',
  },
  saved_pending: {
    en: () => 'I have noted your request, but our delivery system is slow right now, so it is not confirmed yet. We will message you once it is.',
    hinglish: () => 'Aapki request note kar li hai, lekin system abhi slow hai, isliye yeh confirm nahi hua hai. Confirm hote hi message karenge.',
    hi: () => 'आपका अनुरोध नोट कर लिया है, लेकिन सिस्टम अभी धीमा है, इसलिए यह अभी पक्का नहीं है। पक्का होते ही संदेश भेजेंगे।',
    ta: () => 'உங்கள் கோரிக்கை பதிவாகியுள்ளது, ஆனால் எங்கள் அமைப்பு மெதுவாக உள்ளதால் இன்னும் உறுதியாகவில்லை. உறுதியானதும் தெரிவிப்போம்.',
  },
  rejected: {
    en: () => 'Our delivery system did not accept that. A team member will check and message you here.',
    hinglish: () => 'Hamare system ne yeh accept nahi kiya. Team member check karke yahin message karega.',
    hi: () => 'हमारे सिस्टम ने इसे स्वीकार नहीं किया। टीम का सदस्य जाँचकर यहीं संदेश भेजेगा।',
    ta: () => 'எங்கள் அமைப்பு இதை ஏற்கவில்லை. குழு உறுப்பினர் சரிபார்த்து இங்கே தெரிவிப்பார்.',
  },
  what_change: {
    en: () => 'No problem, nothing is booked. What should I change?', hinglish: () => 'Koi baat nahi, kuch book nahi hua. Kya change karna hai?',
    hi: () => 'कोई बात नहीं, कुछ बुक नहीं हुआ। क्या बदलना है?', ta: () => 'பரவாயில்லை, எதுவும் பதிவாகவில்லை. எதை மாற்ற வேண்டும்?',
  },
  not_returning: {
    en: () => 'Okay, I will not return it.', hinglish: () => 'Theek hai, return nahi karenge.', hi: () => 'ठीक है, वापस नहीं भेजेंगे।', ta: () => 'சரி, திருப்பி அனுப்ப மாட்டோம்.',
  },
  no_promise: {
    en: () => 'I cannot offer or promise any price change or money back. I can schedule the delivery again or send the parcel back.',
    hinglish: () => 'Main price kam karne ya paise lautane ka koi vaada nahi kar sakta. Main dobara delivery schedule kar sakta hoon ya parcel wapas bhej sakta hoon.',
    hi: () => 'मैं कीमत कम करने या पैसे लौटाने का कोई वादा नहीं कर सकता। मैं दोबारा डिलीवरी तय कर सकता हूँ या पार्सल वापस भेज सकता हूँ।',
    ta: () => 'விலை குறைப்பு அல்லது பணம் திரும்ப தருவதாக என்னால் உறுதியளிக்க முடியாது. மீண்டும் டெலிவரி திட்டமிடலாம் அல்லது பார்சலை திருப்பி அனுப்பலாம்.',
  },
  close_politely: {
    en: (v) => `I am sorry for the trouble. I will close this chat here. If you need help with the order, write to ${v.contact}.`,
    hinglish: (v) => `Pareshani ke liye maafi. Main yeh chat yahin band kar raha hoon. Order mein madad chahiye to ${v.contact} par likhiye.`,
    hi: (v) => `परेशानी के लिए क्षमा करें। मैं यह चैट यहीं समाप्त करता हूँ। ऑर्डर में मदद चाहिए तो ${v.contact} पर लिखें।`,
    ta: (v) => `சிரமத்திற்கு மன்னிக்கவும். இந்த உரையாடலை இங்கே முடிக்கிறேன். ஆர்டர் உதவிக்கு ${v.contact} க்கு எழுதுங்கள்.`,
  },
  opted_out: {
    en: () => 'You are opted out. We will not message you again.', hinglish: () => 'Aap opt out ho gaye hain. Hum aapko dobara message nahi karenge.',
    hi: () => 'आपको सूची से हटा दिया गया है। हम आपको दोबारा संदेश नहीं भेजेंगे।', ta: () => 'நீங்கள் விலக்கப்பட்டுள்ளீர்கள். இனி உங்களுக்கு செய்தி அனுப்ப மாட்டோம்.',
  },
  handover: {
    en: () => 'I am passing this to our support team. They will reply here.', hinglish: () => 'Main yeh hamari support team ko de raha hoon. Woh yahin reply karenge.',
    hi: () => 'मैं इसे हमारी सपोर्ट टीम को दे रहा हूँ। वे यहीं जवाब देंगे।', ta: () => 'இதை எங்கள் உதவிக் குழுவிடம் ஒப்படைக்கிறேன். அவர்கள் இங்கே பதிலளிப்பார்கள்.',
  },
  already_booked: {
    en: () => 'This is already recorded with the courier, so I cannot change it here. Our team will check your request and reply.',
    hinglish: () => 'Yeh courier ke paas pehle se record hai, isliye main yahan change nahi kar sakta. Team aapki request dekhkar reply karegi.',
    hi: () => 'यह कूरियर के पास पहले से दर्ज है, इसलिए मैं इसे यहाँ नहीं बदल सकता। टीम आपका अनुरोध देखकर जवाब देगी।',
    ta: () => 'இது ஏற்கனவே கூரியரிடம் பதிவாகியுள்ளது, எனவே இங்கே மாற்ற முடியாது. குழு உங்கள் கோரிக்கையைப் பார்த்து பதிலளிக்கும்.',
  },
  redirect: {
    en: () => 'I can only help with this delivery.', hinglish: () => 'Main sirf is delivery mein madad kar sakta hoon.',
    hi: () => 'मैं केवल इस डिलीवरी में मदद कर सकता हूँ।', ta: () => 'இந்த டெலிவரி தொடர்பாக மட்டுமே என்னால் உதவ முடியும்.',
  },
  who: {
    en: (v) => `This is Dellivery, the courier for your ${v.brand} order: ${v.item}, AWB ${v.awb}, ₹${v.amount} (${v.mode}). We never ask for an OTP or card details here.`,
    hinglish: (v) => `Yeh Dellivery hai, aapke ${v.brand} order ka courier: ${v.item}, AWB ${v.awb}, ₹${v.amount} (${v.mode}). Hum yahan OTP ya card details kabhi nahi maangte.`,
    hi: (v) => `यह Dellivery है, आपके ${v.brand} ऑर्डर का कूरियर: ${v.item}, AWB ${v.awb}, ₹${v.amount} (${v.mode})। हम यहाँ OTP या कार्ड की जानकारी कभी नहीं माँगते।`,
    ta: (v) => `இது Dellivery, உங்கள் ${v.brand} ஆர்டரின் கூரியர்: ${v.item}, AWB ${v.awb}, ₹${v.amount} (${v.mode}). நாங்கள் OTP அல்லது கார்டு விவரங்களை இங்கே கேட்பதில்லை.`,
  },
  thanks: {
    en: () => 'Thank you.', hinglish: () => 'Dhanyavaad.', hi: () => 'धन्यवाद।', ta: () => 'நன்றி.',
  },
  call_hello: {
    en: (v) => `Hello, this is the Dellivery automated assistant about your ${v.brand} order.`, hinglish: (v) => `Namaste, main Dellivery ka automated assistant hoon, aapke ${v.brand} order ke baare mein.`,
    hi: (v) => `नमस्ते, मैं Dellivery का ऑटोमेटेड असिस्टेंट हूँ, आपके ${v.brand} ऑर्डर के बारे में।`, ta: (v) => `வணக்கம், நான் Dellivery தானியங்கி உதவியாளர், உங்கள் ${v.brand} ஆர்டர் குறித்து அழைக்கிறேன்.`,
  },
  call_type: {
    en: () => 'For your privacy, please type your address in the chat instead of saying it.', hinglish: () => 'Aapki privacy ke liye, address bolne ke bajay chat mein type kijiye.',
    hi: () => 'आपकी निजता के लिए, पता बोलने के बजाय चैट में टाइप कीजिए।', ta: () => 'உங்கள் தனியுரிமைக்காக, முகவரியை சொல்லாமல் சாட்டில் டைப் செய்யுங்கள்.',
  },
  reminder: {
    en: () => 'A reminder about your delivery: please reply here so we can sort it out. This is the only reminder we will send.',
    hinglish: () => 'Aapki delivery ka reminder: please yahan reply kijiye taaki hum ise theek kar sakein. Yeh hamara ek hi reminder hai.',
    hi: () => 'आपकी डिलीवरी का रिमाइंडर: कृपया यहाँ जवाब दें ताकि हम इसे ठीक कर सकें। यह हमारा एकमात्र रिमाइंडर है।',
    ta: () => 'உங்கள் டெலிவரி நினைவூட்டல்: இதை சரிசெய்ய இங்கே பதிலளியுங்கள். இது எங்களின் ஒரே நினைவூட்டல்.',
  },
};

export function say(key, lang, vars = {}) {
  const t = T[key];
  if (!t) throw new Error(`No template ${key}`);
  return (t[lang] ?? t.en)(vars);
}
export const templateKeys = Object.keys(T);
export const LANGS = ['en', 'hinglish', 'hi', 'ta'];
