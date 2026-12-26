import { $, api, el, time } from '/ui.js';
import { sayings } from '/say.js';
const LABEL = {
  active: 'Active', needs_ops: 'Needs ops', pending_tms: 'Waiting for TMS', resolved: 'Resolved', closed: 'Closed', opted_out: 'Opted out',
  CUSTOMER_NOT_REACHABLE: 'Not reachable', ADDRESS_ISSUE: 'Address issue', FUTURE_DELIVERY_REQUESTED: 'Later delivery', CUSTOMER_REFUSED: 'Refused', COD_NOT_READY: 'Cash not ready',
  reattempt: 'Re-attempt booked', address_update: 'Address updated', prepaid: 'Switched to prepaid', rto: 'Return confirmed', closed_politely: 'Closed politely', closed_by_ops: 'Closed by ops',
  en: 'English', hinglish: 'Hinglish', hi: 'Hindi', ta: 'Tamil', live: 'Live', simulated: 'Simulated', eval: 'Eval hook',
  ndr_received: 'NDR received', conversation_started: 'Customer contacted', reminder_sent: 'Reminder sent', writeback_requested: 'Write to TMS requested', writeback_done: 'TMS updated',
  writeback_delayed: 'TMS not answering, will retry', writeback_rejected: 'TMS rejected the write', ops_takeover: 'Ops took over', ops_message: 'Ops sent a message', ops_release: 'Returned to agent', ops_closed: 'Closed by ops',
  call_started: 'Calling the customer', call_answered: 'Customer answered the call', call_declined: 'Customer declined the call', call_missed: 'Call not answered', call_ended: 'Call ended',
  stop: 'STOP', abuse: 'angry', human: 'With ops', notOrdered: 'says not ordered', refuse: 'does not want it', keep: 'wants to keep it', want: 'wants it', money: 'asks for money or discount', addressChange: 'address problem', who: 'asks who or what', yes: 'yes', no: 'no',
  address: 'Address', 'opt-out': 'Opt-out', no_reply: 'no reply after the reminder', not_understood: 'agent could not understand', asked_for_help: 'customer needs a person', change_after_reattempt: 'wants to change a booked re-attempt', change_after_rto: 'wants the parcel after confirming a return', pincode_failed: 'pincode failed 3 times',
};
const label = (k) => LABEL[k] ?? LABEL[String(k).replace(/^status_/, '')] ?? k;
const state = { page: 1, filters: {}, open: null, tab: 'why', sig: '' };
const note = (t) => { $('#note').textContent = t; };
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { if (e.status === 401) return showLogin(); note(e.message); } };
const inr = (n) => (n === null || n === undefined ? '–' : '₹' + n.toFixed(2));
const dur = (s) => (s === null ? '–' : s < 60 ? Math.round(s) + ' s' : s < 3600 ? Math.round(s / 60) + ' min' : (s / 3600).toFixed(1) + ' h');

async function showLogin() {
  $('#app').hidden = true; $('#login').hidden = false;
  const { demoPassword } = await api('/api/login');
  welcome();
  $('#hint').hidden = !demoPassword;
  if (demoPassword) $('#hint').replaceChildren(el('div', { class: 'grow' }, el('span', {}, 'Demo password'), el('b', {}, demoPassword)), el('button', { type: 'button', onclick: () => { $('#pw').value = demoPassword; $('#pw').focus(); } }, 'Fill it in'));
}
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await api('/api/login', { method: 'POST', body: { password: $('#pw').value } }); $('#loginErr').textContent = ''; await boot(); } catch (err) { $('#loginErr').textContent = err.message; }
});
const GLYPH = { en: 'A', hinglish: 'Hi', hi: 'अ', ta: 'த' }; // the script the customer writes in
/** Round avatar: the customer's initials, with the script they write in as a small badge. */
const face = (name, lang) => el('span', { class: 'glyph', title: `Writes in ${label(lang)}` }, name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase(), el('i', {}, GLYPH[lang]));
const QUEUES = [['', 'All chats'], ['needs_ops', 'Needs ops'], ['human', 'With ops'], ['active', 'Active'], ['pending_tms', 'Waiting for TMS'], ['resolved', 'Resolved'], ['closed', 'Closed'], ['opted_out', 'Opted out']];
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const bar = (share) => el('span', { class: 'bar' }, el('i', { style: `width:${share}%` }));

