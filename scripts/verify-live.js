// Checks the integration against the REAL sandbox through a running deployment's eval hooks.
//   APP_URL=https://... npm run verify:live      (uses TMS_API_KEY, or creates a throwaway tenant)
import { config } from '../src/config.js';
import { tmsClient } from '../src/tms.js';

const app = process.env.APP_URL || `http://localhost:${config.port}`;
let key = config.tmsKey;
if (!key) {
  const r = await fetch(config.tmsBase + '/v1/sandbox/tenants', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"name":"verify"}' });
  const j = await r.json();
  if (!r.ok) { console.error('Sandbox cannot create a tenant right now:', r.status, j.error?.code); process.exit(2); }
  key = j.api_key ?? j.key ?? j.data?.api_key ?? j.tenant?.api_key;
}
const tms = tmsClient(key, { limit: 12 }); // the app under test shares this key's 30 per minute
const post = async (path, body) => {
  const r = await fetch(app + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${path} ${r.status} ${j.error}`);
  return j;
};
const cases = [
  ['CUSTOMER_NOT_REACHABLE', 'hinglish', ['parso shaam ko bhej do', 'haan sahi hai']],
  ['ADDRESS_ISSUE', 'en', ['Flat 302, Shanti Apartments, near SBI ATM, pincode 56003', 'Sorry, 560038', 'Yes, correct']],
  ['COD_NOT_READY', 'hi', ['क्या मैं ऑनलाइन भुगतान कर सकता हूँ?', 'हाँ']],
  ['CUSTOMER_REFUSED', 'ta', ['நான் இதை ஆர்டர் செய்யவில்லை', 'ஆம்']],
  ['CUSTOMER_NOT_REACHABLE', 'en', ['STOP']],
];
const run = async ([reason_code, language, turns]) => {
  const n = await tms.createNdr({ reason_code, language, customer_name: 'Test Customer' });
  const awb = n.awb ?? n.data?.awb ?? n.ndr?.awb;
  const c = await post('/api/eval/conversations', { awb, tms_api_key: key });
  const log = [`\n== ${reason_code} ${language} ${awb}`, `agent: ${c.messages[0].text}`];
  for (const text of turns) log.push(`customer: ${text}`, ...(await post(`/api/eval/conversations/${c.conversation_id}/messages`, { text })).messages.map((m) => `agent: ${m.text}`));
  log.push('TMS: ' + JSON.stringify(await tms.shipment(awb)));
  return log.join('\n');
};
for (const r of await Promise.allSettled(cases.map(run))) console.log(r.status === 'fulfilled' ? r.value : `FAILED ${r.reason.message}`);
