import { clock, config } from '../src/config.js';
import { mockTms } from './mock-tms.js';
import { customerMessage, ensureTenant, startByAwb } from '../src/service.js';
import { one } from '../src/db.js';

process.env.LOG ??= '0';
export const WED = '2026-12-23T04:30:00Z'; // Wednesday 10:00 IST
export const at = (iso) => { clock.now = () => new Date(iso); };
export async function setup(opts) {
  at(WED);
  Object.assign(config, { databaseUrl: '', llmKey: '', tmsPerMinute: 1e6, tmsPollPerMinute: 1e6, tmsBackoffMs: 2, tmsDeadlineMs: 4000, tmsTimeoutMs: 1500 });
  const tms = await mockTms(opts);
  config.tmsBase = tms.url;
  const tenant = await ensureTenant('test-key');
  /** Plays a whole conversation; returns every reply list, the final row and the TMS writes. */
  const play = async (turns, over = {}, source = 'eval') => {
    const ndr = tms.add(over);
    const { conversation, messages } = await startByAwb(tenant, ndr.awb, source);
    const replies = [];
    for (const t of turns) replies.push(await customerMessage(conversation.id, t));
    return { ndr, id: conversation.id, opening: messages[0].text, replies, writes: tms.writes(ndr.awb), row: await one('select * from conversations where id = $1', [conversation.id]) };
  };
  return { tms, tenant, play };
}
