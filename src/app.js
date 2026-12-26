import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import { config } from './config.js';
import { one, rows } from './db.js';
import { hmac, log, maskPhone } from './privacy.js';
import { contactNew, tick } from './jobs.js';
import { ACTIONS, brandSettings, callAction, callInfo, clientFor, customerMessage, ensureTenant, HttpError, opsAction, ready, saveNdr, startByAwb } from './service.js';
import { runLab } from './lab.js';
import { LANGS } from './templates.js';
import { TmsError } from './tms.js';

export const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));
app.use(express.static(path.resolve(import.meta.dirname, '../public'), { extensions: ['html'] }));

const h = (fn) => async (req, res) => { const out = await fn(req, res); if (!res.headersSent) res.json(out ?? { ok: true }); };
const textOf = (req) => {
  const t = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!t || t.length > 2000) throw new HttpError(400, 'text is required (1 to 2000 characters)');
  return t;
};

app.get('/api/health', h(async () => { await ready(); await one('select 1'); return { ok: true, llm: Boolean(config.llmKey), tms: Boolean(config.tmsKey), evalHooks: config.evalHooks }; }));

// ---------- evaluation hooks ----------
const evalOnly = (_req, _res, next) => next(config.evalHooks ? undefined : new HttpError(404, 'Not found'));
app.post('/api/eval/conversations', evalOnly, h(async (req) => {
  const { awb, tms_api_key: key } = req.body ?? {};
  if (typeof awb !== 'string' || typeof key !== 'string' || !awb || !key) throw new HttpError(400, 'awb and tms_api_key are required');
  const { conversation, messages } = await startByAwb(await ensureTenant(key), awb, 'eval');
  if (!conversation) throw new HttpError(409, 'Customer has opted out');
  return { conversation_id: conversation.id, messages: messages.map(({ text }) => ({ text })) };
}));
app.post('/api/eval/conversations/:id/messages', evalOnly, h(async (req) => ({ messages: (await customerMessage(req.params.id, textOf(req))).map((text) => ({ text })) })));

// ---------- customer chat (the unguessable conversation id is the credential) ----------
app.get('/api/chat/:id', h(async (req) => {
  const c = await one('select * from conversations where id = $1', [req.params.id]);
  if (!c) throw new HttpError(404, 'Conversation not found');
  const { id, brand, awb, lang, status } = c;
  return { id, brand, awb, lang, status, call: await callInfo(c), messages: await rows('select id, role, text, at from messages where conversation_id = $1 order by id', [c.id]) };
}));
app.post('/api/chat/:id', h(async (req) => ({ messages: await customerMessage(req.params.id, textOf(req)) })));

app.post('/api/chat/:id/call', h((req) => callAction(req.params.id, req.body?.action)));

// ---------- background work ----------
app.all('/api/cron/tick', h(tick)); // no secret needed: throttled by a lease and idempotent
app.post('/api/webhooks/tms', h(async (req) => {
  // The webhook is unsigned, so it is only a hint: we take the AWB and read the NDR from the TMS ourselves.
  const awb = req.body?.awb ?? req.body?.data?.awb ?? req.body?.ndr?.awb;
  if (!config.tmsKey || typeof awb !== 'string' || awb.length > 64) return { ok: true };
  const tenant = await ensureTenant(config.tmsKey);
  const ndr = await (await clientFor(tenant)).ndrByAwb(awb);
  if (ndr && (await saveNdr(tenant, ndr))) await contactNew(tenant);
}));

