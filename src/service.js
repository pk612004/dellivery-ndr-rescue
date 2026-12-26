// Orchestration: starts conversations, applies customer messages, writes outcomes to the TMS.
import crypto from 'node:crypto';
import { clock, config } from './config.js';
import { db, one, rows } from './db.js';
import { decrypt, encrypt, hash, log } from './privacy.js';
import { tenantId, tmsClient } from './tms.js';
import { newState, openingText, outcomeOf, step } from './agent.js';
import { understand } from './nlu.js';
import { LANGS, say } from './templates.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
// Postgres jsonb reorders object keys, so hash sorted entries: a reloaded payload must give the same key.
const canonical = (o) => J(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
export const ACTIONS = ['reattempt', 'address', 'prepaid', 'rto'];
const DEFAULT_BRAND = { tone: 'neutral', actions: ACTIONS, languages: LANGS, autoContact: true };

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ---------- tenants, brands, timeline ----------
export async function ensureTenant(key) {
  const id = tenantId(key);
  await rows('insert into tenants (id, key_enc) values ($1, $2) on conflict (id) do nothing', [id, encrypt(key)]);
  return id;
}
export async function clientFor(tenant, opts) {
  const t = await one('select key_enc from tenants where id = $1', [tenant]);
  if (!t) throw new HttpError(404, 'Unknown tenant');
  return tmsClient(decrypt(t.key_enc), opts);
}
export async function brandSettings(brand) {
  const r = await one('select settings from brands where brand = $1', [brand]);
  return { ...DEFAULT_BRAND, ...r?.settings };
}
export const addEvent = (c, type, detail = {}) =>
  rows('insert into events (tenant_id, awb, type, detail, at) values ($1,$2,$3,$4,$5)', [c.tenant_id, c.awb, type, J(detail), clock.now()]);

export async function saveNdr(tenant, n) {
  const r = await rows(
    `insert into ndrs (tenant_id, awb, ndr_id, brand, reason_code, attempted_at, data) values ($1,$2,$3,$4,$5,$6,$7)
     on conflict (tenant_id, awb) do update set ndr_id = excluded.ndr_id, reason_code = excluded.reason_code,
       attempted_at = excluded.attempted_at, data = excluded.data
     where ndrs.ndr_id <> excluded.ndr_id
     returning ndr_id`,
    [tenant, n.awb, n.ndr_id, n.brand, n.reason_code, n.attempted_at, J(n)],
  );
  if (r.length) await addEvent({ tenant_id: tenant, awb: n.awb }, 'ndr_received', { reason: n.reason_code, remark: n.courier_remark, attempt: n.attempt_no });
  return r.length > 0;
}

// ---------- outbound messages ----------
// Live customers are opted out by phone number, across all their shipments. The sandbox gives every generated
// test NDR the same phone, so eval and demo chats are scoped to the shipment or one STOP would mute them all.
const optOutKey = (n, source) => hash(source === 'live' && n.customer?.phone ? 'phone:' + n.customer.phone : 'awb:' + n.awb);
export const isOptedOut = async (tenant, ndr, source) =>
  Boolean(await one('select 1 from opt_outs where tenant_id = $1 and phone_hash = $2', [tenant, optOutKey(ndr, source)]));

/** The only function that sends to a customer. `final` is the single opt-out confirmation. */
async function send(c, texts, { role = 'agent', final = false, template = false } = {}) {
  const ndr = (await one('select data from ndrs where tenant_id = $1 and awb = $2', [c.tenant_id, c.awb]))?.data;
  if (!final && (await isOptedOut(c.tenant_id, ndr, c.source))) return [];
  for (const text of texts) {
    await rows('insert into messages (conversation_id, role, text, at) values ($1,$2,$3,$4)', [c.id, role, text, clock.now()]);
  }
  if (texts.length) {
    await rows('update conversations set last_out_at = $2, templates_sent = templates_sent + $3 where id = $1', [c.id, clock.now(), template ? 1 : 0]);
  }
  return texts;
}

// ---------- start ----------
const CITY_LANG = { Chennai: 'ta', Coimbatore: 'ta', Madurai: 'ta' };
function startingLang(ndr, brand) {
  const p = ndr.customer?.preferred_language;
  const l = LANGS.includes(p) ? p : (CITY_LANG[ndr.address?.city] ?? 'en');
  return brand.languages.includes(l) ? l : brand.languages[0];
}
function varsFor(ndr, brand) {
  return {
    name: String(ndr.customer?.name ?? '').split(' ')[0], brand: ndr.brand, awb: ndr.awb, amount: ndr.cod_amount,
    mode: ndr.payment_mode === 'COD' ? 'cash on delivery' : 'prepaid', item: ndr.items?.[0]?.name ?? 'parcel', contact: brand.contact || config.opsContact,
  };
}

/** Starts the conversation for an NDR once. A second start returns the existing one and sends nothing. */
export async function startConversation(tenant, ndr, source = 'live') {
  if (source === 'live' && /^NDRS[0-9A-F]{8}$/.test(ndr.ndr_id)) source = 'simulated'; // made with POST /v1/sandbox/ndr, whichever way it reached us
  const brand = await brandSettings(ndr.brand);
  if (await isOptedOut(tenant, ndr, source)) {
    const existing = await one('select * from conversations where tenant_id = $1 and ndr_id = $2', [tenant, ndr.ndr_id]);
    return { conversation: existing ?? null, messages: [], reason: 'opted_out' };
  }
  const now = clock.now();
  const lang = startingLang(ndr, brand);
  const c = await one(
    `insert into conversations (id, tenant_id, awb, ndr_id, brand, reason_code, lang, source, state, contacted_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict (tenant_id, ndr_id) do nothing returning *`,
    [crypto.randomUUID(), tenant, ndr.awb, ndr.ndr_id, ndr.brand, ndr.reason_code, lang, source, J(newState()), now],
  );
  if (!c) {
    const existing = await one('select * from conversations where tenant_id = $1 and ndr_id = $2', [tenant, ndr.ndr_id]);
    const messages = await rows(`select text from messages where conversation_id = $1 and role = 'agent' order by id limit 1`, [existing.id]);
    return { conversation: existing, messages, reason: 'exists' };
  }
  let text = openingText(lang, ndr.reason_code, varsFor(ndr, brand));
  if (brand.tone === 'friendly') text = '👋 ' + text;
  const sent = await send(c, [text], { template: true });
  await addEvent(c, 'conversation_started', { lang, reason: ndr.reason_code, source });
  return { conversation: c, messages: sent.map((t) => ({ text: t })) };
}

export async function startByAwb(tenant, awb, source) {
  let ndr = (await one('select data from ndrs where tenant_id = $1 and awb = $2', [tenant, awb]))?.data;
  if (!ndr || source === 'eval') {
    ndr = await (await clientFor(tenant)).ndrByAwb(awb);
    if (!ndr) throw new HttpError(404, 'No NDR for this AWB');
    await saveNdr(tenant, ndr);
  }
  return startConversation(tenant, ndr, source);
}

// ---------- per-conversation lock ----------
/** Two quick messages ("yes", "yes") may land on different servers; only one may act at a time. */
async function withLock(id, fn) {
  const deadline = Date.now() + 120000;
  for (;;) {
    const c = await one(
      `update conversations set locked_until = clock_timestamp() + interval '150 seconds'
       where id = $1 and (locked_until is null or locked_until < clock_timestamp()) returning *`, [id]);
    if (c) {
      try { return await fn(c); } finally { await rows('update conversations set locked_until = null where id = $1', [id]); }
    }
    if (!(await one('select 1 from conversations where id = $1', [id]))) throw new HttpError(404, 'Conversation not found');
    if (Date.now() > deadline) throw new HttpError(409, 'Conversation is busy');
    await sleep(120);
  }
}

// ---------- write-back ----------
/**
 * Every write is recorded before it is sent (outbox), with a key derived from its content.
 * If the TMS loses the response, the retry carries the same key and the TMS dedupes it.
 */
async function writeBack(c, op, payload, deadlineMs, evidence = []) {
  const key = `${c.ndr_id}:${op}:${hash(canonical(payload)).slice(0, 16)}`;
  const inserted = await one(
    `insert into writebacks (idem_key, conversation_id, tenant_id, awb, op, payload, created_at, evidence)
     values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing returning *`,
    [key, c.id, c.tenant_id, c.awb, op, J(payload), clock.now(), J(evidence)]);
  const wb = inserted ?? (await one('select * from writebacks where idem_key = $1', [key]));
  if (!wb) return 'conflict'; // a different re-attempt already exists for this shipment
  if (wb.status !== 'pending') return wb.status;
  if (inserted) {
    await addEvent(c, 'writeback_requested', { op, payload });
    if (op === 'reattempt') {
      // The desk may have booked this shipment by hand. If this read fails, the write below handles the outage.
      const current = await (await clientFor(c.tenant_id, { deadlineMs: 5000 })).shipment(c.awb).catch(() => null);
      if (current?.next_attempt) {
        await rows(`update writebacks set status = 'rejected', error = 'A re-attempt already exists in the TMS' where idem_key = $1`, [key]);
        await addEvent(c, 'writeback_rejected', { op, error: 'ALREADY_SCHEDULED' });
        return 'conflict';
      }
    }
  }
  return sendWriteback(c, wb, deadlineMs);
}

async function sendWriteback(c, wb, deadlineMs) {
  const tms = await clientFor(c.tenant_id, deadlineMs ? { deadlineMs } : undefined);
  try {
    await tms.write(wb.awb, wb.op, wb.payload, wb.idem_key);
    await rows(`update writebacks set status = 'done', done_at = $2, attempts = attempts + 1, error = null where idem_key = $1`, [wb.idem_key, clock.now()]);
    await addEvent(c, 'writeback_done', { op: wb.op });
    return 'done';
  } catch (e) {
    const status = e.rejected ? 'rejected' : 'pending';
    await rows('update writebacks set status = $2, attempts = attempts + 1, error = $3 where idem_key = $1', [wb.idem_key, status, `${e.status ?? ''} ${e.code ?? e.name}: ${e.message}`]);
    await addEvent(c, status === 'rejected' ? 'writeback_rejected' : 'writeback_delayed', { op: wb.op, error: e.code ?? e.name });
    log('writeback_failed', { op: wb.op, status, code: e.code });
    return status;
  }
}

/** Runs the confirmed operations in order and returns the replies that match what really happened. */
async function runOps(c, state, result, vars, deadlineMs) {
  const S = (k, v) => say(k, result.lang, { ...vars, ...v });
  const replies = [];
  let status = result.status, outcome = result.outcome;
  const done = [];
  for (const { op, payload } of result.ops) {
    const r = await writeBack(c, op, payload, deadlineMs, result.evidence);
    if (op === 'opt-out') continue; // our own opt-out list already protects the customer
    if (r === 'done') {
      state.done = [...new Set([...state.done, op])];
      done.push({ op });
      if (op === 'address') { state.draft.addressDone = true; state.draft.wantsAddress = false; }
      replies.push(S(`done_${op}`, state.draft));
    } else if (r === 'pending') {
      replies.push(S('saved_pending'));
      status = 'pending_tms';
      // Later operations wait for this one: do not book a run to an address that is not saved.
      state.queued = result.ops.slice(result.ops.findIndex((o) => o.op === op)).map(({ op: o, payload: p }) => ({ op: o, payload: p }));
      break;
    } else {
      replies.push(S(r === 'conflict' ? 'already_booked' : 'rejected'));
      status = 'needs_ops';
      break;
    }
  }
  if (done.length && status === 'resolved') {
    outcome = outcomeOf(state.done.map((op) => ({ op })));
    if (['address', 'prepaid'].includes(done.at(-1).op) && !state.done.includes('reattempt')) replies.push(S('optional_when'));
  } else if (status !== 'opted_out') outcome = null;
  return { replies, status, outcome };
}

// ---------- incoming customer message ----------
export async function customerMessage(id, text) {
  return withLock(id, async (c) => {
    const now = clock.now();
    await rows(`insert into messages (conversation_id, role, text, at) values ($1,'customer',$2,$3)`, [c.id, text, now]);
    await rows('update conversations set last_in_at = $2 where id = $1', [c.id, now]);
    const ndr = (await one('select data from ndrs where tenant_id = $1 and awb = $2', [c.tenant_id, c.awb])).data;
    const optedOut = await isOptedOut(c.tenant_id, ndr, c.source);
    if (optedOut) return [];

    // While a person has the chat, or a write is still being retried, only STOP is acted on.
    if (['human', 'pending_tms'].includes(c.status) && !understand(text, { now }).stop) return [];

    const brand = await brandSettings(c.brand);
    const vars = varsFor(ndr, brand);
    const result = await step(c.state, text, {
      lang: c.lang, reason: c.reason_code, vars, brand, knownAddress: ndr.address,
      checkPincode: async (pin) => (await clientFor(c.tenant_id)).pincode(pin),
    });

    // Decision trail: the customer's words, what we understood, and what we asked, kept with every write.
    result.evidence = [...(c.state.trail ?? []), { at: now, said: text, understood: result.facts, agent: result.replies.join(' ') }].slice(-12);
    result.state.trail = result.ops.length ? [] : result.evidence;

    // Nobody has picked the chat up yet: keep helping if the customer now says something we can act on.
    if (c.status === 'needs_ops' && result.status !== 'opted_out') {
      const useful = result.status !== 'needs_ops' && (result.ops.length || result.state.pending || (result.state.expecting && !result.state.misses));
      if (!useful) return [];
      result.status ??= 'active';
    }

    if (result.status === 'opted_out') {
      await rows('insert into opt_outs values ($1,$2,$3) on conflict do nothing', [c.tenant_id, optOutKey(ndr, c.source), now]);
      await rows(`update conversations set status = 'opted_out', outcome = 'opted_out', resolved_at = $3 where tenant_id = $1 and id = $2`, [c.tenant_id, c.id, now]);
      const sent = await send(c, result.replies, { final: true });
      await addEvent(c, 'opted_out');
      await runOps(c, c.state, result, vars);
      return sent;
    }

    let { replies, status, outcome } = result;
    if (result.ops.length) {
      const r = await runOps(c, result.state, result, vars);
      ({ status, outcome } = r);
      replies = [...replies, ...r.replies];
    }
    const next = status ?? (c.status === 'closed' ? 'active' : c.status);
    const finished = next === 'resolved' || next === 'closed';
    await rows(
      `update conversations set state = $2, lang = $3, status = $4, outcome = coalesce($5, case when $4 = 'active' then null else outcome end),
         llm_inr = llm_inr + $6, resolved_at = case when $7 then coalesce(resolved_at, $8) else null end where id = $1`,
      [c.id, J(result.state), result.lang, next, outcome ?? null, result.inr, finished, clock.now()]);
    if (next !== c.status) await addEvent(c, `status_${next}`, { outcome: outcome ?? undefined, why: result.why });
    return send(c, replies);
  });
}

// ---------- ops actions ----------
export async function opsAction(id, action, text) {
  return withLock(id, async (c) => {
    if (action === 'takeover') {
      if (c.status === 'opted_out') throw new HttpError(409, 'Customer opted out; this chat cannot be reopened');
      await rows(`update conversations set status = 'human' where id = $1`, [id]);
      return addEvent(c, 'ops_takeover');
    }
    if (action === 'message') {
      if (c.status !== 'human') throw new HttpError(409, 'Take over the conversation first');
      if (!(await send(c, [text], { role: 'ops' })).length) throw new HttpError(409, 'Customer opted out; message not sent');
      return addEvent(c, 'ops_message');
    }
    if (action === 'call') {
      if (!['active', 'needs_ops'].includes(c.status)) throw new HttpError(409, 'Calls are only for open chats that no person has taken over');
      return ring(c);
    }
    if (action === 'release') {
      if (c.status !== 'human') throw new HttpError(409, 'Not under human control');
      const state = { ...c.state, pending: null, expecting: null, misses: 0, badPins: 0 };
      const status = c.outcome ? 'resolved' : 'active';
      await rows('update conversations set status = $2, state = $3 where id = $1', [id, status, J(state)]);
      return addEvent(c, 'ops_release');
    }
    if (action === 'close') {
      if (c.status !== 'human') throw new HttpError(409, 'Take over the conversation first');
      await rows(`update conversations set status = 'closed', outcome = coalesce(outcome, 'closed_by_ops'), resolved_at = coalesce(resolved_at, $2) where id = $1`, [id, clock.now()]);
      return addEvent(c, 'ops_closed');
    }
    throw new HttpError(400, 'Unknown action');
  });
}

// ---------- voice call (in the browser chat, not the phone network) ----------
export const RING_SECONDS = 120;
/** One call per conversation, so a customer is never called repeatedly. */
export async function ring(c) {
  const r = await one(`update conversations set call_state = 'ringing', call_at = $2 where id = $1 and call_state is null returning id`, [c.id, clock.now()]);
  if (!r) throw new HttpError(409, 'This customer was already called once');
  return addEvent(c, 'call_started');
}
export async function callAction(id, action) {
  return withLock(id, async (c) => {
    const to = { answer: ['ringing', 'answered'], decline: ['ringing', 'declined'], end: ['answered', 'ended'] }[action];
    if (!to || c.call_state !== to[0]) throw new HttpError(409, 'The call is no longer available');
    // While on the call the agent leads again; an unfinished call goes to the desk.
    const status = action === 'answer' && c.status === 'needs_ops' ? 'active' : action !== 'answer' && c.status === 'active' ? 'needs_ops' : c.status;
    await rows('update conversations set call_state = $2, status = $3 where id = $1', [id, to[1], status]);
    await addEvent(c, `call_${to[1]}`);
  });
}
/** What the browser needs to show and speak. Speech recognition may leave the device, so addresses are typed. */
export async function callInfo(c) {
  const ringing = c.call_state === 'ringing' && clock.now() - new Date(c.call_at) < RING_SECONDS * 1000;
  if (!ringing && c.call_state !== 'answered') return null;
  const ndr = (await one('select data from ndrs where tenant_id = $1 and awb = $2', [c.tenant_id, c.awb])).data;
  const lang = c.lang === 'hinglish' ? 'hi' : c.lang;
  const vars = varsFor(ndr, await brandSettings(c.brand));
  const typed = !c.outcome && (c.reason_code === 'ADDRESS_ISSUE' || ['line1', 'landmark', 'pincode'].includes(c.state.expecting));
  return { state: c.call_state, lang, typed, opening: say('call_hello', lang, vars) + ' ' + say(typed ? 'call_type' : `open_${c.reason_code}`, lang, vars), typeHint: say('call_type', lang) };
}

/** Finishes writes that were still pending when the TMS was down. Called by the background tick. */
export async function resumePending(id) {
  return withLock(id, async (c) => {
    if (c.status === 'opted_out') {
      const wb = await one(`select * from writebacks where conversation_id = $1 and op = 'opt-out' and status = 'pending'`, [id]);
      if (wb) await sendWriteback(c, wb, 8000);
      return;
    }
    if (c.status !== 'pending_tms') return;
    const ndr = (await one('select data from ndrs where tenant_id = $1 and awb = $2', [c.tenant_id, c.awb])).data;
    const vars = varsFor(ndr, await brandSettings(c.brand));
    const state = c.state;
    const ops = state.queued ?? [];
    delete state.queued;
    const r = await runOps(c, state, { ops, lang: c.lang, status: 'resolved' }, vars, 8000);
    if (r.status === 'pending_tms') return; // still down, the customer already knows
    await rows('update conversations set state = $2, status = $3, outcome = $4, resolved_at = $5 where id = $1',
      [id, J(state), r.status, r.outcome, r.status === 'resolved' ? clock.now() : null]);
    await addEvent(c, `status_${r.status}`, { outcome: r.outcome });
    await send(c, r.replies);
  });
}

export const ready = db;
