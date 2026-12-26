// Local stand-in for the TMS sandbox, built from its public docs, with switchable faults.
import http from 'node:http';
import { clock } from '../src/config.js';
import { addDays, istDate, weekday } from '../src/nlu.js';

export async function mockTms({ error = 0, lose = 0, perMinute = 1e9, unserviceable = ['999999', '110099'], seed = 1 } = {}) {
  let r = seed;
  const rand = () => ((r = (r * 48271) % 2147483647) / 2147483647); // repeatable faults
  const t = { faults: { error, lose, perMinute, down: false }, ndrs: [], shipments: new Map(), keys: new Map(), calls: [], stamps: [], loseNext: 0 };
  t.add = (over = {}) => {
    const n = t.ndrs.length + 1;
    const ndr = {
      ndr_id: `NDRT${n}`, awb: `DLVT${100000 + n}`, brand: 'Plum', reason_code: 'CUSTOMER_NOT_REACHABLE', courier_remark: 'Phone switched off', attempt_no: 1,
      attempted_at: clock.now().toISOString(), payment_mode: 'COD', cod_amount: 499,
      customer: { name: 'Kavya Sharma', phone: String(9000000000 + n), preferred_language: 'en' },
      address: { line1: '108, Civil Lines', city: 'Mumbai', pincode: '400013' }, items: [{ sku: 'S1', name: 'Kurta', qty: 1 }], ...over,
    };
    t.ndrs.push(ndr);
    t.shipments.set(ndr.awb, { writes: [] });
    return ndr;
  };
  t.writes = (awb, op) => t.shipments.get(awb).writes.filter((w) => !op || w.op === op);

  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const url = new URL(req.url, 'http://x');
    const body = raw ? JSON.parse(raw) : {};
    const reply = (s, j, hd = {}) => { res.writeHead(s, { 'content-type': 'application/json', ...hd }); res.end(JSON.stringify(j)); };
    const fail = (s, code) => reply(s, { error: { code, message: code } });
    t.calls.push(`${req.method} ${url.pathname}`);
    if (!req.headers.authorization) return fail(401, 'UNAUTHORIZED');
    t.stamps = t.stamps.filter((x) => x > Date.now() - 60000);
    if (t.stamps.length >= t.faults.perMinute) return reply(429, { error: { code: 'RATE_LIMITED' } }, { 'retry-after': '1' });
    t.stamps.push(Date.now());
    if (t.faults.down || rand() < t.faults.error) return fail(500, 'INTERNAL');

    if (url.pathname === '/v1/ndr') {
      const awb = url.searchParams.get('awb');
      if (awb) return reply(200, { data: t.ndrs.filter((n) => n.awb === awb), next_page: null });
      const page = Number(url.searchParams.get('page')), per = Number(url.searchParams.get('per_page'));
      return reply(200, { data: t.ndrs.slice((page - 1) * per, page * per), next_page: page * per < t.ndrs.length ? page + 1 : null });
    }
    const pin = /^\/v1\/pincodes\/(\d+)$/.exec(url.pathname);
    if (pin) return reply(200, { pincode: pin[1], serviceable: !unserviceable.includes(pin[1]) });
    const sh = /^\/v1\/shipments\/([^/]+)$/.exec(url.pathname);
    if (sh && t.shipments.has(sh[1])) {
      const last = t.writes(sh[1], 'reattempt').at(-1);
      return reply(200, { awb: sh[1], next_attempt: last ? { date: last.date, slot: last.slot } : null });
    }
    const w = /^\/v1\/shipments\/([^/]+)\/([^/]+)$/.exec(url.pathname);
    if (!w || !['reattempt', 'address', 'payment-mode', 'rto', 'opt-out'].includes(w[2]) || !t.shipments.has(w[1])) return fail(404, 'NOT_FOUND');
    const key = req.headers['idempotency-key'];
    if (key && t.keys.has(key)) return reply(200, t.keys.get(key));
    if (w[2] === 'reattempt') {
      const today = istDate(clock.now());
      if (body.date < today || body.date > addDays(today, 3) || weekday(body.date) === 0) return fail(422, 'INVALID_DATE');
    }
    if (w[2] === 'address' && (!/^\d{6}$/.test(body.pincode) || unserviceable.includes(body.pincode))) return fail(422, 'UNSERVICEABLE');
    t.shipments.get(w[1]).writes.push({ op: w[2], ...body });
    if (key) t.keys.set(key, { ok: true });
    if (t.loseNext > 0 || rand() < t.faults.lose) { t.loseNext--; return req.socket.destroy(); } // applied, but the answer never arrives
    return reply(200, { ok: true });
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.url = `http://127.0.0.1:${server.address().port}`;
  t.close = () => { server.closeAllConnections(); return new Promise((ok) => server.close(ok)); };
  return t;
}
