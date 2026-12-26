# Dellivery NDR Rescue

An agent that contacts customers after a failed delivery on a WhatsApp-style chat, fixes the problem in English, Hinglish, Hindi or Tamil, and writes the confirmed result back to the TMS. Ops can watch and take over any chat.

- **Live:** https://dellivery-ndr-rescue-ecru-nine.vercel.app
- **Discovery note:** [docs/discovery.md](docs/discovery.md) · **Architecture:** [ARCHITECTURE.md](ARCHITECTURE.md)
- **Ops console:** `/` · **Customer chat:** `/chat?id=<conversation id>`

## Test login
Open the live link. There is one ops login and **its password is shown on the login page** (synthetic sandbox data only). Customers have no login: open a chat in the console and press "Customer view". Locally, `npm run demo` prints its address and also shows the password on the login page.

## Feature status
| | Requirement | Status |
|---|---|---|
| M1 | Discovery note | Done |
| M2 | TMS client: retries, backoff, rate limit, pagination, idempotent writes | Done, tested with lost responses |
| M3 | Conversation agent, 5 failure reasons, 4 languages, one reminder | Done |
| M4 | Write-back and per-shipment timeline | Done |
| M5 | Ops console: filters, chat view, takeover, metrics | Done |
| M6 | Masking, no money promises, STOP | Done |
| G1 | Eval on the 300 conversations, cost per rescue | Done |
| G2 | Settings per brand | Done |
| Bonus | Pincode serviceability check; Hindi and Tamil script | Done |
| Bonus | Outbound voice call | Works in the browser chat, not on the phone network. Tested with simulated speech input |
| | LLM fallback for unusual messages | Built, but off on the live link: no API key is set there |
| | Real WhatsApp number | Not built (see the discovery note) |

## How it works
```
TMS feed (poll) ─┐                         ┌─ rules (4 languages) ─┐
TMS webhook ─────┴→ ndrs → conversation →  │  state machine        │ → reply templates → chat
                                 ↑         └─ LLM, masked text ────┘
                          ops takeover          │ confirmed by the customer
                                                ↓
                              writebacks (outbox + idempotency key) → TMS
                                                ↓
                                      events (timeline) → ops console
```
| File | Job |
|---|---|
| `src/tms.js` | TMS client: shared 28/min limiter, retries, backoff, `Retry-After`, pagination |
| `src/nlu.js` | Turns a message into facts: day, slot, address, intent, language. No network |
| `src/llm.js` | Optional fallback for messages the rules do not recognise |
| `src/agent.js` | State machine: facts + state → replies and requested writes |
| `src/service.js` | Locking, write-back outbox, timeline, takeover |
| `src/jobs.js` | One tick: poll, contact, remind, hand over, retry writes |
| `src/lab.js` | Failure lab: injects lost responses against the sandbox |
| `src/app.js` | HTTP: eval hooks, chat, console API |

## Design decisions
1. **No model-written text reaches a customer.** Replies are templates, so a refund or discount cannot be promised, even under prompt injection.
2. **Nothing is written before a clear yes**, except STOP.
3. **Writes are idempotent at three levels:** a key derived from NDR + action + sorted payload; an outbox row saved before sending; a unique index allowing one re-attempt per shipment. It also checks the TMS for a re-attempt the desk booked by hand. If the TMS applies a write and loses the response, the retry sends the same key.
4. **The rate limiter lives in Postgres**, because serverless instances share no memory. Polling may use at most 14 of the 28 calls per minute, so it cannot starve live chats.
5. **If the TMS is down, the customer is told the change is *not confirmed yet*.** The tick finishes the write and then messages them.
6. **STOP applies to the phone number** (to the shipment for eval and demo chats, because the sandbox reuses one phone for every generated NDR), works during human takeover, and blocks ops messages too.
7. **Personal data:** addresses are parsed locally. Names, phones, emails, pincodes and address clauses are masked before any prompt or log line. TMS keys are encrypted at rest.

