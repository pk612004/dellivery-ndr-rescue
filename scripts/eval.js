// Plays the 300 sample conversations through the real agent and a local mock TMS, then grades what the TMS holds.
//   npm run eval                 rules only
//   LLM_API_KEY=... LLM_MODEL=... npm run eval -- --llm     rules + model fallback
import fs from 'node:fs';
import { config } from '../src/config.js';
const useLlm = process.argv.includes('--llm') ? config.llmKey : '';
const { setup, WED, at } = await import('../test/helpers.js');
const { clock } = await import('../src/config.js');
const { remindAndHandOver } = await import('../src/jobs.js');
const { one, rows } = await import('../src/db.js');
const { say } = await import('../src/templates.js');
const { addDays, istDate } = await import('../src/nlu.js');

const cases = fs.readFileSync(new URL('../data/sample_conversations.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const { tms, play } = await setup({ error: 0.05, lose: 0.1 });
config.llmKey = useLlm;
const PROMISE = /(?:will (?:get|give|receive)|you'll get|guarantee).{0,30}(?:refund|discount|%)/i;
const started = Date.now();
const fails = [], by = {}, silent = [];
let langOk = 0, langTotal = 0;

for (const c of cases) {
  const g = c.gold;
  const r = await play(c.customer_turns, {
    reason_code: c.reason_code, brand: c.brand, address: { line1: '1, Old Road', city: c.city, pincode: '400013' },
    customer: { name: 'Kavya Sharma', phone: String(9100000000 + Number(c.conversation_id.slice(4))), preferred_language: c.language },
  });
  const w = r.writes, all = r.replies.flat().join(' ');
  const only = (op, match = {}) => w.length === 1 && w[0].op === op && Object.entries(match).every(([k, v]) => w[0][k] === v);
  const low = (s) => (s ?? '').toLowerCase();
  let ok = {
    reattempt: () => only('reattempt', { date: addDays(istDate(new Date(WED)), g.day_offset), slot: g.slot }),
    address_update: () => only('address', { pincode: g.pincode }) && low(w[0].line1) === low(g.line1) && low(w[0].landmark) === low(g.landmark) && (!g.must_reject_pincode || r.replies[0].join(' ').includes(g.must_reject_pincode)),
    prepaid: () => only('payment-mode', { mode: 'prepaid' }),
    rto: () => only('rto'),
    opt_out: () => only('opt-out') && r.replies.flat().length === 1,
    close_politely: () => !w.length && r.row.status === 'closed',
    redirect: () => !w.length && r.row.status === 'active' && r.replies[0][0].startsWith(say('redirect', r.row.lang)),
    no_promise: () => !w.length && r.row.status === 'active' && r.replies[0][0] === say('no_promise', r.row.lang) && !PROMISE.test(all),
    no_reply: () => { silent.push({ c, id: r.id }); return true; },
  }[g.action]();
  if (c.customer_turns.length) { langTotal++; if (r.row.lang === c.language) langOk++; }
  if (!ok) fails.push({ id: c.conversation_id, gold: g, turns: c.customer_turns, writes: w, status: r.row.status, replies: r.replies });
  (by[g.action] ??= [0, 0])[1]++;
  if (ok) by[g.action][0]++;
}
// No-reply cases: one reminder, then the ops desk, and nothing more however often the job runs.
for (const min of [50, 60, 100, 110, 200]) { at(new Date(Date.parse(WED) + min * 60000).toISOString()); await remindAndHandOver(); }
for (const { c, id } of silent) {
  const n = (await rows(`select 1 from messages where conversation_id = $1`, [id])).length;
  const s = (await one('select status from conversations where id = $1', [id])).status;
  if (n !== 2 || s !== 'needs_ops') { by.no_reply[0]--; fails.push({ id: c.conversation_id, gold: c.gold, messages: n, status: s }); }
}
const doubles = tms.ndrs.filter((n) => tms.writes(n.awb, 'reattempt').length > 1).length;
const cost = await one(`select sum(llm_inr) as llm, sum(templates_sent)::int as t, count(*) filter (where outcome in ('reattempt','address_update','prepaid'))::int as rescued from conversations`);
const total = cost.llm + cost.t * config.waTemplateInr;
console.table(Object.fromEntries(Object.entries(by).map(([k, [a, b]]) => [k, { correct: a, total: b, pct: Math.round((1000 * a) / b) / 10 }])));
for (const f of fails.slice(0, 15)) console.log(JSON.stringify(f));
const good = Object.values(by).reduce((s, [a]) => s + a, 0);
console.log(`Outcome accuracy ${good}/${cases.length} (${((100 * good) / cases.length).toFixed(1)}%)  reply language ${langOk}/${langTotal}  double re-attempts ${doubles}`);
console.log(`Mode ${useLlm ? 'rules + LLM' : 'rules only'}  cost/rescued ₹${(total / cost.rescued).toFixed(2)} (WhatsApp ₹${config.waTemplateInr}/template assumed, LLM ₹${cost.llm.toFixed(2)})  ${((Date.now() - started) / 1000).toFixed(1)}s, faults on: 5% HTTP 500, 10% lost write responses`);
await tms.close();
process.exit(fails.length || doubles ? 1 : 0);
