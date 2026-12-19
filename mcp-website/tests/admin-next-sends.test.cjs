const test = require("node:test")
const assert = require("node:assert/strict")
const load = require("./load-module.cjs")

const failure = (status) => ({ error: "boom", status })

test("single send: what each answer means", async () => {
  const { classifySend } = await load("lib/admin-next/send-state.js")
  const of = (res, row = null, kind = "ticket", wasSent = false) => classifySend({ kind, res, row, wasSent }).phase
  assert.equal(of({ message: "ok" }), "sent")
  assert.equal(of(failure(409)), "busy")
  assert.equal(of(failure(400)), "failed")
  assert.equal(of(failure(0)), "uncertain")
  assert.equal(of(failure(502), { ticket_delivery_status: "uncertain" }), "uncertain")
  assert.equal(of(failure(502), { ticket_delivery_status: "failed" }), "failed")
  assert.equal(of(failure(502)), "uncertain")
  // A network failure never trusts an old "failed" on the row.
  assert.equal(of(failure(0), { ticket_delivery_status: "failed" }), "uncertain")
  assert.equal(of(failure(500), { ticket_sent: true }), "sent")
  // A resend of someone already sent cannot be confirmed by the old flag.
  assert.equal(of(failure(500), { ticket_sent: true }, "ticket", true), "uncertain")
  assert.equal(of({ sent: 1 }, null, "omaggio"), "sent")
  assert.equal(of({ sent: 0, skipped: 1 }, null, "omaggio"), "skipped")
  assert.equal(of({ sent: 0, failed: 1 }, { omaggio_delivery_status: "uncertain" }, "omaggio"), "uncertain")
  assert.equal(of({ sent: 0, failed: 1 }, null, "omaggio"), "failed")
})

test("single send: one row at a time, no double send, other rows stay free", async () => {
  const { createSendStore, rowSend, sendKey } = await load("lib/admin-next/send-state.js")
  const store = createSendStore()
  let calls = 0
  let answer
  const request = () => { calls += 1; return new Promise((resolve) => { answer = resolve }) }
  const a = sendKey("ticket", "e1", "p1")
  const run = store.send({ key: a, kind: "ticket", wasSent: false, request, reread: async () => ({}) })
  assert.equal(await store.send({ key: a, kind: "ticket", wasSent: false, request, reread: async () => ({}) }), null)
  await new Promise(setImmediate) // the row is read before the request
  assert.equal(calls, 1)
  assert.equal(rowSend("ticket", {}, store.get(a)).phase, "sending")
  assert.equal(rowSend("ticket", {}, store.get(sendKey("ticket", "e1", "p2"))), null)
  answer({ message: "ok" })
  await run
  assert.equal(store.get(a).phase, "sent")
})

test("single send: the server status shows on the row without a local send", async () => {
  const { rowSend } = await load("lib/admin-next/send-state.js")
  assert.equal(rowSend("ticket", { ticket_delivery_status: "uncertain" }).phase, "uncertain")
  assert.equal(rowSend("ticket", { ticket_delivery_status: "sending" }, { phase: "failed" }).phase, "sending")
  assert.equal(rowSend("omaggio", { omaggio_delivery_status: "sent" }), null)
  assert.equal(rowSend("ticket", { ticket_delivery_status: "uncertain" }, { phase: "sent" }).phase, "uncertain")
})

test("job view: running, interrupted after 2 minutes without updates, completed with its lists", async () => {
  const { jobView, latestJob } = await load("lib/admin-next/email-job.js")
  const now = Date.parse("2026-12-19T12:00:00Z")
  const at = (secondsAgo) => ({ toMillis: () => now - secondsAgo * 1000 })
  const view = (job) => jobView({ id: "j", created_at: at(600), ...job }, now)
  assert.equal(jobView(null).state, "idle")
  assert.equal(view({ status: "queued", updated_at: at(10) }).state, "running")
  assert.equal(view({ status: "running", updated_at: at(119) }).state, "running")
  assert.equal(view({ status: "running", updated_at: at(121) }).state, "interrupted")
  assert.equal(view({ status: "queued", updated_at: at(121) }).state, "interrupted")
  assert.equal(view({ status: "failed", updated_at: at(1) }).state, "interrupted")
  const done = view({ status: "completed", updated_at: at(500), total: 3, sent: 1, failed: 1, uncertain: 1, failed_ids: ["a"], uncertain_ids: ["b"] })
  assert.deepEqual([done.state, done.sent, done.total, done.failedIds, done.uncertainIds, done.old], ["completed", 1, 3, ["a"], ["b"], false])
  assert.equal(view({ status: "completed", updated_at: at(90000) }).old, true)
  const jobs = [{ id: "old", type: "send_ticket", created_at: at(100) }, { id: "new", type: "send_ticket", created_at: at(5) }, { id: "loc", type: "send_location", created_at: at(1) }]
  assert.equal(latestJob(jobs, "send_ticket").id, "new")
})