// Hub view fills the page with the 3D floor; desk view shrinks it to a strip that follows the open chat's parcel.
const view = (v) => { document.body.dataset.view = v; hub?.near(v === 'desk'); $('#toHub').setAttribute('aria-pressed', String(v === 'hub')); $('#toDesk').setAttribute('aria-pressed', String(v === 'desk')); };
let hub = null;
const BAY_NAME = { belt: 'Waiting for a reply', ops: 'Ops desk', rescued: 'Rescued', back: 'Going back', closed: 'Closed' };
/** Jump to the chats behind a number: the list then shows exactly the ones that were counted. */
const only = (k, v) => { for (const x of ['status', 'bay', 'replied', 'reason', 'outcome', 'lang', 'q']) delete state.filters[x]; view('desk'); setFilter(k, v); };
async function loadHub() {
  try {
    const { createHub } = await import('/hub.js');
    const onParcel = (id) => open(id, document.body.dataset.view === 'desk');
    onParcel.tip = (c) => [el('strong', {}, c.customer), el('span', {}, `${label(c.reason_code)} · ${c.brand}`), el('code', {}, c.awb)];
    hub = createHub($('#stage'), { onParcel, onBay: (b) => only('bay', b) });
  } catch { hub = null; }
  if (!hub) document.body.classList.add('flat');
}
let greeted = false;
async function welcome() { // decoration behind the login form: made-up parcels, no customer data
  if (greeted) return; greeted = true;
  try {
    const { createHub } = await import('/hub.js');
    const bays = ['belt', 'belt', 'rescued', 'belt', 'rescued', 'back', 'rescued', 'ops', 'closed'];
    createHub($('#porch'), { onParcel: () => {}, onBay: () => {} })?.set({ counts: {}, parcels: Array.from({ length: 48 }, (_, i) => ({ id: 'demo' + i, bay: bays[i % 9], lang: ['en', 'hinglish', 'hi', 'ta'][i % 4] })) });
  } catch { /* the form works without it */ }
}
async function floor() { if (!hub) return; const q = scope(); if (state.open) q.set('open', state.open); hub.set(await api('/api/ops/hub?' + q)); }
const scope = () => new URLSearchParams(Object.fromEntries(['source', 'brand'].filter((k) => state.filters[k]).map((k) => [k, state.filters[k]])));

