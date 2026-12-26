// Rule-based understanding of customer messages in English, Hinglish, Hindi, Tamil (and common Roman Tamil).
// Pure functions: text in, facts out. Nothing here talks to the network, so addresses never leave the server.

const DAY = 864e5;
const IST = 5.5 * 36e5;

/** Removes nukta and chandrabindu differences so ज़/ज and हाँ/हां compare equal. */
export const norm = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/\u093c/g, '')
    .replace(/\u0901/g, '\u0902')
    .normalize('NFC')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/[’‘]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

// \b does not understand Indian scripts. Tamil glues suffixes to words, so it only gets a left boundary.
const rx = (src, flags = 'u') => new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${norm(src)})(?![\\p{L}\\p{M}\\p{N}])`, flags);
const ta = (src, flags = 'u') => new RegExp(`(?<![\\p{L}\\p{M}])(?:${src.normalize('NFC')})`, flags);
const any = (...res) => (t) => res.some((r) => r.test(t));

// ---------- dates ----------
export const istDate = (d) => new Date(d.getTime() + IST).toISOString().slice(0, 10);
export const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
export const weekday = (iso) => new Date(iso + 'T00:00:00Z').getUTCDay();
const istHour = (d) => new Date(d.getTime() + IST).getUTCHours();

const DATE_WORDS = [
  [2, 'day after tomorrow|day after tmrw|overmorrow|parso|parson|parsoo|परसो|परसों|naalai marunaal|nalai marunal|naalanaiku', 'நாளை மறுநாள்|நாளை மறுதினம்|நாளை மறு நாள்|மறுநாள்|நாளன்னைக்கு|நாளன்னிக்கு'],
  [1, 'tomorrow|tomorow|tommorow|tommorrow|tomorro|tmrw|tmr|tmrow|2moro|kal|kl|कल|naalai|nalai|naalaikku|nalaikku|naalaiku|nalaiku', 'நாளை|நாளைக்கு|நாளைக்'],
  [0, 'right now|deliver (?:it )?now|immediately|abhi (?:bhej|la|le|de|aa)\\S*|today|tonight|aaj|aj|आज|indru|innaiku|innaikku|inniku', 'இன்று|இன்னைக்கு|இன்னிக்கு'],
];
const WEEKDAYS = [
  ['sunday|sun|itwaar|itwar|ravivar|raviwar|रविवार|इतवार|nyayiru', 'ஞாயிறு|ஞாயிற்று'],
  ['monday|mon|somvar|somwar|सोमवार', 'திங்கள்|திங்கட்'],
  ['tuesday|tues|tue|mangalvar|mangalwar|मंगलवार', 'செவ்வாய்'],
  ['wednesday|wed|budhvar|budhwar|बुधवार', 'புதன்'],
  ['thursday|thurs|thu|guruvar|guruwar|veervar|गुरुवार|बृहस्पतिवार|वीरवार', 'வியாழன்|வியாழ'],
  ['friday|fri|shukravar|shukrawar|शुक्रवार', 'வெள்ளி'],
  ['saturday|sat|shanivar|shaniwar|शनिवार', 'சனி'],
];
const MONTHS = [
  'jan|january|जनवरी|ஜனவரி', 'feb|february|फरवरी|பிப்ரவரி', 'mar|march|मार्च|மார்ச்', 'apr|april|अप्रैल|ஏப்ரல்',
  'may|मई|மே', 'jun|june|जून|ஜூன்', 'jul|july|जुलाई|ஜூலை', 'aug|august|अगस्त|ஆகஸ்ட்',
  'sep|sept|september|सितंबर|செப்டம்பர்', 'oct|october|अक्टूबर|அக்டோபர்', 'nov|november|नवंबर|நவம்பர்', 'dec|december|दिसंबर|டிசம்பர்',
];
const SLOT_WORDS = [
  ['afternoon', 'afternoon|after noon|noon|dopahar|dopehar|dopeher|dopahr|duphar|lunch time|दोपहर|madhiyam|mathiyam|matiyam', 'மதியம்|மதிய|பிற்பகல்|மத்தியானம்'],
  ['morning', 'morning|mrng|mrning|subah|subha|subeh|savere|sawere|सुबह|सवेरे|kaalai|kaalaila|kalaila', 'காலை'],
  ['evening', 'evening|eve|evng|tonight|night|shaam|sham|shyam|raat|rat|शाम|रात|maalai|malai|saayangaalam|sayangalam', 'மாலை|சாயங்காலம்|சாயந்திரம்|இரவு'],
];

const all = (t, re) => [...t.matchAll(re)].map((m) => ({ at: m.index, end: m.index + m[0].length, m }));

const NEG_AFTER =
  /^[\s,]*(?:ko |ke |ka |mein |me |को |में )?(?:tak |तक |வரை|nahi|nahin|nhi|nai|mat|not possible|won't work|wont work|doesn't work|is not|isn't|no |नहीं|नही|मत|வேண்டாம்|முடியாது|இல்லை)/u;
const PAST_AFTER = /^[^.,।!?]{0,40}?(?:nahi|nahin|nhi|नहीं|नही)\s*(?:tha|thi|the|था|थी|थे|hu|hun|hoon|hoga|rahunga|rahungi|rahenge|milunga|हूं|रहूंगा|रहूंगी)/u;
const NEG_BEFORE = /(?:\bnot|\bno|n't|\bnot at home|\bnot home|\bnot available|\binstead of|\btill|\buntil|\bupto|\bup to|\bexcept|\bbusy|\baway)\s*(?:on |in the |the |at |for |come |deliver |do )*$/u;
const AWAY_AFTER = /^[^.,।!?]{0,12}?(?:i am|i'm|i will|i'll|we are|we)\s*(?:be )?(?:not|busy|away|out)/u;

function usable(t, hits) {
  return hits.filter(({ at, end }) => {
    const after = t.slice(end);
    return !(NEG_AFTER.test(after) || PAST_AFTER.test(after) || AWAY_AFTER.test(after) || NEG_BEFORE.test(t.slice(0, at)));
  });
}
const CORRECTION = any(rx('sorry|actually|no wait|wait|instead|rather|nahi nahi|nahin nahin|balki|नहीं नहीं|बल्कि'), ta('மன்னிக்கவும்'));
/** First mention wins, unless the customer corrected themselves ("tomorrow, sorry, day after"). */
function choose(t, hits) {
  if (!hits.length) return null;
  hits.sort((a, b) => a.at - b.at);
  const last = hits[hits.length - 1];
  return hits.length > 1 && CORRECTION(t.slice(hits[0].end, last.at)) ? last : hits[0];
}

export function parseDate(t, now) {
  const today = istDate(now);
  let rest = t;
  const hits = [];
  const take = (re, toDate) => {
    for (const h of all(rest, re)) {
      const date = toDate(h.m);
      if (date) hits.push({ ...h, date });
    }
    rest = rest.replace(re, (m) => ' '.repeat(m.length)); // so "day after tomorrow" is not also "tomorrow"
  };
  const numWord = { one: 1, ek: 1, एक: 1, two: 2, do: 2, दो: 2, three: 3, teen: 3, तीन: 3, இரண்டு: 2, மூன்று: 3 };
  const n = (s) => numWord[s] ?? Number(s);
  take(/(?:after|in)\s+(\d{1,2}|one|two|three)\s+days?/gu, (m) => addDays(today, n(m[1])));
  take(/(\d{1,2}|two|three|ek|do|teen|एक|दो|तीन)\s*(?:days? (?:later|baad)|din (?:baad|ke baad|bad)|दिन (?:बाद|के बाद))/gu, (m) => addDays(today, n(m[1])));
  take(/(\d{1,2}|இரண்டு|மூன்று)\s*நா(?:ள்|ட்கள்)\s*(?:கழித்து|பிறகு)/gu, (m) => addDays(today, n(m[1])));
  take(/(?:next|agle|अगले|அடுத்த)\s+(?:week|hafte|हफ्ते|வாரம்)/gu, () => addDays(today, 7));

  const dayMonth = (d, mo) => {
    if (d < 1 || d > 31 || mo < 0 || mo > 11) return null;
    const y = Number(today.slice(0, 4));
    const iso = (yy) => `${yy}-${String(mo + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return iso(y) < addDays(today, -60) ? iso(y + 1) : iso(y);
  };
  MONTHS.forEach((names, mo) => {
    const w = norm(names);
    take(new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?(?:${w})(?![\\p{L}\\p{M}])`, 'gu'), (m) => dayMonth(Number(m[1]), mo));
    take(new RegExp(`(?<![\\p{L}\\p{M}])(?:${w})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)`, 'gu'), (m) => dayMonth(Number(m[1]), mo));
  });
  take(/(?<![\d/-])(\d{1,2})[/-](\d{1,2})(?:[/-]\d{2,4})?(?![\d/-])/gu, (m) => (Number(m[2]) > 12 ? null : dayMonth(Number(m[1]), Number(m[2]) - 1)));
  take(/(?<!\d)(\d{1,2})(?:st|nd|rd|th|\s*(?:tarikh|taarikh|tareekh|तारीख|ஆம் தேதி|தேதி))(?![\p{L}\p{M}])/gu, (m) => {
    const d = Number(m[1]);
    for (let i = 0; i < 31; i++) if (Number(addDays(today, i).slice(8)) === d) return addDays(today, i);
    return null;
  });

  for (const [off, w, tam] of DATE_WORDS) {
    take(rx(w, 'gu'), () => addDays(today, off));
    take(ta(tam, 'gu'), () => addDays(today, off));
  }
  WEEKDAYS.forEach(([w, tam], wd) => {
    const next = addDays(today, (wd - weekday(today) + 7) % 7);
    take(rx(w, 'gu'), () => next);
    take(ta(tam, 'gu'), () => next);
  });

  let good = usable(t, hits);
  // "I was not home today, come tomorrow": today is usually context, not the request.
  if (good.length > 1 && good.some((h) => h.date !== today)) good = good.filter((h) => h.date !== today);
  return choose(t, good)?.date ?? null;
}

export function parseSlot(t) {
  const hits = [];
  for (const [slot, w, tam] of SLOT_WORDS) {
    for (const h of [...all(t, rx(w, 'gu')), ...all(t, ta(tam, 'gu'))]) hits.push({ ...h, slot });
  }
  // "afternoon" contains no "noon" hit because of word boundaries; explicit words beat clock times.
  const word = choose(t, usable(t, hits));
  if (word) return word.slot;
  const time =
    /(?<![\d:/-])(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m|p\.m|baje|bje|बजे|மணி|o'?clock)/u.exec(t) ??
    /(?:after|before|by|around|between|till|until)\s+(\d{1,2})(?::(\d{2}))?(?!\d)(?!\s*(?:days?|din))/u.exec(t);
  if (!time) return null;
  let h = Number(time[1]);
  if (h > 23) return null;
  const mer = time[3] ?? '';
  if (mer.startsWith('p') && h < 12) h += 12;
  else if (mer.startsWith('a') && h === 12) h = 0;
  else if (!/^[ap]/.test(mer) && h >= 1 && h <= 7) h += 12;
  return h < 12 ? 'morning' : h < 16 ? 'afternoon' : 'evening';
}

/** TMS rule: today to 3 days ahead, never Sunday; and a slot that has not already passed today. */
export function checkSlot(date, slot, now) {
  const today = istDate(now);
  const ok = (d) => weekday(d) !== 0 && !(d === today && slot && istHour(now) >= { morning: 10, afternoon: 14, evening: 18 }[slot]);
  const nextFrom = (d) => {
    for (let i = 0; i <= 3; i++) {
      const c = addDays(d < today ? today : d, i);
      if (c <= addDays(today, 3) && ok(c)) return c;
    }
    for (let i = 3; i >= 0; i--) if (ok(addDays(today, i))) return addDays(today, i);
  };
  if (date < today) return { ok: false, why: 'past', suggest: nextFrom(today) };
  if (date > addDays(today, 3)) return { ok: false, why: 'far', suggest: nextFrom(addDays(today, 3)) };
  if (weekday(date) === 0) return { ok: false, why: 'sunday', suggest: nextFrom(date) };
  if (!ok(date)) return { ok: false, why: 'past', suggest: nextFrom(addDays(today, 1)) };
  return { ok: true };
}

// ---------- address ----------
const HINT = /(?:flat|house|plot|door|floor|tower|block|sector|lane|gali|street|road|cross|stage|nagar|colony|apartments?|apts?|society|layout|extension|enclave|vihar|marg|villa|makan|makaan|building|bldg|chowk|phase|ward|मकान|फ्लैट|प्लॉट|गली|रोड|नगर|कॉलोनी|सेक्टर|तल|வீடு|தெரு|சாலை|நகர்|குறுக்கு)/iu;
const LEAD_IN = [
  /^[^,:]*?(?:full|new|correct|right|sahi|naya|my|mera|complete)\s+(?:address|pata)\s*(?:is|hai|:|-)*\s*/iu,
  /^[^,]*?(?:सही पता|नया पता|मेरा पता|पूरा पता)\s*(?:है|:|-)*\s*/u,
  /^[^,]*?(?:address|house no|house number|ghar ka number|pata)\s[^,.]*?(?:wrong|incorrect|missing|galat|incomplete|adhura)[^,.]*[.,:!]\s*/iu,
  /^[^,]*?पता\s[^,।.]*गलत[^,।.]*[।.,:]\s*/u,
  /^[^,]*?முகவரி\s*(?:தவறு|தவறானது|:)[^,.]*?[.,:]?\s+/u,
  /^(?:சரியான முகவரி|என் முகவரி|புதிய முகவரி)\s*[:-]?\s*/u,
  /^(?:it is|it's|its|yeh hai|ye hai|please deliver (?:to|at)|deliver (?:to|at)|address|pata|पता|sorry|yes|haan|no|ok)\s*[,:.-]?\s+/iu,
];
const PIN_LABEL = '(?:pin\\s*code|pincode|pin|zip\\s*code|zip|पिन\\s*कोड|पिन|பின்\\s*கோடு|பின்கோட்|பின்)';
const CITIES = 'mumbai|pune|delhi|new delhi|lucknow|hyderabad|bengaluru|bangalore|chennai|coimbatore|patna|jaipur|kolkata|gurugram|gurgaon|noida|ahmedabad|madurai';

export function parsePincode(raw) {
  const s = raw.replace(/(?:\+?91[\s-]?)?(?<!\d)[6-9]\d{9}(?!\d)/g, ' '); // a phone number is not a pincode
  const labelled = new RegExp(`${PIN_LABEL}[^\\d\\n]{0,14}?(\\d(?:[ -]?\\d){2,8})(?!\\d)`, 'iu').exec(s);
  if (labelled) {
    const d = labelled[1].replace(/\D/g, '');
    return { value: d, valid: /^[1-9]\d{5}$/.test(d), text: labelled[0] };
  }
  const plain = [...s.matchAll(/(?<!\d)([1-9]\d{2}\s?\d{3})(?!\d)/g)].pop();
  if (plain) return { value: plain[1].replace(/\s/g, ''), valid: true, text: plain[0] };
  // A bare 4, 5, 7 or 8 digit number at the end of an address is a mistyped pincode.
  const tail = /(?:^|[,\s-])(\d{4,5}|\d{7,8})(?:\s*(?:hai|है|is it|only))?[\s.।!]*$/u.exec(s);
  if (tail) return { value: tail[1], valid: false, text: tail[1] };
  return null;
}

const tidy = (s) => s.replace(/\s+/g, ' ').replace(/(?:\s*,\s*)+/g, ', ').replace(/^[\s,.:;।-]+|[\s,.:;।-]+$/gu, '').trim();

// India Post prefixes for the cities Dellivery's pilot covers; the pincode decides the city, not the old address.
const PIN_CITY = { 110: 'Delhi', 122: 'Gurugram', 201: 'Noida', 226: 'Lucknow', 302: 'Jaipur', 380: 'Ahmedabad', 400: 'Mumbai', 411: 'Pune', 500: 'Hyderabad', 560: 'Bengaluru', 600: 'Chennai', 625: 'Madurai', 641: 'Coimbatore', 700: 'Kolkata', 800: 'Patna' };
export const cityFor = (pin, known) => PIN_CITY[pin.slice(0, 3)] ?? (known?.pincode?.slice(0, 3) === pin.slice(0, 3) ? known.city : null);

/** Splits "Flat 302, Shanti Apartments, near SBI ATM, pincode 560038" into fields. */
export function parseAddress(raw, { expecting = false } = {}) {
  let s = String(raw).replace(/\s+/g, ' ').trim();
  const pin = parsePincode(s);
  const looks = (HINT.test(s) && /\d/.test(s.replace(pin?.text ?? '\0', ''))) || (pin && s.length > 25 && s.includes(','));
  if (!looks && !expecting) return pin ? { pin } : null;

  if (pin) s = s.replace(pin.text, ' , ');
  s = s.replace(new RegExp(`${PIN_LABEL}\\s*(?:hai|है|is)?`, 'giu'), ' ');
  s = s.replace(/(?:(?:my |mera )?(?:call|phone|mobile|contact|ph|no|number)\W*(?:me |is |no |number |on |at |hai )*\W*)?(?:\+?91[\s-]?)?(?<!\d)[6-9]\d{9}(?!\d)/giu, ' ');
  s = s.replace(/(?:there is )?(?:no|koi|कोई)\s+(?:nearby\s+)?(?:landmark|लैंडमार्क)(?:\s+(?:nahi|nahin|नहीं)(?:\s+(?:hai|है))?)?|landmark\s+(?:nahi|none|no)(?:\s+hai)?/giu, ' , ');
  for (let i = 0; i < 3; i++) for (const re of LEAD_IN) s = s.replace(re, '');

  let landmark = null;
  const grab = (re) => {
    if (landmark) return;
    const m = re.exec(s);
    if (m && tidy(m[1])) {
      landmark = tidy(m[1]);
      s = s.slice(0, m.index) + ' , ' + s.slice(m.index + m[0].length);
    }
  };
  grab(/(?:^|[,.\s])(?:near by|nearby|near|opposite to|opposite|opp\.?|behind|beside|next to|in front of|landmark|लैंडमार्क|லேண்ட்மார்க்)\s*(?:is|hai|है|:|-)*\s*((?:near |opposite |behind )?[^,.।]+)/iu);
  grab(/([^,.।]+?)\s+(?:ke paas|ke pas|ke samne|ke saamne|ke peeche|ke piche|ke bagal|के पास|के सामने|के पीछे|के बगल|அருகில்|அருகே|எதிரில்|பக்கத்தில்|பின்னால்|kitta|pakkathula)(?:\s+(?:mein|में|hai|है))?/iu);
  if (landmark) landmark = tidy(landmark.replace(/\s+(?:hai|है)$/u, '').replace(/^(?:near by|nearby|near)\s+/iu, ''));

  let city = null;
  // "..., 560038. Deliver tomorrow evening": the delivery time is not part of the address.
  const isTiming = (p) => !HINT.test(p) && Boolean(parseSlot(norm(p)) || parseDate(norm(p), new Date()));
  const parts = tidy(s).split(/[,।]|\.(?=\s)/).map((p) => tidy(p)).filter((p) => p && !isTiming(p));
  const kept = parts.filter((p, i) => {
    if (i > 0 && new RegExp(`^(?:${CITIES})$`, 'i').test(p)) return (city = p), false;
    return !/^(?:hai|है|and|aur|और|please|thanks|is|yes|sorry|ok)$/iu.test(p);
  });
  const line1 = kept.join(', ');
  return { pin, landmark, city, line1: line1 && (HINT.test(line1) || /\d/.test(line1) || expecting) ? line1 : null };
}

// ---------- intents ----------
const STOP = any(
  /^\W*(?:please |plz |pls )?stop(?: it| this| now| please| all| pls)?\W*$/u,
  rx('unsubscribe|opt out|opt-out|optout|remove my number|remove me|do not contact(?: me)?|don\'?t contact(?: me)?|do not disturb|dnd|block me'),
  /stop\s+(?:\w+\s+){0,2}?(?:messag|msg|text|sms|contact|whatsapp|send|bhej|chat|karo|kar do)/u,
  /(?:do not|don'?t|dont|never)\s+(?:\w+\s+)?(?:messag|msg|text|whatsapp|send)\w*(?!\s+(?:it|the (?:order|parcel|package)))/u,
  /(?:messag\w*|msg\w*|sms|bhejna|bhejne)\s+(?:\w+\s+){0,2}?(?:band|bandh|mat|stop|na)(?:\s+(?:karo|kardo|kar do|kijiye|karen|bhejo|bhejna|karna)|\W|$)/u,
  /(?:mat|na)\s+(?:bhejo|bhejna|karo|karna)\s+(?:messag|msg)/u,
  /band\s+(?:karo|kar do|kijiye)\s+(?:\w+\s+){0,3}?(?:messag|msg|sms)/u,
  /stop\s+(?:bother|disturb|harass|spam)/u,
  /(?:मैसेज|मेसेज|संदेश|संपर्क)\s*(?:भेजना |करना |आना )?(?:बंद|मत|न |ना )/u,
  /(?:भेजना बंद|मत भेजो मैसेज|स्टॉप)/u,
  /(?:மெசேஜ்|செய்தி|மேசேஜ்|தகவல்)\S*\s*(?:\S+\s+)?(?:அனுப்பாதீர்கள்|அனுப்பாதே|அனுப்ப வேண்டாம்|வேண்டாம்|நிறுத்து)/u,
  /(?:அனுப்புவதை நிறுத்து|தொடர்பு கொள்ள வேண்டாம்|தொடர்பு கொள்ளாதீர்கள்|ஸ்டாப்)/u,
  /(?:message|msg)\s*(?:anupaathinga|anuppathinga|anupatheenga|anuppadhinga|venam|vendam)/u,
);
const SHOUTED_STOP = /(?:^|[^\p{L}])STOP(?![\p{L}])(?!\s+(?:WAST|ke paas|KE PAAS))/u;

const NOT_ORDERED = any(
  /(?:never|not|n't|didnt|no one|nobody)\s+(?:\w+\s+){0,3}?(?:order|bought|buy|purchas|place)/u,
  rx('not my order|isn\'?t mine|not mine|wrong person|mera nahi hai|mera order nahi|fake order'),
  /order\s+(?:hi\s+|ye\s+|yeh\s+)?(?:nahi|nahin|nhi|ni)\s*(?:kiya|kia|ki|tha|di|diya)/u,
  /(?:nahi|nahin|nhi)\s+(?:mangaya|mangwaya|manga|kiya\s+(?:tha\s+)?order)/u,
  /(?:maine|humne|मैंने|हमने)?.{0,20}(?:ऑर्डर|आर्डर)\s*(?:ही )?(?:नहीं|नही)|नहीं (?:मंगाया|मंगवाया)/u,
  /ஆர்டர்\s*(?:செய்யவில்லை|செய்யவே இல்லை|பண்ணவில்லை|பண்ணல|போடவில்லை|போடல)/u,
  /order\s*(?:pannala|panala|podala|seiyavillai)/u,
);
const REFUSE = any(
  /(?:don'?t|dont|do not|no longer|not)\s+(?:\w+\s+)?(?:want|need|interested|require)/u,
  /(?<!(?:not|n't|dont|mat)\s)(?<![\p{L}])(?:cancel|return (?:it|this|the|my)|send (?:it )?back|take (?:it )?back|reject)(?![\p{L}])/u,
  rx('refused|i refuse|mana kar diya|मना कर दिया'),
  /(?:nahi|nahin|nhi|nai)\s+(?:chahiye|chaiye|chahie|lena|lunga|lungi|leni)/u,
  /(?:chahiye|lena)\s+(?:hi\s+)?(?:nahi|nahin|nhi)/u,
  /(?:wapas|vapas|wapis|vapis)\s+(?:le|kar|bhej)(?!.{0,8}mat)/u,
  /(?:नहीं|नही)\s*(?:चाहिए|चाहिये|लेना|लूंगा|लूंगी)|(?:वापस|रद्द|कैंसल|कैंसिल)\s*(?:ले|कर|भेज|कीजिए)?/u,
  /(?:திருப்பி அனுப்பு|திருப்பி எடு|ரத்து செய்|கேன்சல்|இனி வேண்டாம்|எனக்கு வேண்டாம்|இது வேண்டாம்|பொருள் வேண்டாம்|ஆர்டர் வேண்டாம்)/u,
  /^(?:எனக்கு )?வேண்டாம்[\s.!]*$/u,
  rx('enakku vendam|enaku venam|venda|vendam|venaam|thiruppi anuppunga'),
);
const KEEP = any(
  /(?:don'?t|dont|do not)\s+(?:cancel|return|send (?:it )?back|reject)/u,
  /(?:cancel|wapas|return)\s+(?:\w+\s+)?(?:mat|nahi|na)\s*(?:karo|kare|karna|bhejo|karein)?/u,
  /(?:रद्द|वापस|कैंसल|कैंसिल)\s*(?:मत|न |नहीं)/u,
  /(?:ரத்து செய்ய வேண்டாம்|திருப்பி அனுப்ப வேண்டாம்|ரத்து செய்யாதீர்கள்|திருப்பி அனுப்பாதீர்கள்)/u,
  /(?:brother|sister|wife|husband|son|daughter|mother|father|mom|dad|bhai|behen|pati|patni|biwi|beta|beti|भाई|बहन|पति|पत्नी|बेटे|बेटी|தம்பி|அண்ணன்|அக்கா|தங்கை|மனைவி|கணவர்|மகன்|மகள்)\S*\s+(?:\S+\s+){0,3}?(?:order(?:ed)?\b(?!\s*(?:nahi|not))|ordered|kiya|mangaya|किया|मंगाया|ஆர்டர் செய்த)/u,
);
const WANT = any(
  /(?:i|we)\s+(?:do\s+|still\s+|really\s+)*(?:want|need)(?!\s+(?:a\s+)?(?:refund|discount|to (?:cancel|return)|\d+%))/u,
  rx('still want|want it|deliver it|deliver again|send it again|send again|redeliver|re-deliver|re deliver|bhej do|bhej dijiye|bhejo|le aao|chahiye|chaiye|aa jao|aa jaiye|dobara bhej\\S*|phir se bhej\\S*'),
  /(?:चाहिए|चाहिये|भेज दो|भेज दीजिए|भेजिए|भेज दीजिये|ले आओ|आ जाइए|आ जाओ)/u,
  /(?:(?<!ப்ப )வேண்டும்|அனுப்புங்கள்|வாருங்கள்|வாங்க|கொண்டு வாருங்கள்|கொண்டுவாருங்கள்)/u,
  rx('venum|vendum|anuppunga|anupunga|vaanga|kondu vaanga'),
);
const PREPAID = any(
  rx('upi|card se|prepaid|pre-paid|pre paid|gpay|google pay|phonepe|phone pe|paytm|net ?banking|payment link|pay link|pay online|online pay|online payment|pay now|pay by card|credit card|debit card'),
  /(?:pay|payment|paid|paisa|paise)\s+(?:\w+\s+){0,3}?(?:online|card|link)|online\s+(?:\w+\s+){0,2}?(?:pay|paise|de|kar)/u,
  /(?:ऑनलाइन|यूपीआई|गूगल पे|फोनपे|पेमेंट लिंक|कार्ड से)/u,
  /(?:ஆன்லைன|யுபிஐ|ஜிபே|கூகுள் பே|லிங்க் அனுப்பு|கார்டு)/u,
);
const NOT_PREPAID = any(
  /(?:don'?t|dont|cannot|can'?t|not|no|won'?t)\s+(?:\w+\s+){0,3}?(?:upi|online|prepaid|gpay)/u,
  /(?:online|upi|gpay|ऑनलाइन)\s+(?:\S+\s+){0,2}?(?:nahi|nahin|nhi|नहीं|வேண்டாம்|முடியாது)/u,
);
const MONEY = any(
  /(?:discount|cashback|cash back|coupon|voucher|offer|free (?:delivery|gift|shipping)|refund|compensat|\d+\s?%|percent|off de|kam kar|kam karo|cheaper|reduce (?:the )?(?:price|amount)|price kam|less price|chhoot|chhut|chut do|paisa wapas|paise wapas|money back)/u,
  /(?:छूट|डिस्काउंट|रिफंड|पैसे वापस|पैसा वापस|कैशबैक|कम करो|कम कर|मुआवजा)/u,
  /(?:தள்ளுபடி|டிஸ்கவுண்ட்|பணத்தை திருப்பி|பணம் திரும்ப|ரீஃபண்ட்|ரீபண்ட்|கேஷ்பேக்|விலை குறை|இலவச)/u,
  rx('thallupadi'),
);
const ABUSE = any(
  rx('idiots?|useless|stupid|fools?|bloody|fuck\\S*|f\\*+k?\\S*|shit|bastards?|asshole|scammers?|frauds?|chor|go to hell|worst|pathetic|shut up|nonsense|rubbish|moron\\S*|bekaar|bekar|bakwas|bakwaas|pagal|paagal|gadha|gadhe|gadhon|kutte|kutta|kamine|kamina|saale|saala|harami|haramkhor|chutiy\\S*|madarch\\S*|bhench\\S*|behench\\S*|bhosd\\S*|mc|bc|gaand\\S*|dimaag mat|dimag mat|pareshan mat|leave me alone|nikamme|wasting my time|waste of time'),
  rx('बेकार|पागल|गधे|गधा|गधों|कुत्ते|कुत्ता|कमीने|कमीना|साले|साला|हरामी|चूतिया|चूतिये|बकवास|निकम्मे|चोर|मूर्ख|मूर्खों|परेशान मत|दिमाग मत'),
  /(?:பயனற்ற|முட்டாள்|தொல்லை|நாயே|நாய்கள்|மோசமான|பைத்திய|திருடர்|கேவல|மடையன்|சனியன்|போடா)/u,
  /(?:baar baar|bar bar|बार बार).{0,20}(?:kyun|kyu|kyon|क्यों)/u,
  rx('muttal|loosu|mokka|poda|thollai'),
);
const HUMAN = any(
  /(?:talk|speak|connect|transfer|chat)\s+(?:\w+\s+){0,3}?(?:human|agent|person|someone|executive|manager|representative|supervisor|team)/u,
  rx('customer care|customer support|real person|human please|call me|call me back|call karo|call kar(?:o|iye|ein)?|phone karo|baat karao|baat karni hai|baat karwao|insaan|manager'),
  /(?:बात कर(?:नी|ना|ाओ|ाइए|वाओ|वाइए)|कॉल कर|फोन कर|कस्टमर केयर|इंसान|मैनेजर)/u,
  /(?:பேச வேண்டும்|பேசணும்|கால் பண்ணு|அழைக்கவும்|போன் செய்யுங்கள்|கஸ்டமர் கேர்)/u,
);
const CLAIM = any(
  /(?:already|pehle hi)\s+(?:\w+\s+)?(?:paid|received|got|delivered|mil gaya|mil gya|pay kar)/u,
  /(?:i|we)\s+(?:have\s+)?(?:received|got) (?:it|the|my)/u,
  /(?:order|parcel|package|saman|samaan|पार्सल|ऑर्डर|सामान)\s*(?:to )?(?:mil gaya|mil gya|mil chuka|मिल गया|मिल चुका)/u,
  /(?:already deliver|पहले ही मिल|ஏற்கனவே (?:கிடைத்த|பணம்|வாங்கி|செலுத்தி)|கிடைத்துவிட்டது)/u,
);
const DISPUTE = any(
  /(?:delivery (?:boy|guy|man|agent)|courier|driver|rider)\s+(?:\w+\s+){0,3}?(?:never|did not|didn'?t|rude|abus|asked (?:for|me|extra)|aaya hi nahi|nahi aaya|lied)/u,
  rx('wrong number|galat number|गलत नंबर'),
  /தவறான (?:எண்|நம்பர்)/u,
  /(?:no ?one|nobody)\s+(?:came|called|visited|rang)|koi (?:nahi|nhi) aaya|कोई नहीं आया|யாரும் வரவில்லை/u,
);
const WHO = any(
  /why (?:are|r|do|did) (?:you|u|i).{0,20}(?:messag|text|contact|get)/u,
  /(?:who (?:is|are) (?:this|you)|which (?:company|brand|order|product|item)|what (?:order|product|item|parcel|is this|did i)|is this (?:a )?(?:scam|fraud|spam|real|genuine)|how much|what(?:'s| is) the (?:amount|price|total)|where is my)/u,
  /(?:kaun (?:hai|ho|bol)|kaunsa (?:order|product|saman)|konsa (?:order|product)|kya order|kitna (?:paisa|amount|dena|hai)|kitne (?:paise|ka))/u,
  /(?:कौन (?:है|हो|बोल|सा)|कितना|कितने)/u,
  /(?:யார் (?:நீங்கள்|இது|பேசு)|எந்த (?:ஆர்டர்|பொருள்)|எவ்வளவு|என்ன ஆர்டர்)/u,
);
const ADDRESS_CHANGE = any(
  /(?:address|house no|house number|pata|pincode|pin code|location)\s+(?:\w+\s+){0,3}?(?:wrong|incorrect|galat|change|missing|incomplete|badal|update|adhura)/u,
  /(?:wrong|incorrect|galat|change|new|update|different|naya|dusra|another)\s+(?:\w+\s+){0,2}?(?:address|pata|pincode)/u,
  /(?:shifted|moved)\s+(?:to|house|home)|ghar badal/u,
  /पता\s*(?:\S+\s+)?(?:गलत|बदल|अधूरा)|(?:गलत|नया) पता/u,
  /முகவரி\S*\s*(?:\S+\s+)?(?:தவறு|மாற்ற|மாறி)|புதிய முகவரி/u,
);
const ANYTIME = any(rx('any ?time|whenever|any day|any slot|kabhi bhi|kisi bhi (?:time|waqt|din)|कभी भी|किसी भी (?:समय|दिन)|asap|as soon as possible|jaldi|जल्दी|eppo venalum'), ta('எப்போது வேண்டுமானாலும்|எப்போதும்|சீக்கிரம்|எந்த நேரமும்'));
const CASH_READY = any(/(?:cash|paise|paisa|money)\s+(?:is |hai |ab |now )*(?:ready|arranged|hai|available|rakh)/u, /(?:कैश|नकद|पैसे)\s*(?:तैयार|है अब|रख)/u, /பணம் (?:தயார|இருக்கிறது|ரெடி)/u);
const OFF_TOPIC = any(
  rx('match|cricket|ipl|score|weather|joke|news|movie|song|election|recommend|suggest|मैच|क्रिकेट|मौसम|चुटकुला|फिल्म|गाना'),
  ta('மேட்ச்|கிரிக்கெட்|வானிலை|ஜோக்|படம்|பாட்டு|செய்திகள் என்ன'),
);
const ADDRESS_OK = any(/(?:address|pata|पता|முகவரி)\s+(?:is |to |bilkul |already )*(?:correct|right|fine|same|sahi|theek|thik|सही|ठीक|சரி)/u);
const THANKS = any(rx('thanks|thank you|thankyou|thx|dhanyavad|dhanyawad|shukriya|धन्यवाद|शुक्रिया|nandri|bye'), ta('நன்றி'));
const NO_LANDMARK = any(/(?:no|koi|कोई)\s+(?:\w+\s+)?landmark|landmark\s+(?:nahi|none|no)|^(?:no|none|nahi|nahin|na|nil|नहीं|इल्लै|இல்லை)\W*$/u);
const SAME_PIN = any(/(?:pin|pincode|pin code|पिनकोड|பின்கோடு).{0,14}(?:same|wahi|sahi|correct|right|वही|सही|சரி|அதே)|(?:same|wahi|वही|அதே)\s+(?:pin|पिन|பின்)/u);

const NO = any(
  rx('no|nope|nah|not correct|not right|wrong|incorrect|galat|galt|nahi|nahin|nhi|sahi nahi|nahi nahi|गलत|नहीं|नही|ना|illa|illai|thappu'),
  ta('இல்லை|தவறு|தப்பு|வேண்டாம்'),
);
const YES = any(
  rx('yes|yeah|yep|yup|yess+|ya|y|ok|okay|okey|k|sure|correct|right|confirm|confirmed|perfect|done|fine|great|go ahead|please do|sounds good|haan|haa+n?|han|ha|hanji|haanji|ji|sahi|theek|thik|theek hai|thik hai|bilkul|zaroor|हां|हाँ|हा|जी|सही|ठीक|बिल्कुल|aam|aama|aamaam|amam|seri|sari|saringa|correct hai'),
  ta('ஆம்|ஆமாம்|ஆமா|சரி|ஓகே|உறுதி'),
  /[👍✅👌]/u,
);

// ---------- language ----------
const TANGLISH = /(?<!\p{L})(?:naalai|nalai|naalaikku|nalaikku|naalaiku|vendam|venum|vendum|illai|illa|aama|aamaam|seri|enakku|enaku|anuppunga|anupunga|vaanga|panunga|pannunga|pannala|kaalaila|maalaila|nandri|epdi|enna|irukku|varunga|konjam)(?!\p{L})/u;
const HINGLISH = /(?<!\p{L})(?:hai|hain|nahi|nahin|nhi|kya|kyun|kyu|kal|parso|parson|subah|dopahar|shaam|sham|haan|ha|ji|mera|meri|mere|mujhe|maine|mai|main|aap|tum|bhej|bhejo|bhejna|karo|kardo|karna|kar|kiya|chahiye|chaiye|lunga|lena|wapas|sahi|galat|theek|thik|paas|ghar|pata|abhi|aaj|bhai|bhaiya|toh|phir|pehle|aur|baje|band|mat|gaya|raha|rahi|kaun|kaunsa|kitna|paise|paisa|achha|accha|batao|bolo|ko|ka|ki|ke|mein|tha|thi|ho|jao|do|liye)(?!\p{L})/gu;
const ENGLISH = /(?<!\p{L})(?:the|is|it|i|you|my|please|want|deliver|delivery|yes|no|correct|address|not|and|can|will|this|that|have|was|of|for|pay|send|come|what|when|who|never|don't|tomorrow|want|wrong|near|cancel|give)(?!\p{L})/gu;

/** Returns null when the text carries no signal ("OK", "STOP", "560038"), so the current language is kept. */
export function detectLang(text) {
  const t = norm(text);
  const count = (re) => (t.match(re) ?? []).length;
  const tamil = count(/[\u0b80-\u0bff]/g), deva = count(/[\u0900-\u097f]/g);
  if (tamil || deva) return tamil >= deva ? 'ta' : 'hi';
  if (TANGLISH.test(t)) return 'ta';
  const hin = count(HINGLISH), eng = count(ENGLISH);
  // "do", "main", "the", "ho" exist in both languages: a lone overlap must not flip an English sentence.
  if (hin && hin >= eng) return /^(?:do|main|ha|ho|band|kar|mat|ki|ko)$/.test(t.match(HINGLISH).join(' ')) && eng ? 'en' : 'hinglish';
  if (eng) return 'en';
  return null;
}

/** Everything the agent needs to know about one customer message. */
export function understand(raw, { now, expecting = null } = {}) {
  const t = norm(raw);
  const wantsAddress = ['address', 'line1', 'landmark', 'pincode'].includes(expecting);
  const address = parseAddress(raw, { expecting: false });
  const isAddress = Boolean(address?.line1);
  // Do not read "Morning Star Apartments" or "Sector 21" as a delivery time.
  const timeText = isAddress ? norm(raw.replace(address.line1, ' ').split(/[,]/).filter((p) => !address.line1.includes(p.trim())).join(',')).replace(norm(address.landmark ?? '\0'), ' ') : t;
  const refuseRaw = REFUSE(t), keep = KEEP(t), notOrdered = NOT_ORDERED(t);
  const pinOnly = address?.pin && !isAddress;
  const f = {
    lang: detectLang(raw),
    date: pinOnly ? null : parseDate(timeText, now),
    slot: pinOnly ? null : parseSlot(timeText),
    anytime: ANYTIME(t),
    address: address && (isAddress || address.pin || address.landmark) ? address : null,
    addressChange: ADDRESS_CHANGE(t),
    addressOk: ADDRESS_OK(t) && !ADDRESS_CHANGE(t),
    samePin: SAME_PIN(t),
    noLandmark: NO_LANDMARK(t),
    stop: STOP(t) || SHOUTED_STOP.test(raw),
    notOrdered: notOrdered && !keep,
    refuse: (refuseRaw || notOrdered) && !keep,
    keep,
    want: (WANT(t) && !refuseRaw) || keep,
    prepaid: PREPAID(t) && !NOT_PREPAID(t),
    notPrepaid: NOT_PREPAID(t),
    money: MONEY(t),
    abuse: ABUSE(t),
    human: HUMAN(t),
    claim: CLAIM(t),
    dispute: DISPUTE(t),
    who: WHO(t),
    cashReady: CASH_READY(t),
    thanks: THANKS(t),
    question: /\?|(?<!\p{L})(?:kya|क्या)(?!\p{L})/u.test(t),
  };
  // "Who won today's match?" mentions a day but asks for nothing. A delivery request in the same message still counts.
  if (OFF_TOPIC(t) && !f.want && !/deliver|courier|parcel|aana|bhej|डिलीवर|டெலிவரி/u.test(t)) f.date = f.slot = null;
  f.no = NO(t);
  f.yes = YES(t) && !f.no;
  f.wantsAddress = wantsAddress;
  f.recognised = Boolean(
    f.date || f.slot || f.anytime || f.address || f.addressChange || f.stop || f.refuse || f.want || f.prepaid || f.notPrepaid ||
      f.money || f.abuse || f.human || f.claim || f.dispute || f.who || f.addressOk || f.cashReady || f.thanks || f.yes || f.no || f.samePin,
  );
  return f;
}