test("bulk tickets: only pending ones; uncertain or running are never sent in bulk", async () => {
  const { ticketRecipients, namesFor, startedJobId } = await load("lib/admin-next/email-job.js")
  const list = [
    { id: "a", email: "a@x.it" },
    { id: "b", email: "b@x.it", ticket_sent: true },
    { id: "c", email: "c@x.it", ticket_delivery_status: "uncertain" },
    { id: "d", email: "d@x.it", ticket_delivery_status: "sending" },
    { id: "e", email: "e@x.it", payment_method: "omaggio" },
    { id: "f", email: "f@x.it", send_ticket_on_create: false },
    { id: "g", email: "" },
    { id: "h", email: "h@x.it", ticket_delivery_status: "failed" },
  ]
  assert.deepEqual(ticketRecipients(list), { ids: ["a", "g", "h"], uncertain: 2, noEmail: 1 })
  assert.deepEqual(namesFor(["a", "zz"], [{ id: "a", name: "Ada", surname: "Rossi" }]), ["Ada Rossi", "persona non più in elenco"])
  assert.equal(startedJobId({ jobId: "j1" }), "j1")
  assert.throws(() => startedJobId({ error: "x", status: 0 }), /potrebbe essere partito/)
  assert.throws(() => startedJobId({ error: "Un altro invio è in corso", status: 409 }), /Un altro invio/)
  assert.throws(() => startedJobId({ message: "ok", sent: 3 }), /non ha avviato/)
})

test("filter: tickets still to send, omaggi and 'senza invio' out", async () => {
  const { filterParticipants, PARTICIPANT_FILTER_DEFAULTS, attention } = await load("lib/admin-next/participants.js")
  const list = [
    { id: "a" }, { id: "b", ticket_sent: true }, { id: "c", payment_method: "omaggio" }, { id: "d", send_ticket_on_create: false },
  ]
  const ids = filterParticipants(list, { ...PARTICIPANT_FILTER_DEFAULTS, ticket: "pending" }).map((p) => p.id)
  assert.deepEqual(ids, ["a"])
  assert.equal(ids.length, attention(list).ticketsUnsent)
  assert.equal(filterParticipants(list, PARTICIPANT_FILTER_DEFAULTS).length, 3)
})

test("person search: by name, email or phone; merged only with the same name", async () => {
  const { searchPeople, recentEvents } = await load("lib/admin-next/people.js")
  const lists = {
    tickets: [{ eventId: "e1", rows: [
      { id: "p1", name: "Ada", surname: "Rossi", email: "ada@x.it", phone: "+39 333 1234567" },
      { id: "p2", name: "Bea", surname: "Verdi", email: "ada@x.it" },
    ] }],
    cards: [{ id: "m1", name: "Rossi", surname: "Ada", email: "ADA@x.it" }],
    purchases: [{ id: "o1", payer_name: "Ada", payer_surname: "Rossi", payer_email: "ada@x.it" }],
  }
  const byName = searchPeople("rossi ada", lists)
  assert.equal(byName.total, 1)
  assert.deepEqual([byName.people[0].tickets.length, byName.people[0].cards.length, byName.people[0].purchases.length], [1, 1, 1])
  assert.equal(searchPeople("3331234567", lists).people[0].name, "Ada Rossi")
  assert.equal(searchPeople("ada@x.it", lists).total, 2) // a shared address is two people
  assert.equal(searchPeople("a", lists).total, 0)
  const events = [{ id: "up", date: "30-12-2026" }, ...[1, 2, 3, 4].map((n) => ({ id: `d${n}`, date: `0${n}-12-2026` }))]
  assert.deepEqual(recentEvents(events, new Date(2026, 11, 19)).map((e) => e.id), ["up", "d4", "d3", "d2"])
})

test("job followed on screen: nothing started and events not loaded yet does not crash", async () => {
  const { currentJob, jobEnded } = await load("lib/admin-next/email-job.js")
  // First render: there is no earlier state, and neither an event nor a job id.
  assert.equal(jobEnded(null, { state: "idle" }, undefined), false)
  assert.equal(jobEnded({ id: "j", state: "running", eventId: "e" }, { id: "j", state: "completed" }, "e"), true)
  assert.equal(currentJob({ jobs: [], type: "send_ticket", eventId: undefined, started: null }).state, "idle")
})