// ---------- ops console ----------
const session = () => `${Date.now() + 12 * 36e5}`;
const sign = (s) => `${s}.${hmac('session:' + s)}`;
const eq = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const loggedIn = (req) => {
  const v = /(?:^|;\s*)ops=([^;]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '';
  const exp = v.split('.')[0];
  return Number(exp) > Date.now() && eq(v, sign(exp));
};
app.get('/api/login', h(async (req) => ({ loggedIn: loggedIn(req), demoPassword: config.showDemoLogin ? config.opsPassword : null })));
app.post('/api/login', h(async (req, res) => {
  if (!eq(hmac(String(req.body?.password ?? '')), hmac(config.opsPassword))) throw new HttpError(401, 'Wrong password');
  res.setHeader('set-cookie', `ops=${sign(session())}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${config.publicUrl.startsWith('https') ? '; Secure' : ''}`);
}));
const ops = express.Router();
ops.use((req, _res, next) => next(loggedIn(req) ? undefined : new HttpError(401, 'Please log in')));

const BAY = `case when c.status in ('active','pending_tms') then 'belt' when c.status in ('needs_ops','human') then 'ops'
  when c.outcome in ('reattempt','address_update','prepaid') then 'rescued' when c.outcome = 'rto' then 'back' else 'closed' end`;
const FILTERS = { status: 'c.status', brand: 'c.brand', reason: 'c.reason_code', lang: 'c.lang', outcome: 'c.outcome', source: 'c.source' };
function where(q) {
  const args = [], sql = [];
  for (const [k, col] of Object.entries(FILTERS)) if (typeof q[k] === 'string' && q[k]) sql.push(`${col} = $${args.push(q[k])}`);
  if (typeof q.bay === 'string' && q.bay) sql.push(`${BAY} = $${args.push(q.bay)}`);
  if (q.replied === '1') sql.push('c.last_in_at is not null');
  if (typeof q.q === 'string' && q.q) sql.push(`c.awb ilike $${args.push('%' + q.q.replace(/[%_\\]/g, '\\$&') + '%')}`);
  return { sql: sql.length ? 'where ' + sql.join(' and ') : '', args };
}
ops.get('/conversations', h(async (req) => {
  const w = where(req.query);
  const page = Math.max(1, Math.min(1000, Number(req.query.page) || 1));
  const list = await rows(
    `select c.id, c.awb, c.brand, c.reason_code, c.lang, c.status, c.outcome, c.source, c.contacted_at, c.resolved_at,
       n.data->'customer'->>'name' as customer, m.text as last_text, m.role as last_role, m.at as last_at
     from conversations c join ndrs n on n.tenant_id = c.tenant_id and n.awb = c.awb
     left join lateral (select text, role, at from messages where conversation_id = c.id order by id desc limit 1) m on true
     ${w.sql} order by (c.status = 'needs_ops') desc, coalesce(m.at, c.contacted_at) desc limit 50 offset ${(page - 1) * 50}`, w.args);
  return { page, total: (await one(`select count(*)::int as n from conversations c ${w.sql}`, w.args)).n, items: list };
}));
ops.get('/metrics', h(async (req) => {
  const w = where({ source: req.query.source, brand: req.query.brand });
  const m = await one(
    `select count(*)::int as contacted,
       count(*) filter (where last_in_at is not null)::int as replied,
       count(*) filter (where outcome in ('reattempt','address_update','prepaid','rto'))::int as resolved,
       count(*) filter (where outcome in ('reattempt','address_update','prepaid'))::int as rescued,
       count(*) filter (where status in ('needs_ops','human'))::int as needs_ops,
       count(*) filter (where status = 'pending_tms')::int as pending_tms,
       count(*) filter (where status = 'opted_out')::int as opted_out,
       percentile_cont(0.5) within group (order by extract(epoch from resolved_at - contacted_at))
         filter (where outcome in ('reattempt','address_update','prepaid','rto') and resolved_at is not null) as median_seconds,
       coalesce(sum(llm_inr), 0) as llm_inr, coalesce(sum(templates_sent), 0)::int as templates
     from conversations c ${w.sql}`, w.args);
  const by_status = Object.fromEntries((await rows(`select status, count(*)::int as n from conversations c ${w.sql} group by 1`, w.args)).map((r) => [r.status, r.n]));
  const by_reason = await rows(`select reason_code as reason, count(*)::int as contacted, count(*) filter (where outcome in ('reattempt','address_update','prepaid'))::int as rescued from conversations c ${w.sql} group by 1 order by 2 desc`, w.args);
  const cost = m.llm_inr + m.templates * config.waTemplateInr;
  const backlog = await one('select count(*)::int as n from ndrs n where not exists (select 1 from conversations c where c.tenant_id = n.tenant_id and c.ndr_id = n.ndr_id)');
  return {
    ...m, by_status, by_reason, backlog: backlog.n, rescued_pct: m.contacted ? (100 * m.rescued) / m.contacted : null, cost_inr: cost,
    cost_per_rescue_inr: m.rescued ? cost / m.rescued : null, assumptions: { wa_template_inr: config.waTemplateInr, usd_inr: config.usdInr },
  };
}));
ops.get('/hub', h(async (req) => { // the 3D view: exact counts, and the newest 30 parcels of each bay; the open chat is always one of them
  const w = where({ source: req.query.source, brand: req.query.brand });
  const [counts, parcels] = await Promise.all([
    rows(`select ${BAY} as bay, count(*)::int as n from conversations c ${w.sql} group by 1`, w.args),
    rows(`select * from (select c.id, c.awb, c.brand, c.lang, c.reason_code, n.data->'customer'->>'name' as customer, ${BAY} as bay, c.contacted_at,
        row_number() over (partition by ${BAY} order by (c.id = $${w.args.length + 1}) desc, coalesce(c.resolved_at, c.contacted_at) desc, c.id) as k
      from conversations c join ndrs n on n.tenant_id = c.tenant_id and n.awb = c.awb ${w.sql}) x where k <= 30 order by contacted_at, id`, [...w.args, String(req.query.open ?? '')])]);
  return { counts: Object.fromEntries(counts.map((r) => [r.bay, r.n])), parcels };
}));
ops.get('/facets', h(async () => ({
  brand: (await rows('select distinct brand from ndrs order by 1')).map((r) => r.brand),
  reason: ['CUSTOMER_NOT_REACHABLE', 'ADDRESS_ISSUE', 'FUTURE_DELIVERY_REQUESTED', 'CUSTOMER_REFUSED', 'COD_NOT_READY'],
  status: ['active', 'needs_ops', 'human', 'pending_tms', 'resolved', 'closed', 'opted_out'],
  outcome: ['reattempt', 'address_update', 'prepaid', 'rto', 'closed_politely', 'closed_by_ops', 'opted_out'], lang: LANGS, source: ['live', 'simulated', 'eval'],
})));
ops.get('/conversations/:id', h(async (req) => {
  const c = await one('select * from conversations where id = $1', [req.params.id]);
  if (!c) throw new HttpError(404, 'Conversation not found');
  const ndr = (await one('select data from ndrs where tenant_id = $1 and awb = $2', [c.tenant_id, c.awb])).data;
  const { tenant_id, locked_until, state, ...pub } = c;
  return {
    ...pub, cancelling: state?.pending?.ops?.[0] === 'rto', // the open question is "cancel it?"
    ndr: { ...ndr, customer: { ...ndr.customer, phone: maskPhone(ndr.customer?.phone) } },
    messages: await rows('select id, role, text, at from messages where conversation_id = $1 order by id', [c.id]),
    events: await rows('select type, detail, at from events where tenant_id = $1 and awb = $2 order by id', [tenant_id, c.awb]),
    writebacks: await rows('select op, payload, status, attempts, error, created_at, done_at, evidence, idem_key from writebacks where conversation_id = $1 order by created_at', [c.id]),
  };
}));
ops.post('/conversations/:id/:action', h(async (req) => {
  await opsAction(req.params.id, req.params.action, req.params.action === 'message' ? textOf(req) : undefined);
}));
ops.post('/lab', h(async (req) => {
  if (!config.tmsKey) throw new HttpError(409, 'TMS_API_KEY is not set');
  return runLab(await ensureTenant(config.tmsKey), req.body?.scenario);
}));
ops.post('/contact', h(async (req) => {
  if (!config.tmsKey) throw new HttpError(409, 'TMS_API_KEY is not set');
  const brand = typeof req.body?.brand === 'string' && req.body.brand ? req.body.brand : null;
  return { started: await contactNew(await ensureTenant(config.tmsKey), { sinceHours: 24 * 365, max: 25, brand }) };
}));
ops.post('/demo-ndr', h(async (req) => {
  if (!config.tmsKey) throw new HttpError(409, 'TMS_API_KEY is not set');
  const tenant = await ensureTenant(config.tmsKey);
  const r = await (await clientFor(tenant)).createNdr({ reason_code: req.body?.reason_code, language: req.body?.language, customer_name: 'Demo Customer' });
  const awb = r.awb ?? r.data?.awb ?? r.ndr?.awb;
  return { id: (await startByAwb(tenant, awb, 'simulated')).conversation.id };
}));
ops.get('/brands', h(async () => Promise.all((await rows('select distinct brand from ndrs order by 1')).map(async ({ brand }) => ({ brand, ...(await brandSettings(brand)) })))));
ops.put('/brands/:brand', h(async (req) => {
  const b = req.body ?? {};
  const pick = (v, allowed) => (Array.isArray(v) ? allowed.filter((a) => v.includes(a)) : allowed);
  const s = { tone: b.tone === 'friendly' ? 'friendly' : 'neutral', actions: pick(b.actions, ACTIONS), languages: pick(b.languages, LANGS), autoContact: b.autoContact !== false };
  if (!s.languages.length) throw new HttpError(400, 'Pick at least one language');
  await rows('insert into brands values ($1,$2) on conflict (brand) do update set settings = excluded.settings', [req.params.brand, JSON.stringify(s)]);
  return s;
}));
app.use('/api/ops', ops);

app.use('/api', () => { throw new HttpError(404, 'Not found'); });
app.use((err, req, res, _next) => {
  const status = err instanceof TmsError ? (err.rejected ? 422 : 503) : (err.status ?? 500);
  if (status >= 500) log('request_failed', { path: req.path, error: err.name, code: err.code });
  res.status(status).json({ error: status === 500 ? 'Something went wrong' : status === 503 ? 'The TMS is not answering. Try again in a minute.' : err.message });
});
