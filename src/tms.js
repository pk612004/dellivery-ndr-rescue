// TMS client: shared rate limit, retries with backoff, pagination, idempotency keys.
import { AsyncLocalStorage } from 'node:async_hooks';
import { config } from './config.js';
import { db } from './db.js';
import { hash, log } from './privacy.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Failure lab only: inside this scope the answers to the first `lose` successful writes are thrown away.
export const lab = new AsyncLocalStorage();

export class TmsError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status; // 0 means we never got an answer
    this.code = code;
  }
  /** The TMS understood the request and said no. Retrying cannot help. */
  get rejected() {
    return this.status >= 400 && this.status < 500 && this.status !== 429 && this.status !== 408;
  }
}

export const tenantId = (key) => hash('tms:' + key).slice(0, 24);

/**
 * Sliding 60s window stored in Postgres, because serverless instances do not share memory.
 * Returns 0 when the call may go now, otherwise how long to wait.
 */
async function reserve(tenant, limit) {
  return (await db()).tx(async (c) => {
    await c.query('select pg_advisory_xact_lock(hashtext($1))', [tenant]);
    await c.query(`delete from tms_calls where tenant_id = $1 and at < clock_timestamp() - interval '60 seconds'`, [tenant]);
    const { rows } = await c.query(
      `select count(*)::int as n,
              extract(epoch from (min(at) + interval '60 seconds' - clock_timestamp())) * 1000 as wait
       from (select at from tms_calls where tenant_id = $1 order by at desc limit $2) t`,
      [tenant, limit],
    );
    if (rows[0].n >= limit) return Math.max(50, Math.ceil(Number(rows[0].wait)));
    await c.query('insert into tms_calls values ($1, clock_timestamp())', [tenant]);
    return 0;
  });
}

export function tmsClient(key, { limit = config.tmsPerMinute, deadlineMs = config.tmsDeadlineMs } = {}) {
  const tenant = tenantId(key);

  async function call(method, path, { body, idemKey, deadline = deadlineMs } = {}) {
    const until = Date.now() + deadline;
    let last = new TmsError(0, 'DEADLINE', 'TMS did not answer in time');
    for (let attempt = 0; ; attempt++) {
      let wait = await reserve(tenant, limit);
      while (wait > 0) {
        if (Date.now() + wait > until) throw last;
        await sleep(wait);
        wait = await reserve(tenant, limit);
      }
      let delay = Math.min(4000, config.tmsBackoffMs * 2 ** attempt) * (0.5 + Math.random() / 2);
      try {
        const res = await fetch(config.tmsBase + path, {
          method,
          signal: AbortSignal.timeout(config.tmsTimeoutMs),
          headers: {
            authorization: `Bearer ${key}`,
            ...(body ? { 'content-type': 'application/json' } : {}),
            ...(idemKey ? { 'idempotency-key': idemKey } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
        });
        const json = await res.json().catch(() => null);
        const scope = lab.getStore();
        if (scope && method === 'POST') {
          const lost = res.ok && scope.lose > 0;
          if (lost) scope.lose--;
          scope.log.push({ key: idemKey ?? null, status: res.status, lost });
          if (lost) throw new Error('response lost');
        }
        if (res.ok && json !== null) return json;
        last = new TmsError(res.ok ? 0 : res.status, json?.error?.code ?? 'BAD_RESPONSE', json?.error?.message ?? `HTTP ${res.status}`);
        if (last.rejected) throw last;
        if (res.status === 429) delay = Math.max(delay, Number(res.headers.get('retry-after') || 1) * 1000);
      } catch (e) {
        if (e instanceof TmsError) throw e;
        // Timeout or dropped connection. For a write this is ambiguous: it may have succeeded.
        // Safe to retry only because every write carries the same Idempotency-Key.
        last = new TmsError(0, 'NETWORK', 'No response from TMS');
      }
      log('tms_retry', { method, attempt: attempt + 1, status: last.status, code: last.code });
      if (Date.now() + delay > until) throw last;
      await sleep(delay);
    }
  }

  const PATH = { reattempt: 'reattempt', address: 'address', prepaid: 'payment-mode', rto: 'rto', 'opt-out': 'opt-out' };
  const write = (awb, op, body, idemKey) => {
    if (!idemKey) throw new Error('TMS writes need an idempotency key');
    return call('POST', `/v1/shipments/${encodeURIComponent(awb)}/${PATH[op]}`, { body, idemKey });
  };
  const list = (j) => j.data ?? j.items ?? j.ndrs ?? j.events ?? j.results ?? [];

  return {
    tenant,
    async ndrPage(page = 1, status = 'open') {
      const j = await call('GET', `/v1/ndr?status=${status}&page=${page}&per_page=50`);
      return { items: list(j), nextPage: j.next_page ?? null };
    },
    async ndrByAwb(awb) {
      return list(await call('GET', `/v1/ndr?awb=${encodeURIComponent(awb)}`)).find((n) => n.awb === awb) ?? null;
    },
    shipment: (awb) => call('GET', `/v1/shipments/${encodeURIComponent(awb)}`),
    /** true / false, or null when the TMS could not tell us quickly. */
    async pincode(pin) {
      try {
        const j = await call('GET', `/v1/pincodes/${pin}`, { deadline: Math.min(deadlineMs, 30000) });
        const d = j.data ?? j;
        return { ok: d.serviceable !== false, city: d.city ?? null };
      } catch (e) {
        return { ok: e.rejected ? false : null, city: null };
      }
    },
    write,
    /** Failure lab only: shows what happens without a key. Used on throwaway sandbox shipments. */
    unsafeWrite: (awb, op, body) => call('POST', `/v1/shipments/${encodeURIComponent(awb)}/${PATH[op]}`, { body }),
    registerWebhook: (url) => call('POST', '/v1/webhooks', { body: { url } }),
    createNdr: (body) => call('POST', '/v1/sandbox/ndr', { body }),
  };
}
