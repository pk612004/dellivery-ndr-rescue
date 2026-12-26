// Browser voice call: the page speaks the agent's replies and listens for the answer.
// The words go through the same agent as typed messages. Works best in Chrome; typing always works too.
import { $, api, el } from '/ui.js';
const TAG = { en: 'en-IN', hi: 'hi-IN', ta: 'ta-IN' };
const UI = {
  en: { ring: 'Dellivery is calling', yes: 'Answer', no: 'Decline', end: 'End call', speak: 'Speak now…', talk: 'Tap to speak', noMic: 'Voice input is not available here. Please type your reply below.', note: 'Automated call. Your browser may send your voice to its speech service, so please do not say your address, OTP or card details.' },
  hi: { ring: 'Dellivery से कॉल', yes: 'उठाएँ', no: 'काटें', end: 'कॉल समाप्त करें', speak: 'अब बोलिए…', talk: 'बोलने के लिए दबाएँ', noMic: 'यहाँ आवाज़ से जवाब नहीं हो सकता। कृपया नीचे लिखकर जवाब दें।', note: 'यह ऑटोमेटेड कॉल है। आपका ब्राउज़र आपकी आवाज़ अपनी स्पीच सेवा को भेज सकता है, इसलिए पता, OTP या कार्ड की जानकारी न बोलें।' },
  ta: { ring: 'Dellivery அழைக்கிறது', yes: 'எடுக்கவும்', no: 'நிராகரி', end: 'அழைப்பை முடி', speak: 'இப்போது பேசுங்கள்…', talk: 'பேச அழுத்தவும்', noMic: 'இங்கே குரல் பதில் இயலாது. கீழே டைப் செய்யுங்கள்.', note: 'இது தானியங்கி அழைப்பு. உங்கள் குரல் உலாவியின் பேச்சு சேவைக்கு செல்லலாம். முகவரி, OTP, கார்டு விவரங்களை சொல்ல வேண்டாம்.' },
};
const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
let live = null, shown = '';

function speak(text, lang) {
  return new Promise((done) => {
    if (!window.speechSynthesis) return done();
    const u = new SpeechSynthesisUtterance(text.replace(/\([^)]*\/[^)]*\)/g, ''));
    u.lang = TAG[lang];
    const voice = speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-').startsWith(lang));
    if (voice) u.voice = voice;
    u.onend = u.onerror = done;
    setTimeout(done, 2000 + text.length * 110); // some browsers never fire onend
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  });
}
const listen = (lang) => new Promise((done) => {
  const r = new Rec();
  r.lang = TAG[lang]; r.interimResults = false;
  let heard = '';
  r.onresult = (e) => { heard = e.results[0][0].transcript; };
  // Brave and some others expose the API but block the speech service behind it.
  r.onerror = (e) => { if (['network', 'not-allowed', 'service-not-allowed', 'audio-capture'].includes(e.error)) live && (live.noMic = true); };
  r.onend = () => done(heard);
  live.rec = r;
  try { r.start(); } catch { done(''); }
});

/** Typed replies during a call are read out too, so the call works without a microphone. */
export async function speakReplies(messages) {
  if (live && messages.length) { live.show(messages.join(' ')); await speak(messages.join(' '), live.lang()); }
}

export function showCall(id, call, reload) {
  const box = $('#call');
  if (!call) { if (!live) { box.hidden = true; shown = ''; } return; }
  if (live || shown === call.state) return;
  shown = call.state;
  let lang = call.lang;
  const t = () => UI[lang];
  const post = (action) => api(`/api/chat/${encodeURIComponent(id)}/call`, { method: 'POST', body: { action } });
  const status = el('p', { 'aria-live': 'polite' });
  box.hidden = false;

  const hangUp = async () => {
    live?.rec?.abort?.(); live = null; window.speechSynthesis?.cancel(); box.hidden = true; shown = '';
    await post('end').catch(() => {}); await reload();
  };
  const turn = async () => {
    if (!live) return;
    if (!Rec) { status.textContent = t().noMic; return; }
    talk.hidden = true; status.textContent = t().speak;
    const heard = await listen(lang);
    if (!live) return;
    if (live.noMic) { status.textContent = t().noMic; return; }
    if (!heard) { status.textContent = ''; talk.textContent = t().talk; talk.hidden = false; return; }
    status.textContent = `“${heard}”`;
    try {
      const { messages } = await api(`/api/chat/${encodeURIComponent(id)}`, { method: 'POST', body: { text: heard } });
      await reload();
      const now = await api(`/api/chat/${encodeURIComponent(id)}`);
      lang = now.call?.lang ?? lang;
      const say = messages.join(' ');
      if (!live) return;
      status.textContent = say;
      await speak(say, lang);
      if (['resolved', 'opted_out', 'closed', 'needs_ops'].includes(now.status) || !messages.length) return hangUp();
      if (now.call?.typed) { status.textContent = now.call.typeHint; await speak(now.call.typeHint, lang); return hangUp(); }
    } catch { status.textContent = t().noMic; talk.textContent = t().talk; talk.hidden = false; return; }
    return turn();
  };
  const talk = el('button', { hidden: true, onclick: turn }, t().talk);
  const connected = async () => {
    live = { show: (s) => { status.textContent = s; }, lang: () => lang };
    box.replaceChildren(el('strong', {}, 'Dellivery'), status, el('div', { class: 'row' }, talk, el('button', { class: 'red', onclick: hangUp }, t().end)));
    status.textContent = call.opening;
    await speak(call.opening, lang);
    if (call.typed) return hangUp();
    await turn();
  };
  if (call.state === 'answered') return connected(); // the page was reloaded during the call
  box.replaceChildren(el('strong', { class: 'ringing' }, t().ring), el('p', {}, t().note), el('div', { class: 'row' },
    el('button', { class: 'green', onclick: async () => { try { await post('answer'); await connected(); } catch { box.hidden = true; } } }, t().yes),
    el('button', { class: 'red', onclick: async () => { await post('decline').catch(() => {}); box.hidden = true; shown = ''; } }, t().no)));
}
