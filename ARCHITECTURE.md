# Architecture

One Node 22 / Express 5 service and one Postgres database. No build step, no queue, no second service. Runs on Vercel (Singapore) with Neon Postgres; locally the same SQL runs on PGlite.

## Diagram
```mermaid
flowchart LR
  TMS[(TMS sandbox)]
  subgraph App[Express app]
    Poll[Feed poller<br/>jobs.js] --> Start[Start conversation<br/>service.js]
    Hook[Webhook<br/>AWB is only a hint] --> Start
    Eval[Eval hooks] --> Start
    Start --> Msg[customerMessage<br/>one lock per chat]
    Msg --> NLU[Rules, 4 languages<br/>nlu.js]
    NLU -. nothing recognised .-> Mask[Mask personal data] -.-> LLM[LLM, optional<br/>classifies only]
    NLU --> SM[State machine<br/>agent.js]
    LLM -.-> SM
    SM --> Tpl[Reply templates]
    SM -- customer said yes --> Out[Write-back outbox]
    Out --> Client[TMS client<br/>limit, retry, backoff]
  end
  TMS -- NDR pages --> Poll
  TMS -- event --> Hook
  Tpl --> Chat[Customer web chat<br/>text or browser voice call]
  Chat --> Msg
  Client -- Idempotency key --> TMS
  App <--> DB[(Postgres)]
  Ops[Ops console<br/>hub, chats, takeover] <--> App
  Cron[Tick every 10 min] --> Poll
  Cron --> Rem[Reminder, handover,<br/>retry pending writes]
```

## One message, step by step
1. `POST /api/chat/:id` saves the message, then takes the chat's lock (a conditional `UPDATE` with an expiry), so two quick "yes" messages cannot act at the same time.
2. `understand()` turns the text into facts: day, slot, address, intent, language. If it recognises nothing and a key is set, masked text goes to the LLM, which may only return a value from a fixed schema.
3. `step(state, facts)` is the state machine. It returns replies and *requested* writes. It performs no writes itself, so it can be tested alone.
4. After a clear yes, `writeBack()` saves an outbox row first and then calls the TMS.
5. The reply depends on what happened: written, still pending ("not confirmed yet"), or refused (to the ops desk).

Chat status: `active → resolved | closed | opted_out`, with side paths `needs_ops → human → active` and `pending_tms → resolved`.

## Data model
| Table | Holds | Key or rule that matters |
|---|---|---|
| `tenants` | One TMS key (encrypted) and its poll cursor | |
| `ndrs` | The NDR as the TMS sent it | primary key `(tenant_id, awb)` |
| `conversations` | Status, language, state (JSON), outcome, timings, lock, cost | unique `(tenant_id, ndr_id)`: an NDR is contacted once |
| `messages` | Every message: customer, agent, ops | |
| `events` | The per-shipment timeline | append only |
| `writebacks` | Outbox: operation, payload, status, attempts, evidence | primary key `idem_key`; unique `(tenant_id, awb)` for live re-attempts |
| `opt_outs` | Hashed phone (or shipment, for sandbox chats) | checked before every send |
| `tms_calls` | Recent TMS calls | shared rate limiter |
| `brands` | Tone, allowed actions, languages, auto contact | |
| `leases` | Which background job is running | one tick at a time |

## How a double reschedule is prevented
The TMS can save a write and lose the response. Then:
- the key is `ndr_id : operation : hash(sorted payload)`, so a retry always carries the **same key**, even after a restart. The payload is sorted because Postgres `jsonb` changes key order, which once produced a different hash;
- the row exists before the call, so a crash leaves something to retry;
- the unique index refuses a second, *different* re-attempt for the shipment;
- the TMS is read first, in case the desk already booked by hand.

"Break the TMS" in the console causes this fault against the real sandbox and counts the bookings.

## Trade-offs
| Choice | Why | What it costs |
|---|---|---|
| Rules first, model only as fallback | Same input gives the same result, almost free, works if the AI provider is down | Unusual phrasing gets a clarifying question, or a person after three misses |
| Fixed reply templates | A refund or discount cannot be promised, even under prompt injection | Replies sound less natural |
| Confirm before every write | A misread costs one message, not a wrong delivery | One extra turn |
| Booked re-attempts are not changed by the agent | The TMS documents no cancel call | More work for the desk |
| Polling is the source of truth, webhook only a hint | Webhooks are unsigned and can be lost | Slower first contact |
| Postgres for lock, limiter and outbox | Serverless instances share no memory; one thing to run | Extra queries per message; a real queue would suit much higher volume |
| Single Postgres schema created at start | Simple for a pilot | Needs proper migrations later |
| Web chat instead of WhatsApp Business | Meta approval does not fit in 5 days | The channel must be swapped before a real pilot |
| 3D hub in the console | Shows at a glance where every parcel is | Extra code; falls back to a plain layout without WebGL |

## Security and privacy
- Names, phones, emails, pincodes and address clauses are masked before a prompt or a log line. Addresses are never sent to the model on purpose; they are parsed locally.
- TMS keys are encrypted at rest. Secrets live only in environment variables.
- The console uses a signed, HttpOnly session cookie. A customer chat is opened by an unguessable id.
- The tick endpoint is public but harmless: a lease limits it and running it twice changes nothing.

## Next
1. A real WhatsApp Business number, with a 10% hold-out group per brand.
2. Compare agent-booked re-attempts with parcels the TMS later marks *delivered*.
3. Measure understanding on real messages from each language, then widen the rules or the model's role.
4. A TMS cancel or change call, so the agent can move a booked slot safely.