test("job followed on screen: a job never seen, or a wrong browser clock, still becomes interrupted", async () => {
  const { currentJob } = await load("lib/admin-next/email-job.js")
  const now = Date.parse("2026-12-19T12:00:00Z")
  const min = 60000
  const base = { type: "send_ticket", eventId: "e" }
  const started = { eventId: "e", id: "j", total: 4, at: now }
  assert.deepEqual([currentJob({ ...base, jobs: [], started, now }).state, currentJob({ ...base, jobs: [], started, now }).total], ["running", 4])
  assert.equal(currentJob({ ...base, jobs: [], started, now: now + 3 * min }).state, "interrupted")
  const job = (updated) => ({ id: "j", type: "send_ticket", status: "running", updated_at: new Date(updated).toISOString() })
  // Browser 5 minutes behind the server: the silence is measured by watching.
  const behind = new Map()
  const at = (t, updated, observations) => currentJob({ ...base, jobs: [job(updated)], observations, now: t }).state
  assert.equal(at(now, now + 5 * min, behind), "running")
  assert.equal(at(now + 3 * min, now + 5 * min, behind), "interrupted")
  // Browser 5 minutes ahead: a job seen moving is running.
  const ahead = new Map()
  at(now, now - 5 * min, ahead)
  assert.equal(at(now + 10000, now - 5 * min + 10000, ahead), "running")
  assert.equal(at(now + 10000 + 3 * min, now - 5 * min + 10000, ahead), "interrupted")
})

test("job view: people being mailed by another run are reported", async () => {
  const { jobView } = await load("lib/admin-next/email-job.js")
  const view = jobView({ id: "j", status: "completed", in_progress: 1, in_progress_ids: ["c"] })
  assert.deepEqual([view.inProgress, view.inProgressIds], [1, ["c"]])
})

test("omaggio single send: a confirmed uncertain delivery is really resent", async () => {
  const { singleSendSkip } = await load("lib/admin-next/participants.js")
  assert.equal(singleSendSkip(false, false), true)
  assert.equal(singleSendSkip(false, true), false)
  assert.equal(singleSendSkip(true, false), false)
})

test("single send: a skipped omaggio is 'already received' only when the row says so", async () => {
  const { classifySend } = await load("lib/admin-next/send-state.js")
  const of = (row) => classifySend({ kind: "omaggio", res: { sent: 0, skipped: 1 }, row, wasSent: false }).phase
  assert.equal(of({ omaggio_email_sent: true }), "skipped")
  assert.equal(of({ omaggio_delivery_status: "sending" }), "busy")
  assert.equal(of({ omaggio_delivery_status: "uncertain" }), "uncertain")
})

test("single send: busy never hides an uncertain outcome, and old local outcomes clear", async () => {
  const { createSendStore, rowSend, sendKey } = await load("lib/admin-next/send-state.js")
  assert.equal(rowSend("ticket", { ticket_delivery_status: "uncertain" }, { phase: "busy" }).phase, "uncertain")
  assert.equal(rowSend("ticket", { ticket_delivery_status: "failed" }, { phase: "busy" }).phase, "failed")
  const store = createSendStore()
  const key = sendKey("ticket", "e", "p")
  await store.send({ key, kind: "ticket", wasSent: false, request: async () => ({ error: "no", status: 400 }), reread: async () => ({}) })
  assert.equal(rowSend("ticket", {}, store.get(key)).phase, "failed")
  assert.equal(rowSend("ticket", { ticket_sent: true, ticket_delivery_status: "sent" }, store.get(key)), null)
})

test("single send: the row is read before sending, so a status changed elsewhere stops it", async () => {
  const { createSendStore, sendKey } = await load("lib/admin-next/send-state.js")
  let calls = 0
  const run = async (row, extra = {}) => {
    const out = await createSendStore().send({ key: sendKey("ticket", "e", "p"), kind: "ticket", wasSent: false,
      request: async () => { calls += 1; return {} }, reread: async () => row, ...extra })
    return out.phase
  }
  assert.equal(await run({ ticket_delivery_status: "uncertain" }), "uncertain")
  assert.equal(await run({ ticket_delivery_status: "sending" }, { confirmed: true }), "busy")
  assert.equal(await run({ ticket_sent: true }), "skipped")
  assert.equal(await run(null), "failed")
  assert.equal(calls, 0)
  await run({ ticket_delivery_status: "uncertain" }, { confirmed: true })
  await run({ ticket_sent: true }, { wasSent: true })
  assert.equal(calls, 2)
})

