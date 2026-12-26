import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { config } from '../src/config.js';
import { app } from '../src/app.js';
import { maskText } from '../src/privacy.js';
import { LANGS, say, templateKeys } from '../src/templates.js';
import { one, rows } from '../src/db.js';
const { tms } = await setup();
Object.assign(config, { evalHooks: true, opsPassword: 'pw' });
const server = app.listen(0);
await new Promise((ok) => server.once('listening', ok));
const base = `http://127.0.0.1:${server.address().port}`;
after(() => { server.close(); server.closeAllConnections(); return tms.close(); });
let cookie = '';
const call = async (method, path, body, headers = {}) => {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie, ...headers }, body: body && JSON.stringify(body) });
  return { status: r.status, headers: r.headers, json: await r.json() };
};
const start = async (over) => (await call('POST', '/api/eval/conversations', { awb: tms.add(over).awb, tms_api_key: 'k' })).json;

test('eval hooks have the exact contract', async () => {
  const s = await start();
  assert.deepEqual(Object.keys(s).sort(), ['conversation_id', 'messages']);
  assert.deepEqual(Object.keys(s.messages[0]), ['text']);
  const m = await call('POST', `/api/eval/conversations/${s.conversation_id}/messages`, { text: 'tomorrow evening' });
  assert.deepEqual(Object.keys(m.json), ['messages']);
  assert.equal((await call('POST', '/api/eval/conversations', { awb: 'nope', tms_api_key: 'k' })).status, 404);
  assert.equal((await call('POST', '/api/eval/conversations/none/messages', { text: 'x' })).status, 404);
  config.evalHooks = false;
  assert.equal((await call('POST', '/api/eval/conversations', { awb: 'x', tms_api_key: 'k' })).status, 404);
  config.evalHooks = true;
});
test('console needs a login, then supports takeover, reply, release', async () => {
  const id = (await start()).conversation_id;
  assert.equal((await call('GET', '/api/ops/conversations')).status, 401);
  assert.equal((await call('GET', '/api/ops/conversations', null, { cookie: 'ops=9999999999999.bad' })).status, 401);
  assert.equal((await call('POST', '/api/login', { password: 'no' })).status, 401);
  cookie = (await call('POST', '/api/login', { password: 'pw' })).headers.get('set-cookie').split(';')[0];
  assert.equal((await call('POST', `/api/ops/conversations/${id}/message`, { text: 'hi' })).status, 409);
  await call('POST', `/api/ops/conversations/${id}/takeover`);
  assert.equal((await call('POST', `/api/ops/conversations/${id}/message`, { text: 'Hi, Fatima here' })).status, 200);
  assert.deepEqual((await call('POST', `/api/chat/${id}`, { text: 'tomorrow evening' })).json.messages, []); // agent stays silent
  await call('POST', `/api/ops/conversations/${id}/release`);
  assert.equal((await call('POST', `/api/chat/${id}`, { text: 'tomorrow evening' })).json.messages.length, 1);
  const v = (await call('GET', `/api/ops/conversations/${id}`)).json;
  assert.match(v.ndr.customer.phone, /^•+\d{4}$/);
  assert.ok(v.events.some((e) => e.type === 'ops_takeover'));
});
test('STOP works during human takeover and then blocks ops messages', async () => {
  const id = (await start()).conversation_id;
  await call('POST', `/api/ops/conversations/${id}/takeover`);
  assert.equal((await call('POST', `/api/chat/${id}`, { text: 'STOP' })).json.messages.length, 1);
  assert.equal((await call('POST', `/api/ops/conversations/${id}/message`, { text: 'please' })).status, 409);
});
test('the hub counts every conversation once and shows it in one bay', async () => {
  const hub = (await call('GET', '/api/ops/hub')).json, m = (await call('GET', '/api/ops/metrics')).json;
  assert.equal(Object.values(hub.counts).reduce((a, b) => a + b, 0), m.contacted);
  assert.equal(new Set(hub.parcels.map((p) => p.id)).size, hub.parcels.length);
  for (const [bay, n] of Object.entries(hub.counts)) assert.equal((await call('GET', '/api/ops/conversations?bay=' + bay)).json.total, n);
  assert.equal((await call('GET', '/api/ops/conversations?replied=1')).json.total, m.replied);
  assert.ok(hub.parcels.length > 0 && !JSON.stringify(hub).includes('phone'));
});
test('list filters and metrics agree with the data', async () => {
  const id = (await start({ brand: 'Snitch' })).conversation_id;
  for (const text of ['tomorrow evening', 'yes']) await call('POST', `/api/chat/${id}`, { text });
  const l = (await call('GET', '/api/ops/conversations?brand=Snitch&outcome=reattempt')).json;
  assert.deepEqual(l.items.map((i) => i.id), [id]);
  const m = (await call('GET', '/api/ops/metrics?brand=Snitch')).json;
  assert.deepEqual([m.contacted, m.rescued, m.rescued_pct], [1, 1, 100]);
});
test('brand settings limit what the agent may do', async () => {
  await call('PUT', '/api/ops/brands/Sugar', { actions: ['reattempt'], languages: ['en'], tone: 'friendly' });
  const s = await start({ brand: 'Sugar', customer: { name: 'A', phone: '9111111111', preferred_language: 'hi' } });
  assert.match(s.messages[0].text, /^👋 Hi/);
  await call('POST', `/api/chat/${s.conversation_id}`, { text: 'I want to pay online' });
  assert.equal((await one('select status from conversations where id = $1', [s.conversation_id])).status, 'needs_ops');
});
test('PII is masked before logs and prompts', () => {
  const m = maskText('I am Kavya, call 98765 43210 or +91-9876543210, a@b.co. Flat 302, Shanti Apartments, near SBI ATM, 560038', { name: 'Kavya Sharma' });
  for (const s of ['Kavya', '98765', '9876543210', 'a@b.co', '302', 'Shanti', 'SBI', '560038']) assert.ok(!m.includes(s), `${s} leaked: ${m}`);
});
test('TMS keys are stored encrypted', async () => {
  for (const t of await rows('select key_enc from tenants')) assert.ok(!t.key_enc.includes('test-key'));
});
test('every template exists in every language and none promises money', () => {
  const v = { name: 'A', brand: 'B', awb: 'C', item: 'D', amount: 1, mode: 'm', contact: 'c', date: '2026-12-24', slot: 'evening', list: 'x', bad: '1', line1: 'l', landmark: 'k', pincode: '1' };
  for (const k of templateKeys) for (const l of LANGS) {
    const t = say(k, l, v);
    assert.ok(t && !t.includes('undefined'), `${k}/${l}`);
    assert.doesNotMatch(t, /refund|discount|cashback|रिफंड|छूट|தள்ளுபடி/i);
  }
});