async function metrics() {
  const m = await api('/api/ops/metrics?' + scope());
  const queue = state.filters.bay || state.filters.replied ? null : state.filters.status ?? '';
  $('#queues').replaceChildren(...QUEUES.map(([k, name]) => el('button', { class: queue === k ? 'on' : '', 'aria-current': queue === k ? 'true' : null, onclick: () => only('status', k) }, el('span', {}, name), el('b', { class: k === 'needs_ops' && m.by_status.needs_ops ? 'hot' : '' }, String(k ? (m.by_status[k] ?? 0) : m.contacted)))));
  $('#backlog').textContent = `${m.backlog.toLocaleString('en-IN')} older failures not contacted`;
  const steps = [['Contacted', m.contacted, ['status', ''], 'customers'], ['Replied', m.replied, ['replied', '1']], ['Resolved', m.resolved, ['status', 'resolved'], null, 'Rescued plus confirmed returns'], ['Rescued', m.rescued, ['bay', 'rescued'], null, 'Re-attempt booked, address updated or switched to prepaid. Delivery itself is confirmed later by the courier.']];
  if (!$('#funnel').children.length) $('#funnel').append(...steps.map(([k, , go, , tip]) => el('button', { class: 'step', title: tip, onclick: () => only(...go) }, el('span', { class: 'ring' }, el('b', { class: 'flip' })), el('span', {}, k), el('small', {}))));
  steps.forEach(([, v, , unit], i) => { const n = $('#funnel').children[i]; flip(n.querySelector('.flip'), v); n.querySelector('.ring').style.setProperty('--p', pct(v, m.contacted)); n.querySelector('small').textContent = unit ?? `${pct(v, m.contacted)}% of contacted`; });
  const units = Math.max(0, ...m.by_reason.map((x) => x.contacted)) <= 24; // one box per customer while they fit, a bar after that
  $('#reasons').replaceChildren(...(m.by_reason.length ? m.by_reason.map((x) => el('button', { class: 'reason', title: `${pct(x.rescued, x.contacted)}% rescued. Click to see these chats.`, onclick: () => only('reason', x.reason) }, el('span', {}, label(x.reason)),
    units ? el('span', { class: 'pips' }, Array.from({ length: x.contacted }, (_, i) => el('i', { class: i < x.rescued ? 'ok' : '' }))) : bar(pct(x.rescued, x.contacted)), el('small', {}, el('b', {}, String(x.rescued)), ` of ${x.contacted}`))) : [el('p', {}, 'No chats yet. Press “New test NDR” to send the first parcel.')]));
  $('#targets').replaceChildren(
    gauge('Time to resolve', m.median_seconds, 7200, dur, '2 h', 'Median, from first message to outcome'),
    gauge('Cost per rescue', m.cost_per_rescue_inr, 10, inr, '₹10', `Assumes ₹${m.assumptions.wa_template_inr} per WhatsApp template. LLM cost is measured from token usage.`));
}
/** Split-flap counter: only the digits that changed turn over. */
function flip(node, value) {
  const now = value.toLocaleString('en-IN').padStart(2, '0'); if (node.dataset.v === now) return;
  const old = (node.dataset.v ?? '').padStart(now.length, ' '); node.dataset.v = now; node.setAttribute('aria-label', String(value));
  node.replaceChildren(...[...now].map((c, i) => el('i', { class: c === old[i] ? '' : 'turn', style: `animation-delay:${i * 90}ms` }, c)));
}
/** Dial from zero to twice the target; the marked half is on target. */
function gauge(name, value, target, show, goal, tip) {
  const ok = value !== null && value < target, turn = value === null ? -90 : -90 + Math.min(1, value / (2 * target)) * 180;
  const dial = el('div', { class: 'dial' }); // static drawing, no data inside the markup
  dial.innerHTML = '<svg viewBox="0 0 120 66" aria-hidden="true"><path d="M10 60A50 50 0 0 1 60 10" class="on"/><path d="M60 10A50 50 0 0 1 110 60" class="off"/><path d="M60 3v14" class="mark"/><g class="needle"><path d="M60 60V22"/><circle cx="60" cy="60" r="6"/></g></svg>';
  dial.querySelector('.needle').style.transform = `rotate(${turn}deg)`;
  return el('div', { class: 'target', title: tip }, dial, el('div', {}, el('span', {}, name), el('b', {}, value === null ? 'Not yet' : show(value)), el('small', { class: value === null ? '' : ok ? 'good' : 'bad' }, value === null ? `First rescue starts this. Target ${goal}` : `${ok ? '✓ Under' : '! Over'} the ${goal} target`)));
}

async function list() {
  const r = await api('/api/ops/conversations?' + new URLSearchParams({ ...state.filters, page: state.page }));
  $('#rows').replaceChildren(...(r.items.length ? r.items.map((c) => el('button', { class: `item ${c.status}` + (c.id === state.open ? ' on' : ''), onclick: () => open(c.id, true) },
    face(c.customer, c.lang),
    el('span', { class: 'mid' }, el('span', { class: 'top' }, el('strong', {}, c.customer), el('time', {}, c.last_at ? time(c.last_at) : '')),
      el('span', { class: 'meta' }, `${label(c.reason_code)} · ${c.brand}`),
      el('span', { class: 'last' }, c.last_role === 'customer' ? el('b', {}, 'Customer: ') : c.last_role === 'ops' ? el('b', {}, 'Ops: ') : null, c.last_text ?? ''),
      el('span', { class: 'top' }, el('code', {}, c.awb), el('span', { class: 'pill ' + c.status }, c.status === 'resolved' ? label(c.outcome) : label(c.status)))))) : [el('p', { class: 'empty' }, 'No chats match. Clear a filter or pick another queue.')]));
  const f = state.filters, chip = f.bay ? BAY_NAME[f.bay] : f.replied ? 'Replied' : null, extra = ['reason', 'brand', 'lang', 'outcome', 'source'].filter((k) => f[k]);
  for (const k of ['reason', 'brand', 'lang', 'outcome', 'source']) { const s = $(`#f-${k}`); if (s) { s.value = f[k] ?? ''; s.classList.toggle('set', Boolean(f[k])); } }
  $('#chips').replaceChildren(...[chip && [chip, ['bay', 'replied']], ...extra.map((k) => [label(f[k]), [k]])].filter(Boolean).map(([t, ks]) => el('button', { title: 'Remove this filter', onclick: () => { ks.slice(1).forEach((k) => delete f[k]); setFilter(ks[0], ''); } }, t, ' ×')));
  const pages = Math.max(1, Math.ceil(r.total / 50));
  $('#count').textContent = `${r.total.toLocaleString('en-IN')} chats · ${state.page}/${pages}`;
  $('#prev').disabled = state.page <= 1; $('#next').disabled = state.page >= pages;
  return r.items;
}

