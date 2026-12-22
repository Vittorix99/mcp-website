const test = require("node:test")
const assert = require("node:assert/strict")
const { defaultMergeChoices, mergeChoicesPayload, mergeWalletNotice } = require("../lib/membership-merge.cjs")

const preview = {
  source: { name: "Ada", surname: "Rossi", email: "b@x.it", phone: "111", birthdate: "01-01-1990" },
  target: { name: "Ada", surname: "Rossi", email: "a@x.it", phone: "222", birthdate: "01-01-1990" },
  email_locked: null,
  blocked: false,
}

test("default choices keep the target but take the email just typed (source)", () => {
  assert.deepEqual(defaultMergeChoices(preview), { name: "target", surname: "target", email: "source", phone: "target", birthdate: "target" })
})

test("a locked email defaults to the locked side", () => {
  assert.equal(defaultMergeChoices({ ...preview, email_locked: "target" }).email, "target")
})

test("payload keeps only fields that differ and are choosable", () => {
  const selected = { ...defaultMergeChoices(preview), phone: "source" }
  assert.deepEqual(mergeChoicesPayload(preview, selected), { email: "source", phone: "source" })
})

test("payload never sends a locked email and ignores unknown sides", () => {
  const locked = { ...preview, email_locked: "source" }
  assert.deepEqual(mergeChoicesPayload(locked, { email: "target", phone: "both" }), {})
})

test("wallet notice appears only when the wallet failed", () => {
  assert.equal(mergeWalletNotice({ wallet_status: "ok" }), null)
  assert.equal(mergeWalletNotice({}), null)
  assert.match(mergeWalletNotice({ wallet_status: "failed", wallet_error: "Pass2U ha risposto 500" }), /Pass2U ha risposto 500/)
})

test("wallet notice also reports a source pass that was not voided", () => {
  assert.match(mergeWalletNotice({ wallet_status: "ok", source_wallet_voided: false }), /vecchio wallet non è stato annullato/)
  assert.equal(mergeWalletNotice({ wallet_status: "ok", source_wallet_voided: true }), null)
})