test("location message: only a typed text that differs from the saved one is sent", async () => {
  const { locationMessageOverride } = await load("lib/admin-next/entrance.js")
  assert.equal(locationMessageOverride(null, "Saved"), undefined)
  assert.equal(locationMessageOverride(" Saved ", "Saved"), undefined)
  assert.equal(locationMessageOverride("   ", "Saved"), undefined)
  assert.equal(locationMessageOverride(" Porta B ", "Saved"), "Porta B")
  assert.equal(locationMessageOverride("Porta B", ""), "Porta B")
})

test("scan link: only an explicit refusal drops a saved link", async () => {
  const { scanLinkState } = await load("lib/admin-next/entrance.js")
  assert.equal(scanLinkState({ valid: true }), "valid")
  for (const reason of ["inactive", "expired", "not_found"]) assert.equal(scanLinkState({ valid: false, reason, error: "x", status: 401 }), "invalid")
  assert.equal(scanLinkState({ error: "rete", status: 0 }), "unknown")
  assert.equal(scanLinkState({ error: "no", status: 401 }), "unknown")
})

test("door counters come from the funnel, with its anomalies", async () => {
  const { doorCounters } = await load("lib/admin-next/entrance.js")
  assert.deepEqual(doorCounters({ entered: 3, registered: 10 }), { entered: 3, total: 10, missing: 7, warnings: [] })
  assert.equal(doorCounters({ entered: 3, registered: 2, anomalies: { missing_scan: 1, orphan_scan: 2 } }).missing, 0)
  assert.equal(doorCounters({ entered: 3, registered: 2, anomalies: { missing_scan: 1, orphan_scan: 2 } }).warnings.length, 2)
  assert.equal(doorCounters({ error: "x" }), null)
  assert.equal(doorCounters({}), null)
})

test("event statistics: same totals, omaggi, discounts and age buckets as today", async () => {
  const { eventStats, discountSummary } = await load("lib/admin-next/event-stats.js")
  const now = new Date(2026, 11, 19, 12)
  const s = eventStats([
    { price: "20", payment_method: "cash", gender: "male", birthdate: "20-12-2005", createdAt: new Date(2026, 11, 19).toISOString() },
    { price: 15, payment_method: "website", gender: "female", birthdate: "1990-01-01", discountCodeId: "d" },
    { price: 0, payment_method: "omaggio", birthdate: "" },
  ], now)
  assert.deepEqual([s.total, s.last24h, s.collected, s.nonPaypal, s.omaggi, s.discounted, s.discountedAmount], [3, 1, 35, 20, 1, 1, 15])
  assert.deepEqual(s.gender, { male: 1, female: 1, nd: 1 })
  assert.equal(s.aged, 2)
  assert.equal(s.ages[0].male, 1) // still 20 the day before the birthday
  assert.equal(s.ages[3].female, 1)
  assert.deepEqual(
    discountSummary([{ isActive: true, usedCount: 2 }, { is_active: false, used_count: 1 }],
      [{ ref_id: "e", discountCodeId: "d", discountAmount: 5 }, { ref_id: "x", discountCodeId: "d", discountAmount: 9 }, { ref_id: "e", discountAmount: 7 }], "e"),
    { active: 1, used: 3, given: 5 })
})

test("card purchases: filter by type and order by date", async () => {
  const { memberPurchases } = await load("lib/admin-next/memberships.js")
  const list = [{ id: 1, type: "event", timestamp: "2026-01-01" }, { id: 2, type: "membership", timestamp: "2026-03-01" }, { id: 3, type: "event", timestamp: "2026-02-01" }]
  assert.deepEqual(memberPurchases(list).map((p) => p.id), [2, 3, 1])
  assert.deepEqual(memberPurchases(list, { type: "event", newestFirst: false }).map((p) => p.id), [1, 3])
})

test("wallet model warning: missing id or missing setting, not any failure", async () => {
  const { walletModelMissing } = await load("lib/admin-next/memberships.js")
  assert.equal(walletModelMissing({ model_id: "123" }), false)
  assert.equal(walletModelMissing({ model_id: "  " }), true)
  assert.equal(walletModelMissing({}), true)
  assert.equal(walletModelMissing({ error: "Internal server error", status: 500 }), true)
  assert.equal(walletModelMissing({ error: "Errore di rete o del server.", status: 0 }), false)
})