const open = guard(async (id, byUser) => { state.open = id; state.sig = ''; hub?.pick(id); if (byUser) view('desk'); await Promise.all([detail(), list(), floor()]); if (byUser && innerWidth < 1000) $('#detail').scrollIntoView(); });
const act = (action, body) => guard(async () => { await api(`/api/ops/conversations/${state.open}/${action}`, { method: 'POST', body: body ?? {} }); state.sig = ''; await refresh(); })();
const text = (d) => Object.entries(d).filter(([, v]) => v !== '' && v !== null).map(([k, v]) => (typeof v === 'object' ? text(v) : k === 'note' ? '' : ['op', 'why', 'outcome', 'reason', 'lang', 'source'].includes(k) ? label(v) : `${k}: ${v}`)).filter(Boolean).join(' · ');

const choices = (c) => { const m = c.messages.at(-1); return m?.role === 'agent' ? /\(([^()/]+) \/ ([^()/]+)\)/.exec(m.text)?.slice(1) : null; };
/** What the test customer can say next, and where that sends the parcel. */
function answers(c) {
  const s = sayings(c.lang), yn = choices(c);
  if (yn) return [[yn[0], c.cancelling ? 'back' : 'rescued'], [yn[1], 'belt']];
  return [[s.day, 'rescued'], ...(c.ndr.payment_mode === 'COD' ? [[s.pay, 'rescued']] : []), [s.rto, 'back']];
}
const sayAs = (c, root) => guard(async (t) => {
  root.querySelector('.play').inert = true; const box = root.querySelector('.msgs'); box.append(el('div', { class: 'm customer in' }, t), el('div', { class: 'm agent mine in dots' }, el('i'), el('i'), el('i'))); box.scrollTop = 1e9;
  try { await api(`/api/chat/${c.id}`, { method: 'POST', body: { text: t } }); } finally { state.sig = ''; await refresh(); }
});
function playCustomer(c) {
  if (!state.demo || c.status !== 'active') return null;
  return el('div', { class: 'play' }, el('span', {}, `Demo: answer as ${c.ndr.customer.name.split(' ')[0]}`), answers(c).map(([t]) => el('button', { onclick: () => sayAs(c, $('#detail'))(t) }, t)));
}
/** The next parcel worth playing: one already in conversation, then one still waiting, then one that needs a person.
 * "Break the TMS" shipments are skipped: they already hold bookings, so the agent rightly refuses another. */
