import crypto from 'node:crypto';
import { config } from './config.js';

const ADDRESS_WORDS =
  /(flat|house|plot|door|h\.?\s?no|floor|tower|block|sector|lane|gali|street|road|cross|stage|nagar|colony|apartments?|society|layout|extension|enclave|vihar|marg|chowk|landmark|near|opposite|behind|ke paas|ke samne|के पास|के सामने|मकान|गली|रोड|नगर|कॉलोनी|सेक्टर|அருகில்|எதிரில்|தெரு|சாலை|நகர்)/iu;

/** Masks personal data in free text before it can reach a log line or an LLM prompt. */
export function maskText(text, known = {}) {
  let out = String(text ?? '');
  for (const part of String(known.name ?? '').split(/\s+/)) {
    if (part.length > 2) out = out.replace(new RegExp(part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu'), '[NAME]');
  }
  out = out
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)*/g, '[EMAIL]')
    .replace(/(?:\+?91[\s-]?)?[6-9]\d(?:[\s-]?\d){8}(?!\d)/g, '[PHONE]')
    .replace(/(?<!\d)\d{3}\s?\d{3}(?!\d)/g, '[PINCODE]');
  // Mask whole clauses that look like an address: a missed house number is worse than a lost word.
  return out
    .split(/([,.।\n;]+)/)
    .map((c) => (ADDRESS_WORDS.test(c) ? ' [ADDRESS]' : c))
    .join('')
    .replace(/\d{5,}/g, '[NUMBER]');
}

export const maskPhone = (p) => (p ? '••••••' + String(p).slice(-4) : '');

/** Structured log line. Only ids, codes and counts are passed in; strings are masked as a second net. */
export function log(event, fields = {}) {
  const safe = Object.fromEntries(
    Object.entries(fields).map(([k, v]) => [k, typeof v === 'string' && !/^(awb|id|path)$/.test(k) ? maskText(v) : v]),
  );
  if (process.env.LOG !== '0') console.log(JSON.stringify({ at: new Date().toISOString(), event, ...safe }));
}

export const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
export const hmac = (s) => crypto.createHmac('sha256', config.appSecret).update(String(s)).digest('hex');

const aesKey = () => crypto.createHash('sha256').update('tms-key:' + config.appSecret).digest();
export function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', aesKey(), iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
export function decrypt(blob) {
  const b = Buffer.from(blob, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', aesKey(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
