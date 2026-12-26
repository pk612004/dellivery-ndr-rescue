// The conversation state machine. Given the state and one customer message it returns
// what to say and what to write. It performs no writes itself: service.js does, after this returns.
import { clock } from './config.js';
import { addDays, checkSlot, cityFor, istDate, parseAddress, understand, weekday } from './nlu.js';
import { classify, mergeLlm } from './llm.js';
import { fmtDate, say } from './templates.js';

export const newState = () => ({ expecting: null, draft: {}, pending: null, done: [], misses: 0, badPins: 0 });

const opening = (reason) => (`open_${reason}`);
const KNOWN = ['CUSTOMER_NOT_REACHABLE', 'FUTURE_DELIVERY_REQUESTED', 'ADDRESS_ISSUE', 'COD_NOT_READY', 'CUSTOMER_REFUSED'];

export function openingText(lang, reason, vars) {
  return [say('hello', lang, vars), say(opening(KNOWN.includes(reason) ? reason : 'CUSTOMER_NOT_REACHABLE'), lang, vars), say('stop_hint', lang)].join(' ');
}

/**
 * @param state conversation state (JSON)
 * @param text  the customer's message
 * @param ctx   { lang, reason, vars, brand:{actions}, knownAddress, checkPincode(pin) }
 * @returns { state, lang, replies: string[], ops: [{op, payload}], status?, outcome?, inr }
 */