const next = guard(async () => { for (const q of ['status=active&replied=1', 'status=active', 'status=needs_ops']) { const c = (await api('/api/ops/conversations?' + q)).items.find((x) => x.id !== state.open && x.customer !== 'Lab Customer'); if (c) return open(c.id); } $('#demo').click(); });
const TOWARDS = { rescued: 'heads for Rescued', back: 'heads back to the seller' };
const GOES = { rescued: 'goes to Rescued', back: 'goes back to the seller', belt: 'stays on the belt' };
/** The customer's phone beside the 3D hub: answer here and watch the parcel move. */
function phone(c, bubbles) {
  const n = c.ndr, who = n.customer.name.split(' ')[0], root = $('#phone'), saved = ['reattempt', 'address_update', 'prepaid'].includes(c.outcome), full = el('button', { onclick: () => view('desk') }, 'Open full chat');
  let foot;
  if (saved || ['resolved', 'closed', 'opted_out'].includes(c.status)) foot = el('div', { class: 'end' + (saved ? ' won' : '') }, el('h3', {}, saved ? 'Parcel rescued!' : c.outcome === 'rto' ? 'Going back to the seller' : 'Chat closed'), el('p', {}, saved ? `${label(c.outcome)}. Written in the TMS once.` : c.outcome === 'rto' ? 'The courier is spared another failed trip.' : 'Nothing was changed in the TMS.'), el('div', { class: 'row' }, el('button', { class: 'go', onclick: next }, 'Next parcel'), full));
  else if (c.status === 'active' && state.demo) {
    const send = sayAs(c, root), box = el('input', { 'aria-label': `Reply as ${who}`, placeholder: 'Or type your own reply', maxlength: 500 });
    foot = el('div', { class: 'play' }, el('h3', {}, `Your turn: answer as ${who}`), answers(c).map(([t, to]) => el('button', { class: to, onclick: () => send(t) }, t, el('small', {}, (choices(c) ? GOES : TOWARDS)[to]))),
      el('form', { onsubmit: (e) => { e.preventDefault(); const v = box.value.trim(); if (v) send(v); } }, box, el('button', {}, 'Send')));
  } else foot = el('div', { class: 'end' }, el('h3', {}, c.status === 'needs_ops' ? `${who} needs a person` : c.status === 'pending_tms' ? 'Waiting for the TMS' : c.status === 'human' ? 'With the ops desk' : `Waiting for ${who}`), el('div', { class: 'row' }, c.status === 'needs_ops' ? el('button', { class: 'go', onclick: () => { view('desk'); act('takeover'); } }, 'Take over') : null, el('button', { onclick: next }, 'Next parcel'), full));
  const msgs = el('div', { class: 'msgs', 'aria-live': 'polite' }, bubbles);
  root.replaceChildren(el('header', {}, face(n.customer.name, c.lang), el('div', {}, el('h2', {}, n.customer.name), el('p', {}, `${n.items?.[0]?.name ?? 'Parcel'} · ₹${n.cod_amount} ${n.payment_mode} · ${n.address.city}`))),
    el('p', { class: 'why-failed' }, `Delivery failed: “${n.courier_remark}”`), el('div', { class: 'talk' }, msgs), foot);
  msgs.scrollTop = 1e9;
}
/** Where this parcel is on its way from failed delivery to a fixed one. */
function journey(c) {
  const said = c.messages.some((m) => m.role === 'customer'), done = c.writebacks.some((w) => w.status === 'done'), over = ['closed', 'opted_out'].includes(c.status);
  const at = done ? 3 : c.status === 'pending_tms' ? 2 : choices(c) ? 2 : said ? 1 : 0, names = ['Contacted', 'Replied', 'Confirming', over && !done ? label(c.status) : done ? label(c.outcome ?? 'resolved') : 'Fixed'], stop = over && !done ? 3 : at;
  const from = state.trip?.id === c.id ? state.trip.stop : stop; state.trip = { id: c.id, stop };
  const box = el('span', { class: 'box', style: `left:${(from / 3) * 100}%` }); requestAnimationFrame(() => requestAnimationFrame(() => { box.style.left = `${(stop / 3) * 100}%`; }));
  return el('div', { class: 'trip' + (done ? ' done' : over ? ' over' : '') }, el('div', { class: 'road' }, el('i', { style: `width:${(stop / 3) * 100}%` }), [0, 1, 2, 3].map((i) => el('span', { class: 'stop' + (i <= stop ? ' on' : ''), style: `left:${(i / 3) * 100}%` })), box), el('ol', {}, names.map((n, i) => el('li', { class: i <= stop ? 'on' : '', 'aria-current': i === stop ? 'step' : null }, n))));
}

