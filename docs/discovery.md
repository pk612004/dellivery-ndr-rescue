# Discovery note: NDR rescue pilot

## Users
| User | Need |
|---|---|
| End customer (COD buyer) | Fix the delivery in one short chat, in their own language, without repeated calls |
| NDR desk (Fatima, 40 people) | See every chat, spend time only on the ones that need a person, take over in one click |
| Head of Last-Mile (Ritu) | Lower RTO, a rescue count she can trust, cost per rescue under ₹10 |
| TMS team (Karan) | No double bookings, no overload |
| Courier | One correct instruction per shipment on the next run |

## Today's process
Failed attempt → NDR in the TMS → an agent calls from a spreadsheet → about 35% are reached, usually after the shipment is already marked for return → each RTO costs the brand ₹150 to ₹200.
The core problem is **time to contact**, not persuasion: in the 2,000-event sample, 38% are "not reachable", 23% address problems, 14% "come later" and 12% cash not ready. Only 13% are refusals.

## Success metrics
| Metric | Baseline | 4-week target | Source |
|---|---|---|---|
| RTO rate, pilot brands | 31% | below 24% | TMS final status, against a hold-out group |
| Re-attempt success | not known, measure in week 1 | above 70% | TMS delivered ÷ agent-booked re-attempts |
| Median time to resolve | not known | under 2 h | Console |
| Contacted within 30 min of the failed attempt | not known | above 95% | first message − `attempted_at` |
| Double-booked re-attempts | happened last quarter | 0 | TMS timeline |
| Cost per rescued shipment | not known | under ₹10 | Console |

"Rescued" in the console means *a fix was confirmed and written to the TMS*. It is a leading indicator. The number to trust is *delivered*, which only the TMS knows later.

## In scope
Five NDR reasons; English, Hinglish, Hindi, Tamil; new slot, address with pincode check, prepaid switch, return; one reminder then the desk; STOP; ops console with takeover; per-brand settings.

## Out of scope, and why
- **Real WhatsApp Business number:** needs Meta approval and templates, which takes longer than 5 days. The web chat uses the same message flow.
- **Changing a re-attempt after it is booked:** the documented API has no cancel, so a second write risks double booking. It goes to a person.
- **Phone-network calls:** need a telephony vendor and consent rules. The pilot shows the call flow in the browser chat.
- **Courier app changes, refunds:** separate owners.

## What the call left unclear, and what we assumed
| Question | Assumption |
|---|---|
| "One reminder", but when? | After 45 min; to the desk 45 min later, which stays inside the 2 h target |
| "They insist" on not ordered | One explicit confirmation, then RTO |
| Does STOP cover one parcel or the person? | The person: every shipment to that phone |
| Is an unanswered "address updated" enough? | Yes, it is written; a preferred slot is asked for but optional |
| Existing backlog of older NDRs | Not messaged automatically. The desk starts it in batches |

## Risks
| Risk | Mitigation |
|---|---|
| TMS loses a response, vendor retries, courier gets it twice | Stable idempotency key, outbox, unique index on re-attempts |
| Agent promises money | Fixed reply templates; no model-written text reaches a customer |
| Personal data in AI logs (Legal) | Addresses parsed locally; prompts and logs masked |
| Misread message books the wrong day | Nothing is written before the customer confirms the exact day and slot |
| Webhook drops events | Polling is the source of truth; the webhook only speeds it up |
| "Rescued" overstates impact | Hold-out group of 10% per brand, report on *delivered* |

## Week 1 of a real rollout
Two brands, 10% hold-out. Watch daily: contact within 30 min, reply rate by language, confirmed-but-not-delivered (wrong reschedules), handover reasons, opt-out rate, and 50 hand-read chats per language.
