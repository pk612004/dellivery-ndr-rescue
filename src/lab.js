// Failure lab: breaks the network on purpose, against the real TMS sandbox, and shows what the TMS ended up with.
import { clock } from './config.js';
import { addDays, checkSlot, istDate } from './nlu.js';
import { clientFor, customerMessage, HttpError, startByAwb } from './service.js';
import { lab } from './tms.js';

const bookings = (s) => (s.timeline ?? []).filter((e) => e.event === 'REATTEMPT_SCHEDULED');

export async function runLab(tenant, scenario) {
  if (!['lost_response', 'double_yes'].includes(scenario)) throw new HttpError(400, 'Unknown scenario');
  const tms = await clientFor(tenant, { deadlineMs: 45000 });
  const tomorrow = addDays(istDate(clock.now()), 1);
  const check = checkSlot(tomorrow, 'evening', clock.now());
  const date = check.ok ? tomorrow : check.suggest;
  const newAwb = async () => (await tms.createNdr({ reason_code: 'CUSTOMER_NOT_REACHABLE', language: 'en', customer_name: 'Lab Customer' })).awb;
  const result = async (awb, scope) => ({ awb, attempts: scope.log, bookings: bookings(await tms.shipment(awb)) });

  // What went wrong last quarter: the same request is sent again, with nothing to say it is the same one.
  const naive = async () => {
    const awb = await newAwb();
    const scope = { lose: 0, log: [] };
    for (let i = 0; i < 2; i++) {
      await tms.unsafeWrite(awb, 'reattempt', { date, slot: 'evening', note: 'Lab: retry without a key' });
      scope.log.push({ key: null, status: 200, lost: scenario === 'lost_response' && i === 0 });
    }
    return result(awb, scope);
  };
  const ours = async () => {
    const awb = await newAwb();
    const { conversation } = await startByAwb(tenant, awb, 'simulated');
    await customerMessage(conversation.id, `${Number(date.slice(8))}/${Number(date.slice(5, 7))} evening`);
    const scope = { lose: scenario === 'lost_response' ? 2 : 0, log: [] };
    const yes = () => customerMessage(conversation.id, 'yes');
    const replies = await lab.run(scope, () => (scenario === 'double_yes' ? Promise.all([yes(), yes(), yes()]) : yes()));
    return { ...(await result(awb, scope)), id: conversation.id, reply: replies.flat()[0] };
  };
  const [without, agent] = await Promise.all([naive(), ours()]);
  return { scenario, date, without, agent };
}