function whyPanel(c) {
  if (!c.writebacks.length) {
    const at = c.status === 'resolved' ? 4 : ['closed', 'opted_out'].includes(c.status) ? -1 : !c.messages.some((m) => m.role === 'customer') ? 0 : choices(c) ? 2 : 1;
    const steps = [['Customer replies', 'In any of four languages'], ['Agent works out what they want', 'Day, address, payment or return'], ['Customer says yes', 'Nothing is booked on a guess'], ['TMS is updated, once', 'The same request can never book twice']];
    return el('div', { class: 'body' }, el('h3', { class: 'sealed' }, at < 0 ? 'Closed without a TMS change' : 'TMS is sealed until the customer says yes'), el('ol', { class: 'plan' }, steps.map(([a, b], i) => el('li', { class: i < at ? 'done' : i === at ? 'now' : '' }, el('strong', {}, a), el('small', {}, b)))));
  }
  const fact = (u) => [u.day && `day ${u.day}`, u.slot, u.pincode && `pincode ${u.pincode}`, ...u.meaning.map(label)].filter(Boolean).join(', ') || 'nothing about the delivery';
  const node = (kind, head, main, sub) => el('li', { class: kind }, el('small', {}, head), main, sub ? el('small', {}, sub) : null);
  return el('div', { class: 'body' }, c.writebacks.map((w) => el('section', { class: 'why' }, el('h3', {}, `Why “${label(w.op)}”?`), el('ol', {},
    (w.evidence ?? []).flatMap((s) => [
      node('said', `Customer, ${time(s.at)}`, el('q', {}, s.said)),
      node('got', `Agent understood${s.understood.by === 'llm' ? ' (LLM)' : ''}`, el('span', {}, fact(s.understood))),
      s.agent ? node('ask', 'Agent asked back', el('span', {}, s.agent)) : null]),
    node('sent ' + w.status, w.status === 'done' ? `TMS accepted, ${time(w.done_at)}` : w.status === 'pending' ? 'TMS not answering, will retry' : 'Not written', el('strong', {}, text(w.payload) || label(w.op)), `${w.error ? w.error + ' · ' : ''}key ${w.idem_key}`)))));
}
const linePanel = (c) => el('div', { class: 'body' }, el('ol', { class: 'tl' }, c.events.map((e) => el('li', {}, el('strong', {}, label(e.type)), el('time', {}, time(e.at)), el('span', { class: 'muted' }, text(e.detail))))));