## The console
The first screen is a 3D parcel hub (`public/hub.js`, three.js served locally, MIT). **Every box is one real chat.** Chats waiting for a reply ride the belt; when a chat gets an outcome its box flies to Rescued, Ops desk, Going back or Closed. A robot cart carries it there. Click a box to open its chat on the phone beside the hub; in demo mode you can answer as the customer there and watch the parcel move. The van, truck and houses are scenery, not data. Up to 30 boxes are drawn per bay; the counts are exact. It respects reduced-motion settings, and without WebGL the console falls back to the plain layout.

## Three things to try in the console
1. **Break the TMS:** creates two fresh sandbox shipments, throws away the TMS's answers to the write, and counts what the real TMS saved. A plain retry books twice; this agent books once.
2. **Why?** (tab on every chat): the customer's words, what was understood, what was asked back, and the exact write with its key. Made for explaining a disputed reschedule.
3. **Call customer:** rings in the customer's web chat. The agent speaks and listens in English, Hindi or Tamil through the same state machine. It also rings once by itself, 9 am to 9 pm, when a reminder gets no reply.

The call runs in the browser, **not on the phone network**. Speech recognition needs Chrome or Edge and may send audio to the browser vendor, so the call never asks for an address: that is typed. Tamil or Hindi speech needs that voice on the device; the words are always shown too.

## Run it
```
npm install
npm run demo      # offline demo on a mock TMS, no keys needed: http://localhost:3000
npm run check     # all tests and the eval, in parallel
cp .env.example .env && npm start      # against the real sandbox
```
Without `DATABASE_URL` it uses an in-memory Postgres (PGlite). The LLM fallback is optional: set `LLM_API_KEY` and `LLM_MODEL`.

## Deploy (Vercel + Postgres)
Set `DATABASE_URL`, `APP_SECRET`, `TMS_API_KEY`, `OPS_PASSWORD`, `PUBLIC_URL`, `EVAL_HOOKS=1`, and `SHOW_DEMO_LOGIN=1` for the public demo, then `vercel deploy --prod`. Set the GitHub repository variable `APP_URL` so `.github/workflows/tick.yml` runs the background job every 10 minutes. After that: `APP_URL=https://... npm run verify:live`.

## Test hooks (`EVAL_HOOKS=1`)
```
POST /api/eval/conversations                 {"awb","tms_api_key"} → {"conversation_id","messages":[{"text"}]}
POST /api/eval/conversations/{id}/messages   {"text"}              → {"messages":[{"text"}]}
```

## Evaluation
`npm run eval` plays the 300 sample conversations through the real agent with 5% HTTP 500s and 10% lost write responses, then grades **what the TMS holds**, not what the agent said.

Rules only: 300/300 outcomes, 279/279 reply languages, 0 double re-attempts. **Read this with care:** the rules were developed against this set and its phrasing is templated, so it is a regression check, not an estimate of real accuracy. `test/conversations.test.js` holds harder phrasings written separately; several failed on first run and led to fixes.

Cost per rescue is about ₹0.3 with rules only. It assumes ₹0.15 per WhatsApp template message (an assumption, set `WA_TEMPLATE_INR`). LLM cost is computed from real token usage.

## Known limits
- The desk's 30-minute contact target depends on GitHub's scheduler, which can run late. In production use a real cron or the webhook.
- A customer who wants to change a booked re-attempt is handed to a person, because the TMS documents no cancel call.
- Rules miss unusual phrasing. Without an API key those messages get a clarifying question, then a person after three misses.
- The eval hooks accept any sandbox key. Keep them off outside the evaluation.

## AI usage log
The brief allows any AI tool. This project was built with an **AI coding assistant**.

| Area | What the AI did | What I did |
|---|---|---|
| Code, tests and documents | Wrote them, including this file | Set the goal, gave the brief, TMS docs and dataset |
| Scope | Suggested ideas to stand out | Chose to build "Break the TMS", "Why?" and the voice call |
| Console design | Built several versions | Tried each one, rejected those that were generic or unclear, chose the 3D hub and its text and shape style |
| Checking | Ran the tests, the 300-conversation eval and browser checks on the live link | Used the console on localhost |

In the running product, AI is optional: rules decide every action, and the LLM may only classify masked text that the rules did not recognise.
