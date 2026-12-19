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
})
