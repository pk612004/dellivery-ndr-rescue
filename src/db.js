// Postgres in production, PGlite (Postgres compiled to WASM) for local runs and tests. Same SQL for both.
import { config } from './config.js';

const SCHEMA = `
select pg_advisory_xact_lock(4242); -- two cold starts must not create the tables at the same time
create table if not exists tenants (
  id text primary key, key_enc text not null, poll_page int not null default 1, last_poll_at timestamptz,
  created_at timestamptz not null default now());
create table if not exists ndrs (
  tenant_id text not null, awb text not null, ndr_id text not null, brand text, reason_code text,
  attempted_at timestamptz, data jsonb not null, created_at timestamptz not null default now(),
  primary key (tenant_id, awb));
create table if not exists conversations (
  id text primary key, tenant_id text not null, awb text not null, ndr_id text not null,
  brand text, reason_code text, lang text not null, source text not null default 'live',
  status text not null default 'active', outcome text, state jsonb not null default '{}',
  llm_inr double precision not null default 0, templates_sent int not null default 0,
  contacted_at timestamptz not null, last_out_at timestamptz, last_in_at timestamptz,
  reminded_at timestamptz, resolved_at timestamptz, locked_until timestamptz,
  unique (tenant_id, ndr_id));
create index if not exists conv_status on conversations (status, last_out_at);
create table if not exists messages (
  id bigserial primary key, conversation_id text not null, role text not null, text text not null, at timestamptz not null);
create index if not exists msg_conv on messages (conversation_id, id);
create table if not exists events (
  id bigserial primary key, tenant_id text not null, awb text not null, type text not null,
  detail jsonb not null default '{}', at timestamptz not null);
create index if not exists ev_awb on events (tenant_id, awb, id);
create table if not exists writebacks (
  idem_key text primary key, conversation_id text not null, tenant_id text not null, awb text not null,
  op text not null, payload jsonb not null, status text not null default 'pending',
  attempts int not null default 0, error text, created_at timestamptz not null, done_at timestamptz);
create unique index if not exists one_reattempt on writebacks (tenant_id, awb) where op = 'reattempt' and status <> 'rejected';
create table if not exists opt_outs (
  tenant_id text not null, phone_hash text not null, at timestamptz not null, primary key (tenant_id, phone_hash));
create table if not exists tms_calls (tenant_id text not null, at timestamptz not null);
create index if not exists tms_calls_at on tms_calls (tenant_id, at);
create table if not exists brands (brand text primary key, settings jsonb not null);
alter table writebacks add column if not exists evidence jsonb;
alter table conversations add column if not exists call_state text;
alter table conversations add column if not exists call_at timestamptz;
create table if not exists leases (name text primary key, until timestamptz not null);
`;

let ready;
export function db() {
  ready ??= (async () => {
    let client;
    if (config.databaseUrl) {
      const { default: pg } = await import('pg');
      const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 5 });
      client = {
        query: (sql, args) => pool.query(sql, args),
        async tx(fn) {
          const c = await pool.connect();
          try {
            await c.query('begin');
            const r = await fn(c);
            await c.query('commit');
            return r;
          } catch (e) {
            await c.query('rollback').catch(() => {});
            throw e;
          } finally {
            c.release();
          }
        },
        exec: (sql) => pool.query(sql),
      };
    } else {
      const { PGlite } = await import('@electric-sql/pglite');
      const lite = new PGlite(process.env.PGLITE_DIR || undefined);
      client = { query: (s, a) => lite.query(s, a), tx: (fn) => lite.transaction(fn), exec: (s) => lite.exec(s) };
    }
    await client.exec(SCHEMA);
    return client;
  })().catch((e) => {
    ready = undefined; // let the next request retry a failed connection
    throw e;
  });
  return ready;
}

export const rows = async (sql, args) => (await (await db()).query(sql, args)).rows;
export const one = async (sql, args) => (await rows(sql, args))[0];
