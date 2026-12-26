import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { at, setup, WED } from './helpers.js';
import { config } from '../src/config.js';
import { one, rows } from '../src/db.js';
import { pollFeed, remindAndHandOver, retryWrites, tick } from '../src/jobs.js';
import { callAction, callInfo, customerMessage, opsAction, startByAwb, startConversation } from '../src/service.js';
import { tmsClient } from '../src/tms.js';
const { tms, tenant, play } = await setup();
after(() => tms.close());
const later = (min) => at(new Date(Date.parse(WED) + min * 60000).toISOString());

test('lost response after a successful write does not double-book', async () => {
  tms.loseNext = 2;
  const r = await play(['tomorrow evening', 'yes']);
  assert.equal(r.writes.length, 1);
  assert.match(r.replies[1][0], /Done/);
});
test('two simultaneous yes messages book once', async () => {
  const r = await play(['tomorrow evening']);
  await Promise.all([customerMessage(r.id, 'yes'), customerMessage(r.id, 'yes'), customerMessage(r.id, 'yes')]);
  assert.equal(tms.writes(r.ndr.awb).length, 1);
});
test('starting twice returns the same conversation and messages the customer once', async () => {
  const n = tms.add();
  const [a, b] = await Promise.all([startByAwb(tenant, n.awb, 'eval'), startByAwb(tenant, n.awb, 'eval')]);
  assert.equal(a.conversation.id, b.conversation.id);
  assert.equal((await rows('select 1 from messages where conversation_id = $1', [a.conversation.id])).length, 1);
});
test('TMS outage: customer is told it is not confirmed, the write completes later, exactly once', async () => {
  const r = await play(['tomorrow evening']);
  config.tmsDeadlineMs = 60; tms.faults.down = true;
  const [reply] = await customerMessage(r.id, 'yes');
  assert.match(reply, /not confirmed yet/);
  tms.faults.down = false; config.tmsDeadlineMs = 4000;
  later(5);
  await retryWrites(); await retryWrites();
  at(WED);
  assert.equal(tms.writes(r.ndr.awb).length, 1);
  const c = await one('select status, outcome from conversations where id = $1', [r.id]);
  assert.deepEqual([c.status, c.outcome], ['resolved', 'reattempt']);
  const last = await one('select text from messages where conversation_id = $1 order by id desc limit 1', [r.id]);
  assert.match(last.text, /Done/);
});
test('address write interrupted by an outage is retried with the same key', async () => {
  const r = await play(['House 7, Park Street, near City Mall, 560038'], { reason_code: 'ADDRESS_ISSUE' });
  config.tmsDeadlineMs = 60; tms.loseNext = 1000; // every write lands, every answer is lost
  await customerMessage(r.id, 'yes');
  tms.loseNext = 0; config.tmsDeadlineMs = 4000;
  later(5); await retryWrites(); at(WED);
  assert.equal(tms.writes(r.ndr.awb).length, 1);
  assert.equal((await one('select outcome from conversations where id = $1', [r.id])).outcome, 'address_update');
});
test('4xx is not retried and goes to ops', async () => {
  const r = await play(['tomorrow evening']);
  at('2026-12-30T04:30:00Z'); // the confirmed date is now in the past, so the TMS says no
  const posts = () => tms.calls.filter((c) => c.startsWith('POST')).length;
  const before = posts();
  await customerMessage(r.id, 'yes');
  at(WED);
  assert.equal(posts() - before, 1); // the write is sent once, never retried
  assert.equal((await one('select status from conversations where id = $1', [r.id])).status, 'needs_ops');
});
test('pagination reads every page and resumes after errors', async () => {
  for (let i = 0; i < 130; i++) tms.add();
  tms.faults.error = 0.3;
  await pollFeed(tenant, 10);
  tms.faults.error = 0;
  assert.equal((await one('select count(*)::int as n from ndrs')).n, tms.ndrs.length);
});
test('client-side limiter keeps calls inside the per-minute budget', async () => {
  const c = tmsClient('limiter-key', { limit: 5, deadlineMs: 200 });
  const res = await Promise.allSettled(Array.from({ length: 9 }, () => c.ndrPage(1)));
  assert.equal(res.filter((r) => r.status === 'fulfilled').length, 5);
});
test('429 is honoured and then succeeds', async () => {
  const saved = tms.stamps; tms.stamps = [Date.now() - 59300]; tms.faults.perMinute = 1;
  assert.ok((await tmsClient('k429').ndrPage(1)).items.length);
  tms.stamps = saved; tms.faults.perMinute = 1e9;
});
test('one reminder, then ops; a late reply is still handled', async () => {
  const r = await play([]);
  for (const m of [50, 55, 100, 200, 400]) { later(m); await remindAndHandOver(); }
  assert.equal((await rows('select 1 from messages where conversation_id = $1', [r.id])).length, 2);
  assert.equal((await one('select status from conversations where id = $1', [r.id])).status, 'needs_ops');
  at(WED);
  await customerMessage(r.id, 'tomorrow evening'); await customerMessage(r.id, 'yes');
  assert.equal(tms.writes(r.ndr.awb).length, 1);
});
test('opt-out covers every later shipment to the same phone, and no reminder goes out', async () => {
  const customer = { name: 'Ravi', phone: '9812345678', preferred_language: 'en' };
  const first = await play([], { customer }, 'live'), second = await play(['STOP'], { customer }, 'live');
  assert.equal(second.replies.flat().length, 1);
  assert.deepEqual((await startConversation(tenant, tms.add({ customer }))).messages, []);
  later(60); await remindAndHandOver(); at(WED);
  assert.equal((await rows('select 1 from messages where conversation_id = $1', [first.id])).length, 1);
  assert.deepEqual(await customerMessage(second.id, 'hello?'), []);
});
test('eval chats share a sandbox phone, so STOP on one does not mute the next', async () => {
  const customer = { name: 'Test', phone: '9167021521', preferred_language: 'en' };
  const first = await play(['STOP'], { customer });
  assert.equal((await play(['tomorrow evening', 'yes'], { customer })).writes.length, 1);
  assert.deepEqual((await startByAwb(tenant, first.ndr.awb, 'eval')).messages, []);
});
test('a re-attempt the desk already booked is not booked again', async () => {
  const r = await play(['tomorrow evening']);
  tms.shipments.get(r.ndr.awb).writes.push({ op: 'reattempt', date: '2026-12-25', slot: 'morning' });
  await customerMessage(r.id, 'yes');
  assert.equal(tms.writes(r.ndr.awb).length, 1);
  assert.equal((await one('select status from conversations where id = $1', [r.id])).status, 'needs_ops');
});
test('every write keeps the words that caused it', async () => {
  const r = await play(['parso shaam ko bhej do', 'nahi, subah', 'haan']);
  const w = await one('select evidence from writebacks where conversation_id = $1', [r.id]);
  assert.deepEqual(w.evidence.map((e) => e.said), ['parso shaam ko bhej do', 'nahi, subah', 'haan']);
  assert.deepEqual([w.evidence[0].understood.day, w.evidence[1].understood.slot], ['2026-12-25', 'morning']);
  assert.match(w.evidence[1].agent, /subah/);
});
test('no reply: reminder, then the desk plus one call; answering lets the agent finish', async () => {
  const r = await play([]);
  for (const m of [50, 100]) { later(m); await remindAndHandOver(); }
  const row = () => one('select * from conversations where id = $1', [r.id]);
  assert.deepEqual([(await row()).status, (await row()).call_state], ['needs_ops', 'ringing']);
  assert.match((await callInfo(await row())).opening, /automated assistant/);
  await callAction(r.id, 'answer');
  await customerMessage(r.id, 'tomorrow evening'); await customerMessage(r.id, 'yes');
  await callAction(r.id, 'end');
  assert.equal((await row()).status, 'resolved');
  await assert.rejects(opsAction(r.id, 'call'));
  at(WED);
});
test('unanswered call is marked missed, addresses are never asked by voice, opted-out customers are not called', async () => {
  const a = await play([], { reason_code: 'ADDRESS_ISSUE' });
  await opsAction(a.id, 'call');
  const row = await one('select * from conversations where id = $1', [a.id]);
  assert.equal((await callInfo(row)).typed, true);
  later(3); assert.equal(await callInfo(row), null); await remindAndHandOver(); at(WED);
  assert.equal((await one('select call_state from conversations where id = $1', [a.id])).call_state, 'missed');
  const s = await play(['STOP']);
  await assert.rejects(opsAction(s.id, 'call'));
});
test('tick is throttled', async () => {
  await tick();
  assert.deepEqual(await tick(), { skipped: true });
});