export async function step(prev, text, ctx) {
  const now = clock.now();
  const st = structuredClone(prev);
  const d = st.draft;
  let inr = 0;
  let f = understand(text, { now, expecting: st.expecting });

  // While collecting an address, plain text is the answer to our question, not small talk.
  const interrupts = f.stop || f.human || f.abuse || f.refuse || f.money || f.claim || f.prepaid;
  if (!interrupts && !st.pending) {
    const bare = (f.yes || f.no) && !f.noLandmark && text.trim().split(/\s+/).length <= 3; // "yes" is not a landmark
    if (st.expecting === 'pincode' && !f.recognised && !d.landmark && !/\d/.test(text) && !text.includes('?')) {
      f = { ...f, recognised: true, address: { pin: null, line1: null, landmark: text.trim().replace(/^(?:near by|nearby|near)\s+/i, '') } };
    } else if (st.expecting === 'landmark' && !f.address?.line1 && !bare) {
      const pin = f.address?.pin ?? null;
      const given = f.address?.landmark ?? text.replace(pin?.text ?? '\0', '').replace(/^[\s,.-]+|[\s,.-]+$/g, '').replace(/^(?:near by|nearby|near|landmark(?: is| hai)?)\s+/i, '');
      f = { ...f, recognised: true, date: null, slot: null, no: false, yes: false, address: { pin, line1: null, landmark: f.noLandmark ? '' : given || null } };
    } else if (st.expecting === 'line1' && !f.address?.line1 && !(f.yes || f.no || f.addressChange || f.who) && text.trim().length > 5 && !text.includes('?')) {
      const a = parseAddress(text, { expecting: true });
      if (a?.line1) f = { ...f, recognised: true, date: null, slot: null, address: a };
    }
  }

  // Addresses are handled by rules only; everything else unclear may be sent (masked) to the model.
  if (!f.recognised && !['line1', 'landmark', 'pincode'].includes(st.expecting)) {
    const ai = await classify(text, { expecting: st.pending ? 'yes or no to a confirmation' : st.expecting, weekday: fmtDate(istDate(now), 'en'), name: ctx.vars.name });
    if (ai) inr += ai.inr;
    if (ai?.result) f = mergeLlm(f, ai.result, (n) => addDays(istDate(now), n));
  }

  const facts = {
    by: f.viaLlm ? 'llm' : 'rules', day: f.date ?? null, slot: f.slot ?? null, pincode: f.address?.pin?.value ?? null,
    meaning: ['stop', 'abuse', 'human', 'notOrdered', 'refuse', 'keep', 'want', 'prepaid', 'money', 'addressChange', 'who', 'yes', 'no'].filter((k) => f[k]),
  };
  const lang = f.lang && ctx.brand.languages.includes(f.lang) ? f.lang : ctx.lang;
  const S = (k, v) => say(k, lang, { ...ctx.vars, ...v });
  const out = (replies, extra = {}) => ({ state: st, lang, replies: [].concat(replies).filter(Boolean), ops: [], inr, facts, ...extra });
  const end = (key, extra) => { st.pending = null; st.expecting = null; return out(S(key), extra); };
  const handover = (key = 'handover', why = 'asked_for_help') => end(key, { status: 'needs_ops', why });

  // 1. Things that end or leave the flow. STOP beats everything else in the message.
  if (f.stop) return end('opted_out', { ops: [{ op: 'opt-out', payload: {} }], status: 'opted_out', outcome: 'opted_out' });
  if (f.human || f.claim || f.dispute) return handover();

  const wantsDelivery = Boolean(f.date || f.slot || f.anytime || f.cashReady);
  const actionable = wantsDelivery || f.address || f.addressChange || f.prepaid || f.refuse || (st.pending && f.yes);
  if (f.abuse && !actionable) return end('close_politely', { status: 'closed', outcome: 'closed_politely' });

  const prefix = f.money ? S('no_promise') : null; // answered first, whatever else the message contains
  const did = (op) => st.done.includes(op);

  // 2. A finished shipment is never silently changed: a second write could double-book the courier.
  if (did('rto')) return wantsDelivery || f.want || f.address || f.prepaid ? handover('already_booked', 'change_after_rto') : out(prefix ?? S('thanks'));
  if (did('reattempt') && (wantsDelivery || f.refuse)) {
    const same = (!f.date || f.date === d.date) && (!f.slot || f.slot === d.slot) && !f.refuse;
    return same ? out([prefix, S('done_reattempt', d)]) : handover('already_booked', 'change_after_reattempt');
  }

  // 3. Return request. "Not mine" plus a delivery time means they do want it.
  if (f.refuse && !wantsDelivery) {
    if (!ctx.brand.actions.includes('rto')) return handover();
    st.pending = { ops: ['rto'], rtoReason: f.notOrdered ? 'Customer says not ordered' : 'Customer refused' };
    st.expecting = null;
    return out([prefix, confirmText()]);
  }

  // 4. Answer to our confirmation question.
  const newInfo = Boolean(f.address || f.prepaid && !st.pending?.ops.includes('prepaid') || (f.date && f.date !== d.date) || (f.slot && f.slot !== d.slot));
  if (st.pending && !newInfo && !f.keep) {
    if (f.yes && !f.money && !text.includes('?')) {
      const ops = st.pending.ops.map((op) => ({ op, payload: payloadFor(op) }));
      st.pending = null; st.expecting = null; st.misses = 0;
      return out([], { ops, status: 'resolved', outcome: outcomeOf(ops) });
    }
    if (f.no && !f.yes) {
      const wasRto = st.pending.ops[0] === 'rto';
      const hadAddress = st.pending.ops.includes('address');
      st.pending = null;
      if (wasRto) { st.expecting = 'when'; return out([S('not_returning') + ' ' + S('ask_when')]); }
      if (f.addressChange || (hadAddress && !st.draft.date)) { clearAddress(); st.expecting = 'line1'; return out(S('what_change') + ' ' + S('ask_line1')); }
      d.date = d.slot = null; d.prepaid = false;
      st.expecting = 'when';
      return out(S('what_change') + ' ' + S('ask_when'));
    }
    if (f.money || f.who) return out([prefix ?? S('who'), confirmText()]);
    if (!f.want && !wantsDelivery) return miss(confirmText());
    if (st.pending.ops[0] !== 'rto') return out([prefix, confirmText()]);
  }
  if (st.pending?.ops[0] === 'rto') st.pending = null; // they changed their mind and want it after all

  // 5. Merge new facts into the draft.
  const notes = [];
  if (f.prepaid) {
    if (!ctx.brand.actions.includes('prepaid')) return handover();
    if (did('prepaid')) return out([prefix, S('done_prepaid')]);
    d.prepaid = true;
  }
  if (f.notPrepaid || f.cashReady) d.prepaid = false;

  if (f.address || f.addressChange || f.samePin) {
    if (!ctx.brand.actions.includes('address')) return handover();
    d.wantsAddress = true;
    const a = f.address ?? {};
    if (f.address) d.addressDone = false; // a new correction after an earlier one is a new write
    if (a.line1) d.line1 = a.line1;
    if (a.landmark !== undefined && a.landmark !== null) d.landmark = a.landmark;
    if (a.city) d.city = a.city;
    if (f.noLandmark && !d.landmark) d.landmark = '';
    if (f.samePin && !a.pin && ctx.knownAddress?.pincode) d.pincode = ctx.knownAddress.pincode;
    if (a.pin) {
      if (!a.pin.valid) { d.pincode = null; notes.push(S('bad_pincode', { bad: a.pin.value })); st.badPins++; }
      else {
        const check = await ctx.checkPincode(a.pin.value);
        if (check.ok === false) { d.pincode = null; notes.push(S('unserviceable', { bad: a.pin.value })); st.badPins++; }
        else { d.pincode = a.pin.value; d.city = check.city ?? cityFor(d.pincode, ctx.knownAddress) ?? a.city ?? ''; }
      }
    }
    if (st.badPins >= 3) return handover('handover', 'pincode_failed');
    // A pincode alone corrects the pincode; the courier still needs the house and landmark.
    if (d.wantsAddress && !(d.line1 && d.landmark !== undefined && d.landmark !== null && d.pincode)) {
      if (f.date) d.date = f.date;
      if (f.slot) d.slot = f.slot;
      const need = !d.line1 ? 'line1' : !d.pincode ? 'pincode' : 'landmark';
      st.pending = null; st.expecting = need; st.misses = 0;
      return out([prefix, notes[0] ?? S(`ask_${need}`)]);
    }
  }

  if (f.date) d.date = f.date;
  if (f.slot) d.slot = f.slot;
  if (f.anytime && !d.slot) d.slot = 'morning';
  if (f.anytime && !d.date) d.date = addDays(istDate(now), 1);

  // 6. Do we have something to confirm?
  let ask = null;
  const pendingSlot = !did('reattempt') && (d.date || d.slot);
  if (pendingSlot) {
    if (!d.date) ask = ['date', S('ask_day', d)];
    else {
      const v = checkSlot(d.date, d.slot, now);
      if (!v.ok) {
        d.date = v.suggest;
        notes.push(S(`bad_${v.why}`));
        ask = d.slot ? null : ['slot', `${notes.pop()} ${S('ask_slot', d)}`];
        if (d.slot) {
          st.pending = { ops: listOps() }; st.expecting = null; st.misses = 0;
          const extra = st.pending.ops.length > 1 ? confirmText() : S('suggest', d);
          return out([prefix, `${notes.pop()} ${extra}`]);
        }
      } else if (!d.slot) ask = ['slot', S('ask_slot', d)];
    }
  }
  if (ask) { st.expecting = ask[0]; st.pending = null; st.misses = 0; return out([prefix, ask[1]]); }
  const ops = listOps();
  if (ops.length && (newInfo || f.want || wantsDelivery || f.prepaid || f.address || f.samePin)) {
    st.pending = { ops }; st.expecting = null; st.misses = 0;
    return out([prefix, confirmText()]);
  }

  // 7. No facts yet: answer, then steer back to the question that matters for this failure reason.
  if (f.money) return out(prefix);
  if (f.who) return out([S('who'), st.done.length ? null : nextQuestion()]);
  if (st.done.length && (f.yes || f.no || f.thanks || f.want)) return out(S('thanks'));
  if (f.want || f.yes || f.cashReady || f.notPrepaid || f.addressOk) {
    const collecting = ['line1', 'landmark', 'pincode'].includes(st.expecting) && !f.addressOk;
    const q = collecting ? st.expecting : ctx.reason === 'ADDRESS_ISSUE' && !f.addressOk ? 'line1' : 'when';
    st.expecting = q; st.misses = 0;
    return out(S(`ask_${q}`));
  }
  if (f.no) {
    // "No" to "Do you still want it?" is a return request; it still needs a confirmation.
    if (ctx.reason === 'CUSTOMER_REFUSED' && !st.expecting && ctx.brand.actions.includes('rto')) {
      st.pending = { ops: ['rto'], rtoReason: 'Customer refused' };
      return out(confirmText());
    }
    return miss(nextQuestion());
  }
  if (f.thanks) return out([S('thanks'), nextQuestion()]);
  if (st.done.length) return out(S('redirect'));
  return miss(nextQuestion());

  // ---- helpers that close over the draft ----
  function miss(question) {
    if (++st.misses >= 3) return handover('handover', 'not_understood');
    return out(`${S('redirect')} ${question}`);
  }
  function nextQuestion() {
    if (st.expecting === 'slot') return S('ask_slot', d);
    if (st.expecting === 'date') return S('ask_day', d);
    if (['line1', 'landmark', 'pincode'].includes(st.expecting)) return S(`ask_${st.expecting}`);
    return ctx.reason === 'ADDRESS_ISSUE' ? S('open_ADDRESS_ISSUE') : ctx.reason === 'COD_NOT_READY' ? S('open_COD_NOT_READY') : S('ask_when');
  }
  function clearAddress() { d.line1 = d.landmark = d.pincode = null; delete d.city; }
  function listOps() {
    const ops = [];
    if (d.wantsAddress && d.line1 && d.pincode && !d.addressDone) ops.push('address');
    if (d.prepaid && !did('prepaid')) ops.push('prepaid');
    if (d.date && d.slot && !did('reattempt')) ops.push('reattempt');
    return ops;
  }
  function confirmText() {
    return S('confirm', { list: st.pending.ops.map((op) => S(`item_${op}`, op === 'address' ? { ...payloadFor('address') } : d)).join('; ') });
  }
  function payloadFor(op) {
    if (op === 'reattempt') return { date: d.date, slot: d.slot, note: 'Confirmed by customer on chat' };
    if (op === 'address') return { line1: d.line1, landmark: d.landmark ?? '', city: d.city ?? ctx.knownAddress?.city ?? '', pincode: d.pincode };
    if (op === 'prepaid') return { mode: 'prepaid' };
    return { reason: st.pending.rtoReason };
  }
}

export const outcomeOf = (ops) => {
  const names = ops.map((o) => o.op);
  return names.includes('rto') ? 'rto' : names.includes('reattempt') ? 'reattempt' : names.includes('address') ? 'address_update' : 'prepaid';
};
