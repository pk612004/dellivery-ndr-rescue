// Offline demo: the real app on a mock TMS with some sample conversations already played. No keys needed.
import fs from 'node:fs';
const { setup } = await import('../test/helpers.js');
const { config, clock } = await import('../src/config.js');
const { play } = await setup({ error: 0.03, lose: 0.05 });
clock.now = () => new Date();
const cases = fs.readFileSync(new URL('../data/sample_conversations.jsonl', import.meta.url), 'utf8').trim().split('\n').slice(0, 60).map((l) => JSON.parse(l));
for (const [i, c] of cases.entries()) await play(c.customer_turns, { reason_code: c.reason_code, brand: c.brand, customer: { name: 'Demo Customer', phone: String(9200000000 + i), preferred_language: c.language } });
Object.assign(config, { showDemoLogin: true, evalHooks: true });
const { app } = await import('../src/app.js');
app.listen(config.port, () => console.log(`demo on http://localhost:${config.port}`));
