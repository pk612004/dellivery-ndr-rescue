// Background work, run by one idempotent tick: poll the TMS, contact new NDRs, remind, hand over, retry writes.
import { clock, config } from './config.js';
import { one, rows } from './db.js';
import { log } from './privacy.js';
import { addEvent, brandSettings, clientFor, ensureTenant, isOptedOut, resumePending, ring, RING_SECONDS, saveNdr, startConversation } from './service.js';
import { say } from './templates.js';

const minutesAgo = (m) => new Date(clock.now().getTime() - m * 60000);

/** Reads the next pages of the feed. The cursor is stored, so any instance can continue the scan. */
export async function pollFeed(tenant, pages = config.pollPages) {
  const tms = await clientFor(tenant, { limit: config.tmsPollPerMinute, deadlineMs: 20000 });
  let { poll_page: page } = await one('select poll_page from tenants where id = $1', [tenant]);
  let read = 0, fresh = 0;
  try {
    for (; read < pages; read++) {
      const { items, nextPage } = await tms.ndrPage(page);
      for (const n of items) if (await saveNdr(tenant, n)) fresh++;
      page = nextPage ?? 1;
      await rows('update tenants set poll_page = $2, last_poll_at = $3 where id = $1', [tenant, page, clock.now()]);
      if (!nextPage) { read++; break; }
    }
  } catch (e) {
    log('poll_stopped', { page, code: e.code }); // the next tick resumes from the saved page
  }
  return { read, fresh };
}

/** Contacts NDRs that have no conversation yet. */
export async function contactNew(tenant, { sinceHours = config.autoContactHours, max = 50, brand = null, source = 'live' } = {}) {
  const due = await rows(
    `select n.data from ndrs n left join conversations c on c.tenant_id = n.tenant_id and c.ndr_id = n.ndr_id
     where n.tenant_id = $1 and c.id is null and n.attempted_at > $2 and ($3::text is null or n.brand = $3)
     order by n.attempted_at desc limit $4`,
    [tenant, minutesAgo(sinceHours * 60), brand, max]);
  let started = 0;
  for (const { data } of due) {
    if (!(await brandSettings(data.brand)).autoContact) continue;
    if ((await startConversation(tenant, data, source)).conversation) started++;
  }
  return started;
}

/** One reminder, then the ops desk. The UPDATE claims each row, so parallel ticks cannot send twice. */
export async function remindAndHandOver() {
  const remind = await rows(
    `update conversations set reminded_at = $1 where status = 'active' and reminded_at is null and last_out_at < $2
       and (last_in_at is null or last_in_at <= last_out_at) returning *`,
    [clock.now(), minutesAgo(config.reminderMinutes)]);
  for (const c of remind) {
    const ndr = (await one('select data from ndrs where tenant_id = $1 and awb = $2', [c.tenant_id, c.awb])).data;
    if (await isOptedOut(c.tenant_id, ndr, c.source)) {
      await rows(`update conversations set status = 'opted_out' where id = $1`, [c.id]);
      continue;
    }
    await rows(`insert into messages (conversation_id, role, text, at) values ($1,'agent',$2,$3)`, [c.id, say('reminder', c.lang), clock.now()]);
    await rows('update conversations set last_out_at = $2, templates_sent = templates_sent + 1 where id = $1', [c.id, clock.now()]);
    await addEvent(c, 'reminder_sent');
  }
  const handed = await rows(
    `update conversations set status = 'needs_ops' where status = 'active' and reminded_at < $1 and last_out_at < $1
       and (last_in_at is null or last_in_at <= last_out_at) returning *`,
    [minutesAgo(config.handoffMinutes)]);
  const hour = new Date(clock.now().getTime() + 5.5 * 36e5).getUTCHours();
  for (const c of handed) {
    await addEvent(c, 'status_needs_ops', { why: 'no_reply' });
    if (!c.call_state && hour >= 9 && hour < 21) await ring(c); // the desk already has the chat; the call is an extra try
  }
  const missed = await rows(`update conversations set call_state = 'missed' where call_state = 'ringing' and call_at < $1 returning *`, [minutesAgo(RING_SECONDS / 60)]);
  for (const c of missed) await addEvent(c, 'call_missed');
  return { reminded: remind.length, handed: handed.length };
}

export async function retryWrites(max = 10) {
  const due = await rows(
    `select distinct conversation_id as id from writebacks where status = 'pending' and created_at < $1 limit $2`, [minutesAgo(2), max]);
  for (const { id } of due) await resumePending(id).catch((e) => log('resume_failed', { error: e.name }));
  return due.length;
}

/** Safe to call from anywhere, any number of times: a database lease lets one tick run per 50 seconds. */
export async function tick() {
  const lease = await one(
    `insert into leases values ('tick', clock_timestamp() + interval '50 seconds')
     on conflict (name) do update set until = excluded.until where leases.until < clock_timestamp() returning name`);
  if (!lease) return { skipped: true };
  const out = { ...(await remindAndHandOver()), retried: await retryWrites() };
  if (config.tmsKey) {
    const tenant = await ensureTenant(config.tmsKey);
    Object.assign(out, await pollFeed(tenant));
    out.started = await contactNew(tenant);
  }
  log('tick', out);
  return out;
}