async function detail() {
  if (!state.open) return;
  const c = await api(`/api/ops/conversations/${state.open}`);
  const sig = JSON.stringify([c.status, c.call_state, c.messages.length, c.events.length, c.writebacks, state.tab]);
  if (sig === state.sig) return; // do not redraw while someone is typing
  state.sig = sig;
  const draft = $('#reply')?.value ?? '';
  const n = c.ndr;
  const tab = (k, t) => el('button', { 'aria-pressed': String(state.tab === k), onclick: () => { state.tab = k; state.sig = ''; detail(); } }, t);
  const old = state.shown?.id === c.id ? state.shown.n : c.messages.length; state.shown = { id: c.id, n: c.messages.length };
  const bubbles = () => c.messages.map((m, i) => el('div', { class: 'm ' + m.role + (i >= old ? ' in' : '') + (m.role === 'customer' ? '' : ' mine') }, m.text, el('small', {}, `${{ customer: n.customer.name.split(' ')[0], agent: 'Agent', ops: 'Ops desk' }[m.role]} · ${time(m.at)}`)));
  const chat = el('div', { class: 'msgs' }, bubbles());
  const canCall = ['active', 'needs_ops'].includes(c.status) && !c.call_state;
  const foot = c.status === 'opted_out' ? el('p', { class: 'muted' }, 'This customer opted out. No one can message them.')
    : c.status === 'human' ? el('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); const v = $('#reply').value.trim(); if (v) { $('#reply').value = ''; act('message', { text: v }); } } }, el('input', { id: 'reply', class: 'grow', 'aria-label': 'Reply as ops', placeholder: `Write to ${n.customer.name.split(' ')[0]}`, maxlength: 2000 }), el('button', { class: 'main' }, 'Send'))
      : el('p', { class: 'muted' }, c.status === 'needs_ops' ? 'The agent has handed this chat over. Take over to reply.' : c.status === 'active' ? 'The agent is handling this chat. Take over to reply yourself.' : c.status === 'pending_tms' ? 'The customer has confirmed. The agent keeps retrying until the TMS answers.' : 'This chat is finished. Take over to write to the customer again.');
  $('#detail').replaceChildren(
    el('div', { class: 'dhead' }, el('div', { class: 'grow' }, el('h2', {}, n.customer.name, ' ', el('span', { class: 'pill ' + c.status }, label(c.status))),
      el('p', { class: 'muted' }, el('code', {}, c.awb), ` · ${c.brand} · ${n.items?.[0]?.name ?? 'Parcel'} · ₹${n.cod_amount} ${n.payment_mode} · ${n.address.city} · ${n.customer.phone}`),
      el('p', { class: 'remark' }, `Courier, attempt ${n.attempt_no}: “${n.courier_remark}”`)),
    el('div', { class: 'row' }, el('a', { class: 'btn', href: `/chat?id=${c.id}`, target: '_blank' }, 'Customer view'),
      canCall ? el('button', { onclick: () => act('call'), title: 'Rings in the customer’s web chat' }, 'Call customer') : c.call_state ? el('span', { class: 'muted' }, `Call ${c.call_state}`) : null,
      c.status === 'human' ? [el('button', { onclick: () => act('close') }, 'Close chat'), el('button', { class: 'main', onclick: () => act('release') }, 'Return to agent')] : c.status === 'opted_out' ? null : el('button', { class: 'main', onclick: () => act('takeover') }, 'Take over'))),
    journey(c),
    el('div', { class: 'dbody' }, el('div', { class: 'talk' }, chat, playCustomer(c), el('div', { class: 'foot' }, foot)),
      el('aside', {}, el('div', { class: 'tabs' }, tab('why', 'Why?'), tab('line', 'Timeline')), state.tab === 'line' ? linePanel(c) : whyPanel(c))));
  phone(c, bubbles());
  if ($('#reply')) { $('#reply').value = draft; }
  chat.scrollTop = 1e9;
}
async function refresh() { await Promise.all([metrics(), list(), detail(), floor()]); }
const setFilter = guard(async (k, v) => { if (v) state.filters[k] = v; else delete state.filters[k]; state.page = 1; await refresh(); });
async function filters() {
  const f = await api('/api/ops/facets');
  const names = { reason: 'All reasons', brand: 'All brands', lang: 'All languages', outcome: 'All outcomes', source: 'All sources' };
  $('#filters').replaceChildren(el('div', { class: 'row' }, el('input', { type: 'search', class: 'grow', placeholder: 'Search AWB', 'aria-label': 'Search AWB', oninput: (e) => setFilter('q', e.target.value) }), el('button', { 'aria-expanded': 'false', onclick: (e) => { const m = $('#more'); m.hidden = !m.hidden; e.target.setAttribute('aria-expanded', String(!m.hidden)); } }, 'Filters')),
    el('div', { id: 'more', hidden: true }, Object.entries(names).map(([k, all]) => el('select', { id: `f-${k}`, 'aria-label': all, onchange: (e) => setFilter(k, e.target.value) }, el('option', { value: '' }, all), f[k].map((v) => el('option', { value: v }, label(v)))))), el('div', { id: 'chips' }));
}
$('#toHub').onclick = () => view('hub'); $('#toDesk').onclick = () => view('desk');
$('#prev').onclick = guard(async () => { state.page--; await list(); });
$('#next').onclick = guard(async () => { state.page++; await list(); });
$('#contact').onclick = guard(async () => { note('Contacting…'); const r = await api('/api/ops/contact', { method: 'POST', body: { brand: state.filters.brand } }); note(`${r.started} customers contacted`); await refresh(); });
$('#demo').onclick = () => {
  const reason = el('select', { 'aria-label': 'Reason' }, ['CUSTOMER_NOT_REACHABLE', 'ADDRESS_ISSUE', 'FUTURE_DELIVERY_REQUESTED', 'CUSTOMER_REFUSED', 'COD_NOT_READY'].map((v) => el('option', { value: v }, label(v))));
  const lang = el('select', { 'aria-label': 'Language' }, ['en', 'hinglish', 'hi', 'ta'].map((v) => el('option', { value: v }, label(v))));
  $('#dlg').replaceChildren(el('h2', {}, 'New test NDR'), el('p', { class: 'muted' }, 'Creates a fresh NDR in the TMS sandbox and contacts the test customer.'), el('div', { class: 'row' }, reason, lang, el('button', { class: 'main', onclick: guard(async () => { $('#dlg').close(); note('Creating…'); const r = await api('/api/ops/demo-ndr', { method: 'POST', body: { reason_code: reason.value, language: lang.value } }); note('Created. It is on the belt now.'); await open(r.id, document.body.dataset.view === 'desk'); }) }, 'Create'), el('button', { onclick: () => $('#dlg').close() }, 'Cancel')));
  $('#dlg').showModal();
};
$('#lab').onclick = () => {
  const out = el('div', { 'aria-live': 'polite' });
  const side = (title, r, note) => el('div', { class: 'labcol' }, el('h3', {}, title), el('p', { class: 'big ' + (r.bookings.length > 1 ? 'bad' : 'good') }, `${r.bookings.length} booking${r.bookings.length === 1 ? '' : 's'} in the TMS`), el('p', { class: 'muted' }, `${r.awb} · ${note}`),
    el('ol', {}, r.attempts.map((a) => el('li', {}, `Write sent, ${a.key ? 'key …' + a.key.slice(-6) : 'no key'}: ${a.lost ? 'saved by the TMS, answer lost' : 'HTTP ' + a.status}`))), el('p', {}, 'TMS timeline:'), el('ul', {}, r.bookings.map((b) => el('li', {}, `${time(b.at)} · ${b.detail}`))));
  const run = (scenario) => guard(async (e) => {
    const bs = [...$('#dlg').querySelectorAll('button.run')]; bs.forEach((b) => { b.disabled = true; });
    out.replaceChildren(el('p', { class: 'muted' }, 'Running against the real TMS sandbox. This can take up to a minute…'));
    try {
      const r = await api('/api/ops/lab', { method: 'POST', body: { scenario } });
      out.replaceChildren(el('div', { class: 'lab' }, side('Without protection', r.without, 'the request is simply sent twice'), side('This agent', r.agent, r.agent.reply)), el('button', { onclick: () => { $('#dlg').close(); state.tab = 'why'; open(r.agent.id, true); } }, 'Open this chat'));
    } catch (err) { out.replaceChildren(el('p', { class: 'bad' }, err.message)); } finally { bs.forEach((b) => { b.disabled = false; }); }
  })();
  $('#dlg').replaceChildren(el('div', { class: 'row' }, el('h2', { class: 'grow' }, 'Break the TMS'), el('button', { onclick: () => $('#dlg').close() }, 'Close')),
    el('p', {}, 'Creates two fresh test shipments in the TMS sandbox, causes the same fault on both, then counts what the TMS really saved.'),
    el('div', { class: 'row', style: 'margin-bottom:14px' }, el('button', { class: 'run main', onclick: () => run('lost_response') }, 'Lose the TMS response'), el('button', { class: 'run', onclick: () => run('double_yes') }, 'Customer sends “yes” three times')), out);
  $('#dlg').showModal();
};
$('#brands').onclick = guard(async () => {
  const bs = await api('/api/ops/brands');
  const check = (name, v, on) => el('label', { style: 'margin-right:10px' }, el('input', { type: 'checkbox', name, value: v, checked: on }), ' ', label(v));
  $('#dlg').replaceChildren(el('div', { class: 'row' }, el('h2', { class: 'grow' }, 'Brand settings'), el('button', { onclick: () => $('#dlg').close() }, 'Close')), ...(bs.length ? bs : []).map((b) => el('form', { style: 'padding:12px 0;border-top:1px solid var(--line)', onsubmit: guard(async (e) => {
    e.preventDefault(); const d = new FormData(e.target);
    await api('/api/ops/brands/' + encodeURIComponent(b.brand), { method: 'PUT', body: { tone: d.get('tone'), actions: d.getAll('actions'), languages: d.getAll('languages'), autoContact: d.has('auto') } });
    e.submitter.textContent = 'Saved';
  }) }, el('div', { class: 'row' }, el('strong', { class: 'grow' }, b.brand), el('select', { name: 'tone', 'aria-label': 'Tone' }, ['neutral', 'friendly'].map((t) => el('option', { value: t, selected: b.tone === t }, t[0].toUpperCase() + t.slice(1) + ' tone'))), el('label', {}, el('input', { type: 'checkbox', name: 'auto', checked: b.autoContact }), ' Contact automatically'), el('button', {}, 'Save')),
    el('div', {}, ['reattempt', 'address', 'prepaid', 'rto'].map((a) => check('actions', a, b.actions.includes(a)))), el('div', {}, ['en', 'hinglish', 'hi', 'ta'].map((l) => check('languages', l, b.languages.includes(l)))))), bs.length ? '' : el('p', { class: 'muted' }, 'Brands appear here once NDRs are loaded from the TMS.'));
  $('#dlg').showModal();
});
let timer;
async function boot() {
  if (!(await api('/api/login')).loggedIn) return showLogin();
  state.demo = Boolean((await api('/api/login')).demoPassword);
  $('#login').hidden = true; $('#app').hidden = false;
  view('hub'); if (!hub && !document.body.classList.contains('flat')) await loadHub();
  await filters(); await refresh();
  if (!state.open && (await list()).length) await next();
  clearInterval(timer);
  timer = setInterval(guard(async () => { if (!document.hidden) await refresh(); }), 5000);
  fetch('/api/cron/tick').catch(() => {}); // keeps polling and reminders moving while the desk is open
}
guard(boot)();
