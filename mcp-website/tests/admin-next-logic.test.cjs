const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const Module = require("node:module")
const swc = require("next/dist/build/swc")

const root = path.resolve(__dirname, "..")

async function load(relativePath) {
  await swc.loadBindings()
  const filename = path.join(root, relativePath)
  const compiled = swc.transformSync(fs.readFileSync(filename, "utf8"), {
    filename,
    jsc: { parser: { syntax: "ecmascript" }, target: "es2022" },
    module: { type: "commonjs" },
  }).code
  const mod = new Module(filename, module)
  mod.filename = filename
  mod.paths = Module._nodeModulePaths(path.dirname(filename))
  mod._compile(compiled, filename)
  return mod.exports
}

test("navigation: desktop shows 9 entries, phone shows 5 with Persone", async () => {
  const { visibleItems } = await load("lib/admin-next/nav.js")
  assert.deepEqual(visibleItems("desktop").map((i) => i.key),
    ["serata", "eventi", "partecipanti", "cerca", "acquisti", "tessere", "messaggi", "analytics", "altro"])
  assert.deepEqual(visibleItems("mobile").map((i) => i.key),
    ["serata", "partecipanti", "cerca", "acquisti", "altro"])
  assert.equal(visibleItems("mobile")[1].mobileLabel, "Persone")
})

test("navigation: Serata is exact, others match nested routes, no prefix bleed", async () => {
  const { navItems, isActive } = await load("lib/admin-next/nav.js")
  const by = Object.fromEntries(navItems.map((i) => [i.key, i]))
  assert.equal(isActive(by.serata, "/admin-next"), true)
  assert.equal(isActive(by.serata, "/admin-next/events"), false)
  assert.equal(isActive(by.eventi, "/admin-next/events/abc"), true)
  assert.equal(isActive(by.eventi, "/admin-next/events-old"), false)
  assert.equal(isActive(by.acquisti, undefined), false)
})

test("navigation: on a phone Eventi, Tessere and Messaggi highlight Altro", async () => {
  const { navItems, isActive } = await load("lib/admin-next/nav.js")
  const by = Object.fromEntries(navItems.map((i) => [i.key, i]))
  assert.equal(isActive(by.altro, "/admin-next/memberships/9", "mobile"), true)
  assert.equal(isActive(by.altro, "/admin-next/events", "mobile"), true)
  assert.equal(isActive(by.altro, "/admin-next/events", "desktop"), false)
  assert.equal(isActive(by.eventi, "/admin-next/events", "mobile"), false)
  assert.equal(isActive(by.altro, "/admin-next/purchases", "mobile"), false)
  assert.equal(isActive(by.altro, "/admin-next/more/analytics", "desktop"), false)
  assert.equal(isActive(by.altro, "/admin-next/more/analytics", "mobile"), true)
})

test("formatEuro: whole amounts without cents, non-numbers as a dash", async () => {
  const { formatEuro } = await load("lib/admin-next/format.js")
  assert.equal(formatEuro(1488), "1.488 €")
  assert.equal(formatEuro(12.5), "12,50 €")
  assert.equal(formatEuro("20"), "20 €")
  assert.equal(formatEuro(0), "0 €")
  for (const bad of [null, undefined, "", "abc", NaN, Infinity]) assert.equal(formatEuro(bad), "—")
})

test("capacityRatio is clamped to 0..1 and safe on bad input", async () => {
  const { capacityRatio } = await load("lib/admin-next/format.js")
  assert.equal(capacityRatio(60, 120), 0.5)
  assert.equal(capacityRatio(150, 120), 1)
  assert.equal(capacityRatio(5, 0), 0)
  assert.equal(capacityRatio(-1, 10), 0)
  assert.equal(capacityRatio("x", 10), 0)
})

test("purchaseStatus maps the seven real states and never invents one", async () => {
  const { purchaseStatus, PURCHASE_STATUSES } = await load("lib/admin-next/purchase-status.js")
  assert.deepEqual(PURCHASE_STATUSES,
    ["COMPLETED", "REFUNDED", "CANCELLED", "VOIDED", "FAILED", "DECLINED", "ERROR"])
  assert.deepEqual(purchaseStatus("completed"), { key: "COMPLETED", label: "Completato", tone: "ok" })
  assert.equal(purchaseStatus("REFUNDED").tone, "info")
  assert.equal(purchaseStatus("FAILED").tone, "bad")
  assert.equal(purchaseStatus("PENDING").label, "PENDING")
  assert.equal(purchaseStatus("PENDING").tone, "off")
  assert.equal(purchaseStatus(undefined).label, "Sconosciuto")
})

test("matchesQuery: accent-insensitive, every word must match some field", async () => {
  const { matchesQuery } = await load("lib/admin-next/list.js")
  const row = { name: "Giulia Rossi", email: "giulia@example.test", city: "Perugia" }
  const fields = ["name", "email", "city"]
  assert.equal(matchesQuery(row, "", fields), true)
  assert.equal(matchesQuery(row, "giulia perugia", fields), true)
  assert.equal(matchesQuery(row, "GIULIA   rossi", fields), true)
  assert.equal(matchesQuery(row, "giulia roma", fields), false)
  assert.equal(matchesQuery({ name: "José" }, "jose", ["name"]), true)
  assert.equal(matchesQuery({}, "x", ["name"]), false)
})

test("paginate: clamps page, rejects unknown sizes, reports from/to", async () => {
  const { paginate } = await load("lib/admin-next/list.js")
  const items = Array.from({ length: 60 }, (_, i) => i)
  const p1 = paginate(items, 1, 25)
  assert.deepEqual([p1.from, p1.to, p1.pageCount, p1.total], [1, 25, 3, 60])
  const p3 = paginate(items, 99, 25)
  assert.deepEqual([p3.page, p3.from, p3.to, p3.rows.length], [3, 51, 60, 10])
  assert.equal(paginate(items, 1, 7).pageSize, 25)
  assert.equal(paginate(items, "x", 10).page, 1)
  const none = paginate([], 1, 10)
  assert.deepEqual([none.from, none.to, none.pageCount, none.rows.length], [0, 0, 1, 0])
})

test("filters: restore only known keys of the same type, survive broken storage", async () => {
  const { loadFilters, saveFilters } = await load("lib/admin-next/list.js")
  const mem = new Map()
  const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v) }
  const defaults = { query: "", pageSize: 25, onlyMembers: false }

  assert.deepEqual(loadFilters(storage, "participants", defaults), defaults)
  assert.equal(saveFilters(storage, "participants", { query: "gi", pageSize: 50, onlyMembers: true }), true)
  assert.deepEqual(loadFilters(storage, "participants", defaults), { query: "gi", pageSize: 50, onlyMembers: true })
  assert.deepEqual(loadFilters(storage, "purchases", defaults), defaults)

  mem.set("admin-next:filters:x", JSON.stringify({ query: 5, pageSize: "50", evil: true }))
  assert.deepEqual(loadFilters(storage, "x", defaults), defaults)
  mem.set("admin-next:filters:y", "{not json")
  assert.deepEqual(loadFilters(storage, "y", defaults), defaults)
  mem.set("admin-next:filters:z", "[1,2]")
  assert.deepEqual(loadFilters(storage, "z", defaults), defaults)

  const broken = { getItem() { throw new Error("denied") }, setItem() { throw new Error("quota") } }
  assert.deepEqual(loadFilters(broken, "p", defaults), defaults)
  assert.equal(saveFilters(broken, "p", defaults), false)
  assert.deepEqual(loadFilters(undefined, "p", defaults), defaults)
})

test("confirmationMatches: exact after trim, empty expected never confirms", async () => {
  const { confirmationMatches } = await load("lib/admin-next/confirm.js")
  assert.equal(confirmationMatches("PUR-123", " PUR-123 "), true)
  assert.equal(confirmationMatches("PUR-123", "pur-123"), false)
  assert.equal(confirmationMatches("PUR-123", ""), false)
  assert.equal(confirmationMatches("", ""), false)
  assert.equal(confirmationMatches(undefined, undefined), false)
})

test("events: DD-MM-YYYY parsing is strict", async () => {
  const { parseEventDate } = await load("lib/admin-next/events.js")
  assert.equal(parseEventDate("12-12-2026").getMonth(), 11)
  for (const bad of ["31-02-2026", "2026-12-12", "12/12/2026", "", null, 5]) assert.equal(parseEventDate(bad), null)
})

test("events: opens on the nearest upcoming event, else the latest past, else nothing", async () => {
  const { pickCurrentEvent } = await load("lib/admin-next/events.js")
  const now = new Date(2026, 11, 9, 15, 0)
  const ev = (id, date) => ({ id, date })
  const mix = [ev("old", "01-11-2026"), ev("far", "31-12-2026"), ev("today", "09-12-2026"), ev("soon", "15-12-2026"), ev("bad", "x")]
  assert.deepEqual(pickCurrentEvent(mix, now), { event: ev("today", "09-12-2026"), kind: "next" })
  assert.equal(pickCurrentEvent([ev("a", "01-01-2026"), ev("b", "01-03-2026")], now).event.id, "b")
  assert.equal(pickCurrentEvent([ev("a", "01-01-2026")], now).kind, "last")
  assert.deepEqual(pickCurrentEvent([], now), { event: null, kind: null })
  assert.deepEqual(pickCurrentEvent(undefined, now), { event: null, kind: null })
})

test("participants: filters keep today's behaviour and put gift tickets behind a toggle", async () => {
  const { filterParticipants, PARTICIPANT_FILTER_DEFAULTS: D } = await load("lib/admin-next/participants.js")
  const list = [
    { id: 1, name: "Giulia", surname: "Rossi", email: "g@x.test", gender: "female", payment_method: "website", membershipId: "m1", location_sent: true },
    { id: 2, name: "Marco", surname: "Bianchi", email: "m@x.test", gender: "maschio", payment_method: "cash", riduzione: true },
    { id: 3, name: "Sara", surname: "Conti", email: "s@x.test", payment_method: "omaggio" },
  ]
  const ids = (f) => filterParticipants(list, { ...D, ...f }).map((p) => p.id)
  assert.deepEqual(ids({}), [1, 2])
  assert.deepEqual(ids({ omaggi: true }), [3])
  assert.deepEqual(ids({ query: "bianchi" }), [2])
  assert.deepEqual(ids({ query: "g@x" }), [1])
  assert.deepEqual(ids({ gender: "male" }), [2])
  assert.deepEqual(ids({ member: "yes" }), [1])
  assert.deepEqual(ids({ location: "no" }), [2])
  assert.deepEqual(ids({ payment: "cash" }), [2])
  assert.deepEqual(ids({ riduzione: "yes" }), [2])
})

test("manualReceived mirrors the backend rule", async () => {
  const { manualReceived } = await load("lib/admin-next/participants.js")
  assert.equal(manualReceived([
    { payment_method: "cash", price: 10 },
    { payment_method: "iban", price: 12.5 },
    { payment_method: "private_paypal", price: 5 },
    { payment_method: "cash", price: 10, purchase_id: "p1" },
    { payment_method: "website", price: 10 },
    { payment_method: "cash", price: 0 },
    { payment_method: "cash", price: 1.005 },
    { payment_method: "cash", price: "x" },
    { payment_method: "omaggio", price: 10 },
  ]), 27.5)
  assert.equal(manualReceived(undefined), 0)
})

test("attention: unsent tickets always, unsent locations only after the first send", async () => {
  const { attention } = await load("lib/admin-next/participants.js")
  const base = [
    { ticket_sent: true, location_sent: false },
    { ticket_sent: false, location_sent: false },
    { ticket_sent: false, send_ticket_on_create: false },
    { payment_method: "omaggio", ticket_sent: false },
  ]
  assert.deepEqual(attention(base), { ticketsUnsent: 1, locationUnsent: 0, total: 1 })
  const started = [...base, { ticket_sent: true, location_sent: true }]
  assert.deepEqual(attention(started), { ticketsUnsent: 1, locationUnsent: 3, total: 4 })
})

test("sorting and TXT export", async () => {
  const { sortNewestFirst, createdMillis, txtNames } = await load("lib/admin-next/participants.js")
  const list = [{ id: "a", createdAt: { seconds: 100 } }, { id: "b", createdAt: "2026-12-01T10:00:00Z" }, { id: "c" }]
  assert.deepEqual(sortNewestFirst(list).map((p) => p.id), ["b", "a", "c"])
  assert.equal(createdMillis({ createdAt: { seconds: 2 } }), 2000)
  assert.equal(txtNames([{ name: "Zoe", surname: "Alfa" }, { name: "Ann", surname: "Zeta" }, {}]), "Partecipante\nZoe Alfa\nAnn Zeta")
})

test("participant form helpers: mask, diff with locked fields, validation", async () => {
  const m = await load("lib/admin-next/participants.js")
  assert.equal(m.maskBirthdate("12121990"), "12-12-1990")
  assert.equal(m.maskBirthdate("1212"), "12-12")
  assert.equal(m.maskBirthdate("1"), "1")
  assert.equal(m.maskBirthdate("12-12-1990999"), "12-12-1990")

  const plain = { name: "A", price: 10, riduzione: false }
  assert.deepEqual(m.participantDiff(plain, { name: "B", price: 10, riduzione: true }), { name: "B", riduzione: true })
  const linked = { name: "A", email: "a@x.test", membershipId: "m1", price: 10 }
  assert.deepEqual(m.participantDiff(linked, { name: "Z", email: "z@x.test", price: 12 }), { price: 12 })

  // Editing seeds send_ticket_on_create: false in the form regardless of the real value;
  // that must never appear in the diff, or it silently flips an unsent ticket to "skipped".
  const sentTicketOriginal = { name: "A", price: 10, send_ticket_on_create: true }
  assert.deepEqual(
    m.participantDiff(sentTicketOriginal, { name: "A", price: 10, send_ticket_on_create: false }),
    {},
  )
  assert.deepEqual(
    m.participantDiff(sentTicketOriginal, { name: "B", price: 10, send_ticket_on_create: false }),
    { name: "B" },
  )

  assert.deepEqual(m.validateParticipant({ name: "A", surname: "B", email: "a@b.it", birthdate: "01-01-1990", payment_method: "cash" }, { creating: true }), {})
  const errs = m.validateParticipant({ name: " ", email: "x", birthdate: "1990", price: -1 }, { creating: true })
  assert.deepEqual(Object.keys(errs).sort(), ["birthdate", "email", "name", "payment_method", "price", "surname"])
  assert.equal(m.validateParticipant({ name: "A", surname: "B", email: "a@b.it" }, { creating: false }).payment_method, undefined)
  assert.match(m.validateParticipant({ name: "A", surname: "B", email: "a@b.it", payment_method: "cash" }, { creating: true }).birthdate, /minorenne/)
  assert.equal(m.validateParticipant({ name: "A", surname: "B", email: "a@b.it" }, { creating: false }).birthdate, undefined)
})

test("ticketState: sent, pending, or skipped (gift or added without sending)", async () => {
  const { ticketState } = await load("lib/admin-next/participants.js")
  assert.equal(ticketState({ ticket_sent: true }), "sent")
  assert.equal(ticketState({ ticket_sent: false }), "pending")
  assert.equal(ticketState({}), "pending")
  assert.equal(ticketState({ send_ticket_on_create: false }), "skipped")
  assert.equal(ticketState({ payment_method: "omaggio" }), "skipped")
  assert.equal(ticketState({ payment_method: "omaggio", ticket_sent: true }), "sent")
})

test("scan link: stored for 12 hours, expired or broken values are ignored", async () => {
  const m = await load("lib/admin-next/entrance.js")
  const now = Date.UTC(2026, 11, 9, 20, 0)
  const packed = m.packScanToken("tok1", "https://site.test/", now)
  assert.equal(packed.scan_url, "https://site.test/scan/tok1")
  assert.equal(Date.parse(packed.expires_at) - now, 12 * 3600 * 1000)
  const ok = m.readScanToken(JSON.stringify(packed), now + 3600 * 1000)
  assert.equal(ok.token, "tok1")
  assert.equal(ok.url, "https://site.test/scan/tok1")
  assert.equal(m.readScanToken(JSON.stringify(packed), now + 13 * 3600 * 1000), null)
  for (const bad of ["", "{", "null", JSON.stringify({ token: "x" }), JSON.stringify({ token: "x", scan_url: "u", expires_at: "nope" })]) {
    assert.equal(m.readScanToken(bad, now), null)
  }
  assert.equal(m.scanTokenKey("e1"), "mcp_scan_token_e1")
})

test("check-in list: missing first, by surname, searchable, route by card", async () => {
  const m = await load("lib/admin-next/entrance.js")
  const people = [
    { id: 1, name: "Zoe", surname: "Alfa", entered: true },
    { id: 2, name: "Ann", surname: "Zeta" },
    { id: 3, name: "Bob", surname: "Beta", membershipId: "m1" },
  ]
  assert.deepEqual(m.checkinList(people).map((p) => p.id), [3, 2])
  assert.deepEqual(m.checkinList(people, { onlyMissing: false }).map((p) => p.id), [3, 2, 1])
  assert.deepEqual(m.checkinList(people, { onlyMissing: false, query: "zoe" }).map((p) => p.id), [1])
  assert.equal(m.entryRoute(people[2]), "membership")
  assert.equal(m.entryRoute(people[1]), "participant")
  assert.equal(m.canSendLocation({ address: "  " }), false)
  assert.equal(m.canSendLocation({ address: "Via Roma 1" }), true)
  assert.deepEqual(m.normalizeLocation({ label: 5, extra: "x" }), { label: "5", maps_url: "", maps_embed_url: "", address: "", message: "" })
})

test("unwrap: passes results through and throws the server message on { error }", async () => {
  const { unwrap } = await load("lib/admin-next/api.js")
  assert.deepEqual(unwrap({ ok: 1 }), { ok: 1 })
  assert.equal(unwrap(undefined), undefined)
  assert.throws(() => unwrap({ error: "Missing payment_method" }), /Missing payment_method/)
  assert.throws(() => unwrap({ error: "Invalid request data", details: [{ message: "email non valida" }] }), /Invalid request data: email non valida/)
  assert.throws(() => unwrap({ error: { code: 1 } }, "Fallito"), /Fallito/)
})

test("listOrFailed: a safeFetch error result is distinguishable from a genuinely empty list", async () => {
  const { listOrFailed } = await load("lib/admin-next/api.js")
  assert.deepEqual(listOrFailed([]), { failed: false, items: [] })
  assert.deepEqual(listOrFailed([{ id: 1 }]), { failed: false, items: [{ id: 1 }] })
  assert.deepEqual(listOrFailed({ error: "Errore di rete o del server.", status: 0 }), { failed: true, items: [] })
  assert.deepEqual(listOrFailed(undefined), { failed: false, items: [] })
  assert.deepEqual(listOrFailed(null), { failed: false, items: [] })
})

test("purchases: search by name or any ID, event, validity, dates, order", async () => {
  const m = await load("lib/admin-next/purchases.js")
  const D = m.PURCHASE_FILTER_DEFAULTS
  const list = [
    { id: "p1", transaction_id: "T1", order_id: "O1", ref_id: "e1", payer_name: "Giulia", payer_surname: "Rossi", payer_email: "g@x.it", status: "COMPLETED", capture_status: "COMPLETED", amount_total: "20.00", paypal_fee: "1.00", net_amount: "19.00", timestamp: "2026-12-01T10:00:00Z" },
    { id: "p2", transaction_id: "T2", ref_id: "e2", payer_name: "Marco", payer_surname: "Bianchi", payer_email: "m@x.it", status: "REFUNDED", capture_status: "COMPLETED", amount_total: "10.00", net_amount: "9.00", timestamp: "2026-12-05T10:00:00Z" },
    { id: "p3", transaction_id: "T3", ref_id: "e1", payer_name: "Sara", payer_surname: "Conti", payer_email: "s@x.it", status: "COMPLETED", capture_status: "PENDING", amount_total: "10.00", net_amount: "9.00", timestamp: "2026-12-03T10:00:00Z" },
  ]
  const ids = (f) => m.filterPurchases(list, { ...D, ...f }).map((p) => p.id)
  assert.deepEqual(ids({}), ["p2", "p3", "p1"])
  assert.deepEqual(ids({ sort: "asc" }), ["p1", "p3", "p2"])
  assert.deepEqual(ids({ query: "rossi" }), ["p1"])
  assert.deepEqual(ids({ query: "T2" }), ["p2"])
  assert.deepEqual(ids({ query: "O1" }), ["p1"])
  assert.deepEqual(ids({ event: "e1" }), ["p3", "p1"])
  assert.deepEqual(ids({ status: "valid" }), ["p1"])
  assert.deepEqual(ids({ status: "invalid" }), ["p2"])
  assert.deepEqual(ids({ status: "REFUNDED" }), ["p2"])
  assert.deepEqual(ids({ from: "2026-12-02", to: "2026-12-04" }), ["p3"])
  assert.deepEqual(ids({ from: "garbage" }), ["p2", "p3", "p1"])
  assert.deepEqual(m.totals(list), { gross: 20, fees: 1, net: 19, count: 1 })
  assert.equal(m.findById(list, "T2").id, "p2")
  assert.equal(m.findById(list, "nope"), null)
})

test("formatDateTime: Italian day-first, dash for bad values", async () => {
  const { formatDateTime } = await load("lib/admin-next/format.js")
  assert.match(formatDateTime("2026-12-05T10:30:00"), /^05\/12\/2026,? 10:30$/)
  for (const bad of [undefined, "", "nope"]) assert.equal(formatDateTime(bad), "—")
})

test("event form: stored event to form and back, only changed fields on edit", async () => {
  const m = await load("lib/admin-next/event-form.js")
  const ev = { title: "Notte", date: "12-12-2026", startTime: "23:00", price: 10, fee: 1, maxParticipants: 120, lineup: ["A", "B"], status: "active", purchase_mode: "only members", onlyFemales: false, external_link: "https://x.it" }
  const form = m.eventToForm(ev)
  assert.equal(form.date, "2026-12-12")
  assert.equal(form.lineup, "A\nB")
  assert.equal(form.purchaseMode, "ONLY_MEMBERS")
  assert.equal(form.price, "10")
  assert.equal(m.fromInputDate("2026-12-12"), "12-12-2026")
  assert.equal(m.toInputDate("nope"), "")

  assert.deepEqual(m.formToPayload({ ...form, price: "12.5", lineup: "A\n\n C ", date: "2026-12-13" }, form), { price: 12.5, lineup: ["A", "C"], date: "13-12-2026" })
  assert.deepEqual(m.formToPayload(form, form), {})
  const created = m.formToPayload({ ...m.EMPTY_EVENT, title: "N", date: "2026-01-02", startTime: "22:00", price: "", maxParticipants: "50" })
  assert.equal(created.price, null)
  assert.equal(created.maxParticipants, 50)
  assert.equal(created.date, "02-01-2026")
})

test("event form: required fields, numbers and the external link", async () => {
  const m = await load("lib/admin-next/event-form.js")
  assert.deepEqual(m.validateEvent({ ...m.EMPTY_EVENT, title: "N", locationHint: "Milano", date: "2026-01-02", startTime: "22:00" }), {})
  assert.deepEqual(Object.keys(m.validateEvent({ ...m.EMPTY_EVENT, price: "-1", fee: "x", maxParticipants: "1.5", external_link: "ftp://x" })).sort(),
    ["date", "external_link", "fee", "locationHint", "maxParticipants", "price", "startTime", "title"])
  assert.equal(m.validateEvent({ ...m.EMPTY_EVENT, title: "N", locationHint: "x", date: "2026-01-02", startTime: "22:00", external_link: "https://ok.it/a" }).external_link, undefined)
})

test("discount codes: description, usage, validation, payload, CSV", async () => {
  const m = await load("lib/admin-next/discount-codes.js")
  assert.equal(m.describeDiscount({ discountType: "PERCENTAGE", discountValue: 20 }), "−20%")
  assert.equal(m.describeDiscount({ discount_type: "FIXED", discount_value: 5 }), "−5 €")
  assert.equal(m.describeDiscount({ discountType: "FIXED_PRICE", discountValue: 8 }), "Prezzo finale 8 €")
  assert.equal(m.describeDiscount({}), "—")
  assert.deepEqual(m.usage({ usedCount: 3, maxUses: 3 }), { used: 3, max: 3, left: 0, exhausted: true })
  assert.deepEqual(m.usage({ used_count: 1, max_uses: 5 }), { used: 1, max: 5, left: 4, exhausted: false })
  assert.equal(m.isActive({ is_active: true }), true)

  const ok = { ...m.EMPTY_DISCOUNT, code: "mcp20", discountValue: "20" }
  assert.deepEqual(m.validateDiscount(ok), {})
  assert.deepEqual(Object.keys(m.validateDiscount({ ...ok, code: "a b", discountValue: "150", maxUses: "0" })).sort(), ["code", "discountValue", "maxUses"])
  assert.ok(m.validateDiscount({ ...ok, discountType: "FIXED", discountValue: "150" }).discountValue === undefined)
  assert.ok(m.validateDiscount({ ...ok, restriction: "email", restrictedEmail: "x" }).restrictedEmail)
  assert.ok(m.validateDiscount({ ...ok, restriction: "membership" }).restrictedMembershipId)
  assert.deepEqual(m.buildDiscountPayload({ ...ok, restriction: "email", restrictedEmail: " A@B.it " }), { code: "MCP20", discountType: "PERCENTAGE", discountValue: 20, maxUses: 1, restrictedEmail: "a@b.it" })
  assert.equal(m.toCsv([["a", 'b,"c"'], ["x\ny", 1]]), 'a,"b,""c"""\n"x\ny",1')
})

test("guide: reorder keeps order numbers, edits and removals", async () => {
  const m = await load("lib/admin-next/guide.js")
  const a = m.newSection(0, "a"), b = m.newSection(1, "b"), c = m.newSection(2, "c")
  const moved = m.moveSection([a, b, c], 2, 0)
  assert.deepEqual(moved.map((s) => [s.id, s.order]), [["c", 0], ["a", 1], ["b", 2]])
  assert.equal(m.moveSection([a, b], 0, 5).length, 2)
  assert.deepEqual(m.removeSection(moved, 1).map((s) => [s.id, s.order]), [["c", 0], ["b", 1]])
  assert.equal(m.updateSection([a, b], 1, { title: "T" })[1].title, "T")
  assert.deepEqual(m.sortSections([{ id: "x", order: 5 }, { id: "y", order: 1 }]).map((s) => s.id), ["y", "x"])
  assert.deepEqual(m.emptySections([{ title: "", content: " " }, { title: "ok" }, { content: "x" }]), [1])
})

test("events list: search, status, upcoming/past, newest first", async () => {
  const m = await load("lib/admin-next/events.js")
  const now = new Date(2026, 11, 9)
  const list = [
    { id: "a", title: "Notte Elettrica", date: "05-12-2026", status: "ended" },
    { id: "b", title: "Giardino", date: "20-12-2026", status: "active", locationHint: "Milano" },
    { id: "c", title: "Senza data", status: "coming_soon" },
    { id: "d", title: "Capodanno", date: "31-12-2026", status: "active" },
  ]
  const f = (o) => m.filterEvents(list, { ...m.EVENT_FILTER_DEFAULTS, ...o }, now).map((e) => e.id)
  assert.deepEqual(f({}), ["d", "b", "a", "c"])
  assert.deepEqual(f({ when: "upcoming" }), ["d", "b"])
  assert.deepEqual(f({ when: "past" }), ["a"])
  assert.deepEqual(f({ status: "active" }), ["d", "b"])
  assert.deepEqual(f({ query: "milano giar" }), ["b"])
  assert.deepEqual(f({ query: "elettrica" }), ["a"])
})

test("messages: timestamps, search over name/email/text, answered filter, stats", async () => {
  const m = await load("lib/admin-next/messages.js")
  assert.equal(m.millis({ seconds: 10 }), 10000)
  assert.equal(m.millis("nope"), 0)
  assert.equal(m.millis(null), 0)
  const now = 1_000_000_000_000
  const list = [
    { id: "a", name: "Giulia", surname: "Rossi", email: "g@x.it", message: "Quando apre il locale?", answered: true, timestamp: { seconds: now / 1000 - 100 } },
    { id: "b", name: "Marco", email: "m@x.it", message: "Rimborso biglietto", answered: false, timestamp: { seconds: now / 1000 - 200000 } },
    { id: "c", name: "Èlia", message: "ciao", timestamp: { seconds: now / 1000 - 50 } },
  ]
  const f = (o) => m.filterMessages(list, { ...m.MESSAGE_FILTER_DEFAULTS, ...o }).map((x) => x.id)
  assert.deepEqual(f({}), ["c", "a", "b"])
  assert.deepEqual(f({ query: "rossi locale" }), ["a"])
  assert.deepEqual(f({ query: "elia" }), ["c"])
  assert.deepEqual(f({ answered: "answered" }), ["a"])
  assert.deepEqual(f({ answered: "unanswered" }), ["c", "b"])
  assert.deepEqual(m.messageStats(list, now), { total: 3, last24h: 2, unanswered: 2 })
  assert.equal(m.fullName({ name: "A", surname: "B" }), "A B")
  assert.equal(m.fullName({ email: "e@x.it" }), "e@x.it")
})

test("memberships: validity, honorary, filters and sort", async () => {
  const m = await load("lib/admin-next/memberships.js")
  const now = new Date(2026, 11, 9)
  assert.equal(m.isExpired("31-12-2026", now), false)
  assert.equal(m.isExpired("08-12-2026", now), true)
  assert.equal(m.isExpired("", now), true)
  const list = [
    { id: "a", name: "Giulia", surname: "Rossi", email: "g@x.it", phone: "333", subscription_valid: true, end_date: "31-12-2026", purchase_id: "p1", membership_sent: true, start_date: "2026-03-01", attended_events: [1, 2] },
    { id: "b", name: "Marco", surname: "Bianchi", email: "m@x.it", subscription_valid: true, end_date: "01-01-2026", purchase_id: "p2", membership_sent: false, start_date: "2025-01-01", attended_events: [] },
    { id: "c", name: "Ònorio", surname: "Verdi", email: "o@x.it", subscription_valid: true, end_date: "31-12-2026", membership_sent: false, start_date: "2026-05-05", attended_events: [1] },
    { id: "d", name: "Dina", surname: "Neri", email: "d@x.it", subscription_valid: false, end_date: "31-12-2026", purchase_id: "p4", membership_sent: true },
  ]
  const f = (o) => m.filterMemberships(list, { ...m.MEMBERSHIP_FILTER_DEFAULTS, ...o }, now).map((x) => x.id)
  assert.deepEqual(f({}), ["a", "b", "c", "d"])
  assert.deepEqual(f({ status: "valid" }), ["a", "c"])
  assert.deepEqual(f({ status: "expired" }), ["b", "d"])
  assert.deepEqual(f({ status: "honorary" }), ["c"])
  assert.deepEqual(f({ notSent: true }), ["b", "c"])
  assert.deepEqual(f({ query: "333" }), ["a"])
  assert.deepEqual(f({ query: "onorio verdi" }), ["c"])
  const s = (sort) => m.sortMemberships(list, sort).map((x) => x.id)
  assert.deepEqual(s("name_asc"), ["d", "a", "b", "c"])
  assert.deepEqual(s("name_desc"), ["c", "b", "a", "d"])
  assert.deepEqual(s("events_desc").slice(0, 2), ["a", "c"])
  assert.deepEqual(s("date_desc").slice(0, 3), ["c", "a", "b"])
  assert.deepEqual(m.membershipStats(list, 10, now), { total: 4, valid: 2, honorary: 1, estimated: 40 })
  assert.equal(m.membershipStats(list, null, now).estimated, null)
})

test("memberships: closest event, honorary export and edit payload", async () => {
  const m = await load("lib/admin-next/memberships.js")
  const events = [{ title: "A", date: "01-03-2026" }, { title: "B", date: "01-06-2026" }, { title: "Senza" }]
  assert.equal(m.closestEvent("2026-05-20", events).title, "B")
  assert.equal(m.closestEvent("nope", events), null)
  const rows = m.honoraryExportRows([{ name: "O", surname: "V", email: "o@x.it", start_date: "2026-03-02" }, { name: "P", purchase_id: "p" }], events)
  assert.equal(rows.length, 1)
  assert.equal(rows[0]["Evento piu vicino"], "A (01-03-2026)")

  const orig = m.membershipToForm({ name: "G", surname: "R", email: "g@x.it", start_date: "2026-03-01T10:00:00.000Z", subscription_valid: true })
  assert.equal(orig.start_date, "2026-03-01")
  assert.deepEqual(m.membershipPayload({ ...orig, phone: " 333 " }, orig), { phone: "333" })
  assert.deepEqual(m.membershipPayload(orig, orig), {})
  assert.deepEqual(m.membershipPayload({ ...m.EMPTY_MEMBERSHIP, name: "A", surname: "B", email: "a@b.it", send_card_on_create: true }), { name: "A", surname: "B", email: "a@b.it", phone: "", birthdate: "", send_card_on_create: true })
  assert.deepEqual(Object.keys(m.validateMembership({ ...m.EMPTY_MEMBERSHIP, birthdate: "1/1/90" })).sort(), ["birthdate", "email", "name", "surname"])
})

test("settings: both payload shapes, values keep their type", async () => {
  const m = await load("lib/admin-next/settings.js")
  assert.deepEqual(m.normalizeSettings({ settings: [{ key: "a", value: 1 }, { value: 2 }] }), { a: 1 })
  assert.deepEqual(m.normalizeSettings({ settings: { a: true } }), { a: true })
  assert.equal(m.normalizeSettings({}), null)
  assert.equal(m.toInput({ x: 1 }), '{"x":1}')
  assert.equal(m.toInput(null), "")
  assert.deepEqual(m.fromInput("12", 5), { value: 12 })
  assert.ok(m.fromInput("abc", 5).error)
  assert.ok(m.fromInput("", 5).error)
  assert.deepEqual(m.fromInput(false, true), { value: false })
  assert.deepEqual(m.fromInput('{"a":2}', { a: 1 }), { value: { a: 2 } })
  assert.ok(m.fromInput("{", { a: 1 }).error)
  assert.deepEqual(m.fromInput("ciao", "x"), { value: "ciao" })
})

test("radio: date conversion, season and episode payloads, uploads", async () => {
  const m = await load("lib/admin-next/radio.js")
  assert.equal(m.toDateInputValue("2026-03-04T10:00:00Z"), "2026-03-04")
  assert.equal(m.toDateInputValue("04-03-2026"), "2026-03-04")
  assert.equal(m.toDateInputValue({ seconds: 86400 }), "1970-01-02")
  assert.equal(m.toDateInputValue(null), "")
  assert.deepEqual(Object.keys(m.validateSeason({ name: " ", year: "1" })).sort(), ["name", "year"])
  assert.deepEqual(m.seasonPayload({ name: " S1 ", year: "2026", description: "  " }), { name: "S1", year: 2026 })
  assert.deepEqual(m.seasonPayload({ name: "S1", year: "2026", description: "d" }), { name: "S1", year: 2026, description: "d" })
  assert.deepEqual(Object.keys(m.validateEpisode({ soundcloudUrl: "x", seasonId: "", episodeNumber: "0" }, { creating: true })).sort(), ["episodeNumber", "seasonId", "soundcloudUrl"])
  assert.deepEqual(m.validateEpisode({ seasonId: "s", episodeNumber: "3" }, { creating: false }), {})
  const f = { soundcloudUrl: " https://soundcloud.com/a ", seasonId: "s", episodeNumber: "3", description: " ", recordedAt: "" }
  const videos = [{ url: "u1", progress: 100 }, { url: null, error: "x", progress: 0 }]
  assert.deepEqual(m.episodePayload(f, { creating: true, videos, artwork: { url: "a", progress: 100 } }), { soundcloudUrl: "https://soundcloud.com/a", seasonId: "s", episodeNumber: 3, description: null, videoUrls: ["u1"], customArtworkUrl: "a", recordedAt: null })
  assert.equal("recordedAt" in m.episodePayload(f, { creating: false }), false)
  assert.equal(m.isUploading([{ url: null, progress: 40 }], null), true)
  assert.equal(m.isUploading([{ url: null, progress: 40, error: "x" }], null), false)
  assert.equal(m.filterEpisodes([{ seasonId: "a" }, { seasonId: "b" }], "a").length, 1)
})

test("newsletter service: edit and delete of a signup use their own endpoints", () => {
  const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "services/admin/newsletter.js"), "utf8")
  assert.match(src, /endpoints\.admin\.newsletter\.update, "PUT"/)
  assert.match(src, /endpoints\.admin\.newsletter\.delete\}\?id=\$\{signupId\}`, "DELETE"/)
  assert.doesNotMatch(src, /getSignups[^\n]*"(PUT|DELETE)"/)
})

test("newsletter: campaign helpers, scheduling, subscriber filters", async () => {
  const m = await load("lib/admin-next/newsletter.js")
  assert.deepEqual(m.listOf({ data: [1] }), [1])
  assert.deepEqual(m.listOf([2]), [2])
  assert.deepEqual(m.listOf(null), [])
  assert.equal(m.hasMorePages({ data: [], meta: { current_page: 1, last_page: 3 } }, 1, 25), true)
  assert.equal(m.hasMorePages({ data: [], meta: { current_page: 3, last_page: 3 } }, 3, 25), false)
  assert.equal(m.hasMorePages([1, 2], 1, 2), true)
  assert.deepEqual(m.campaignStatus("Sent"), { label: "Inviata", tone: "ok" })
  assert.equal(m.campaignStatus("weird").label, "weird")
  assert.equal(m.extractHtml({ content: { html: "<p>x</p>" } }), "<p>x</p>")
  assert.equal(m.extractHtml({ content_html: "<b>y</b>" }), "<b>y</b>")
  assert.equal(m.statTotal({ meta: { total: 7 } }), 7)
  assert.equal(m.statTotal(null), null)
  assert.equal(m.campaignFrom({ from: { name: "A" } }), "A")
  assert.deepEqual(m.groupIds([{ id: 1 }, "2", null]), ["1", "2"])
  assert.deepEqual(Object.keys(m.validateCampaign({ ...m.EMPTY_CAMPAIGN, from_name: "" })).sort(), ["content_html", "from_name", "subject"])
  const payload = m.campaignPayload({ ...m.EMPTY_CAMPAIGN, subject: "S", content_html: "<p/>", groups: [] })
  assert.equal(payload.groups, undefined)
  assert.equal(payload.title, undefined)
  assert.equal(payload.from_email, "no-reply@musiconnectingpeople.com")
  const now = new Date(2026, 11, 9, 12, 0)
  assert.ok(m.scheduleIso("2026-12-09T11:00", now).error)
  assert.ok(m.scheduleIso("", now).error)
  assert.ok(m.scheduleIso("2026-12-10T11:00", now).value)

  const subs = [
    { email: "a@x.it", firstname: "Giulia", lastname: "Rossi", status: { email: "active" } },
    { email: "b@x.it", firstname: "Marco", status: "unsubscribed" },
  ]
  assert.equal(subs.filter((s) => m.matchSubscriber(s, { email: "A@X", firstname: "", lastname: "", status: "" })).length, 1)
  assert.equal(subs.filter((s) => m.matchSubscriber(s, { status: "unsubscribed" })).length, 1)
  assert.equal(subs.filter((s) => m.matchSubscriber(s, { firstname: "gi", lastname: "ros" })).length, 1)
  assert.equal(m.subscriberName(subs[0]), "Giulia Rossi")
  assert.deepEqual(m.subscriberPayload({ firstname: "", lastname: "R", phone: "", subscriber_status: "active" }, "a@x.it"), { email: "a@x.it", firstname: undefined, lastname: "R", phone: undefined, subscriber_status: "active" })
  assert.ok(m.validateSubscriber({ email: "x" }).email)
})

test("newsletter: transactional form, variables, consents and signups", async () => {
  const m = await load("lib/admin-next/newsletter.js")
  assert.deepEqual(Object.keys(m.validateTransactional({ title: "t" })).sort(), ["content_html", "from_email", "from_name", "subject"])
  assert.ok(m.validateTransactional({ title: "t", subject: "s", from_name: "n", from_email: "x", content_html: "h" }).from_email)
  assert.deepEqual(m.parseVariables(""), { value: undefined })
  assert.deepEqual(m.parseVariables('{"a":1}'), { value: { a: 1 } })
  assert.ok(m.parseVariables("[1]").error)
  assert.ok(m.parseVariables("{").error)

  const rows = [
    { email: "a@x.it", name: "Giulia", event_id: "e1", active: true },
    { email: "b@x.it", event_id: "e2", active: false, event_title: "Notte" },
    { email: "c@x.it", active: true },
  ]
  const titles = { e1: "Capodanno" }
  assert.equal(m.rows ?? 0, 0)
  assert.equal(rows.filter(m.isActiveRow).length, 2)
  assert.equal(m.resolveEventTitle(rows[0], titles), "Capodanno")
  assert.equal(m.resolveEventTitle(rows[1], titles), "Notte")
  assert.equal(m.resolveEventTitle(rows[2], titles), "—")
  assert.equal(m.filterConsents(rows, { eventId: "e1" }, titles).length, 1)
  assert.equal(m.filterConsents(rows, { query: "capodanno" }, titles).length, 1)
  assert.equal(m.filterConsents(rows, { query: "" }, titles).length, 3)
  assert.equal(m.filterSignups(rows, "B@X").length, 1)
  assert.deepEqual(m.consentEventOptions(rows, titles), [{ id: "e1", title: "Capodanno" }, { id: "e2", title: "Notte" }])
})

test("analytics: clock, funnel, tiers, bands and anomalies", async () => {
  const m = await load("lib/admin-next/analytics.js")
  assert.equal(m.normalizeClock("22:0"), "22:00")
  assert.equal(m.normalizeClock("24:00"), "")
  assert.equal(m.normalizeClock("22"), "")
  assert.match(m.entranceWindowLabel({ start_time: "23:00", end_time: "05:00" }), /^23:00–05:00$/)
  assert.match(m.entranceWindowLabel({}), /22:00 · fine non indicata/)

  const stages = m.funnelStages({ ticketsSold: 80, registered: 100, entered: 120, scanned: 40 })
  assert.deepEqual(stages.map((s) => s.pct), [80, 100, 40])
  assert.deepEqual(m.funnelStages(null), [])

  const t = m.tierRows({ byTier: [{ tier: "late", count: 1, gross: 20, net: 19 }, { tier: "super_early", count: 3, gross: 30, net: 28 }, { tier: "x", count: 9 }] })
  assert.deepEqual(t.rows.map((r) => r.tier), ["super_early", "late"])
  assert.equal(t.count, 4)
  assert.equal(t.rows[0].share, 75)
  assert.equal(t.rows[0].average, 10)
  assert.equal(t.rows[1].fee, 1)

  const ages = m.ageRows([{ band: "unknown", count: 2 }, { band: "18-24", count: 6 }, { band: "25-34", count: 2 }])
  assert.deepEqual(ages.map((a) => [a.band, a.pct]), [["18-24", 60], ["25-34", 20], ["Non indicata", 20]])
  assert.equal(m.dominantBand([{ band: "unknown", count: 99 }, { band: "18-24", count: 6 }, { band: "25-34", count: 2 }]), "18-24")
  assert.equal(m.dominantBand([]), null)

  assert.deepEqual(m.flowAnomalies({ anomalies: { missing_scan: 2, orphan_scan: 0, other_thing: 1 } }), ["presenze senza scansione: 2", "other thing: 1"])
  assert.deepEqual(m.flowBuckets({ buckets: [{ bucketStart: "t1", hourLabel: "22:30:00", count: 3 }] })[0].label, "22:30")
  assert.equal(m.monthlyTrendHasData([{ newMembers: 0 }]), false)
  assert.equal(m.monthlyTrendHasData([{ newMembers: 0 }, { newMembers: 2 }]), true)
  assert.equal(m.percentText(12.34), "12,3%")
  assert.equal(m.genderSplitText({ male: 1, female: 2 }), "Maschi 1 · Femmine 2 · Non indicato 0")
  assert.equal(m.yearOptions(new Date(2026, 5, 1)).join(), "2026,2025,2024")
})

test("manual purchase: amount, validation, payload and recognition", async () => {
  const m = await load("lib/admin-next/manual-purchase.js")
  assert.equal(m.parseAmount("12,5"), "12.50")
  assert.equal(m.parseAmount(" 0 "), "0.00")
  assert.equal(m.parseAmount("12.345"), null)
  assert.equal(m.parseAmount("-1"), null)
  assert.equal(m.parseAmount(""), null)
  assert.equal(m.parseAmount("1e3"), null)

  assert.deepEqual(Object.keys(m.validateManualPurchase(m.EMPTY_MANUAL_PURCHASE)).sort(), ["amount", "event_id", "payer_email", "payer_name", "payer_surname"])
  const ok = { payer_name: " Anna ", payer_surname: "Test", payer_email: " Anna@Gmail.com ", amount: "10", event_id: "e1", when: "" }
  assert.deepEqual(m.validateManualPurchase(ok), {})
  assert.ok(m.validateManualPurchase({ ...ok, when: "boh" }).when)

  const now = new Date("2026-12-09T10:00:00Z")
  const p = m.manualPurchasePayload(ok, "abc123", now)
  assert.equal(p.payer_name, "Anna")
  assert.equal(p.payer_email, "anna@gmail.com")
  assert.equal(p.amount_total, "10.00")
  assert.equal(p.order_id, "MANUAL-abc123")
  assert.equal(p.transaction_id, "MANUAL-abc123")
  assert.equal(p.timestamp, now.toISOString())
  assert.equal(p.capture_status, "MANUAL")
  assert.equal(p.ref_id, "e1")
  assert.equal(p.event_id, "e1")
  assert.equal(p.participants_count, 0)
  assert.equal(p.event_purchase_type, "PUBLIC")
  assert.equal("paypal_fee" in p, false)
  assert.equal(m.manualPurchasePayload({ ...ok, when: "2026-12-01T20:30" }, "x", now).timestamp, new Date("2026-12-01T20:30").toISOString())

  assert.equal(m.isManualPurchase(p), true)
  assert.equal(m.isManualPurchase({ order_id: "5O190127TN364715T", payment_method: "paypal" }), false)
  assert.equal(m.isManualPurchase({ payment_method: "Manual" }), true)

  assert.ok(m.validateOrderId(""))
  assert.ok(m.validateOrderId("a b"))
  assert.ok(m.validateOrderId("abc"))
  assert.equal(m.validateOrderId(" 5O190127TN364715T "), "")
})

test("omaggi: preset and payment method choice force price 0 and ticket off", async () => {
  const m = await load("lib/admin-next/participants.js")
  assert.deepEqual(m.OMAGGIO_PRESET, {
    name: "", surname: "", email: "musiconnectingpeople.to@gmail.com", phone: "", birthdate: "01-01-2000",
    gender: "", price: 0, payment_method: "omaggio", riduzione: false, send_ticket_on_create: false,
  })

  const paid = { payment_method: "cash", price: 15, send_ticket_on_create: true }
  const gift = m.applyPaymentMethod(paid, "omaggio", 15)
  assert.deepEqual(gift, { payment_method: "omaggio", price: 0, send_ticket_on_create: false })
  // Leaving "omaggio": a price of 0 would make the server store a gift again.
  assert.deepEqual(m.applyPaymentMethod(gift, "cash", 15), { payment_method: "cash", price: 15, send_ticket_on_create: false })
  assert.equal(m.applyPaymentMethod(gift, "cash", undefined).price, "")
  assert.equal(m.applyPaymentMethod({ ...paid, price: 7 }, "iban", 15).price, 7)
  assert.equal(m.priceForMethod("omaggio", 15), 0)
  assert.equal(m.priceForMethod("cash", 15), 15)
  assert.equal(m.priceForMethod("cash", undefined), null)
})

test("omaggi: send-all count, result summary and location recipients", async () => {
  const m = await load("lib/admin-next/participants.js")
  const list = [
    { id: "1", payment_method: "omaggio", email: "a@x.it" },
    { id: "2", payment_method: "omaggio", email: "b@x.it", omaggio_email_sent: true },
    { id: "3", payment_method: "omaggio", email: "  " },
    { id: "4", payment_method: "cash", email: "c@x.it" },
    { id: "5", payment_method: "cash", email: "d@x.it", location_sent: true },
  ]
  assert.deepEqual(m.omaggioRecipients(list), { send: 1, skipped: 1, noEmail: 1, uncertain: 0 })
  assert.deepEqual(m.omaggioRecipients(null), { send: 0, skipped: 0, noEmail: 0, uncertain: 0 })
  assert.deepEqual(m.omaggioRecipients([
    { payment_method: "omaggio", email: "a@x.it", omaggio_delivery_status: "uncertain" },
    { payment_method: "omaggio", email: "b@x.it", omaggio_delivery_status: "sent" },
  ]), { send: 0, skipped: 1, noEmail: 0, uncertain: 1 })

  // The backend emails everyone with an address and no location yet, gifts included.
  assert.equal(m.locationRecipients(list), 3)
  assert.equal(m.locationRecipients([{ payment_method: "omaggio", email: "a@x.it" }]), 1)
})

test("event form: built only from a fetch of this visit, and sends only touched fields", async () => {
  const m = await load("lib/admin-next/event-form.js")
  const cached = { id: "e1", title: "Festa", price: 10, status: "active" }
  const server = { ...cached, price: 15, status: "sold_out" }
  assert.deepEqual(m.visitEvent("e1", { status: "failed", data: [cached] }), { id: "e1", status: "failed", event: null })
  assert.equal(m.visitEvent("e1", { status: "stale", data: [cached] }).event, null)
  assert.equal(m.visitEvent("e2", { status: "fresh", data: [server] }).status, "missing")
  const fetched = m.visitEvent("e1", { status: "fresh", data: [server] })
  assert.equal(fetched.status, "ready")
  const { original, form } = m.formState(fetched.event)
  assert.deepEqual(m.formToPayload(form, original), {})
  assert.deepEqual(m.formToPayload({ ...form, title: "Festa 2" }, original), { title: "Festa 2" })
})

test("participant edit: the form row comes only from a list just read", async () => {
  const m = await load("lib/admin-next/participants.js")
  const data = [{ id: "p1", price: 15 }]
  assert.equal(m.freshRow({ status: "failed", data }, "p1"), null)
  assert.equal(m.freshRow({ status: "fresh", data }, "p2"), null)
  assert.deepEqual(m.freshRow({ status: "fresh", data }, "p1"), data[0])
})

test("send confirmations: event match, skip flag, ambiguous failure, gift ticket", async () => {
  const m = await load("lib/admin-next/participants.js")
  const ok = { openedFor: "e1", eventId: "e1", listEventId: "e1", check: "fresh" }
  assert.equal(m.sendAllowed(ok), true)
  for (const change of [{ eventId: "e2" }, { listEventId: "e2" }, { openedFor: null }, { check: "checking" }, { check: "failed" }]) {
    assert.equal(m.sendAllowed({ ...ok, ...change }), false, JSON.stringify(change))
  }
  assert.equal(m.singleSendSkip(false), true)
  assert.equal(m.singleSendSkip(true), false)
  assert.equal(m.ambiguousSend({ error: "x", status: 502 }), true)
  assert.equal(m.ambiguousSend({ error: "x", status: 0 }), true)
  assert.equal(m.ambiguousSend({ error: "x", status: 400 }), false)
  assert.equal(m.ambiguousSend({ sent: 1 }), false)
  assert.equal(m.ticketOnCreate({ payment_method: "omaggio", send_ticket_on_create: true }), false)
  assert.equal(m.ticketOnCreate({ payment_method: "cash", price: 0, send_ticket_on_create: true }), true)
})

test("leaving omaggio on edit asks for the price", async () => {
  const m = await load("lib/admin-next/participants.js")
  const form = { name: "A", surname: "B", email: "a@b.it", birthdate: "", payment_method: "cash", price: "" }
  assert.ok(m.validateParticipant(form, { creating: false, leavingGift: true }).price)
  assert.equal(m.validateParticipant({ ...form, price: "0" }, { creating: false, leavingGift: true }).price, undefined)
  assert.equal(m.validateParticipant({ ...form, payment_method: "omaggio" }, { creating: false, leavingGift: true }).price, undefined)
  assert.equal(m.applyPaymentMethod({ payment_method: "omaggio", price: 0 }, "cash", "").price, "")
})

test("add participant with membership: new, renew or refused, matched as the backend does", async () => {
  const m = await load("lib/admin-next/participants.js")
  const cards = [
    { id: "old", email: "ada@x.it", phone: "+39111", subscription_valid: false },
    { id: "on", email: "bo@x.it", phone: "+39222", subscription_valid: true },
  ]
  assert.equal(m.cardOutcome({ email: "", phone: " " }, cards).kind, "incomplete")
  assert.equal(m.cardOutcome({ email: "new@x.it" }, cards).kind, "new")
  const renew = m.cardOutcome({ email: " Ada@X.it " }, cards)
  assert.deepEqual([renew.kind, renew.card.id, renew.by], ["renew", "old", "email"])
  const active = m.cardOutcome({ email: "new@x.it", phone: "+39 222" }, cards)
  assert.deepEqual([active.kind, active.card.id, active.by], ["active", "on", "telefono"])
  assert.equal(m.cardOutcome({ email: "ada@x.it", phone: "+39222" }, cards).card.id, "old") // email wins
  assert.equal(m.sameOutcome(renew, m.cardOutcome({ email: "ada@x.it" }, cards)), true)
  assert.equal(m.sameOutcome(renew, m.cardOutcome({ email: "ada@x.it" }, [{ ...cards[0], subscription_valid: true }])), false)
  assert.deepEqual(m.createMembershipFields({ membership_included: true }), { membership_id: null, membership_included: true })
  assert.deepEqual(m.createMembershipFields({}), { membership_id: null, membership_included: false })
  // A chosen card is only linked: never a renewal.
  assert.deepEqual(m.createMembershipFields({ membership_id: "on", membership_included: true }), { membership_id: "on", membership_included: false })
})

test("edit participant: linking a card sends the card and no identity; a linked one is never relinked", async () => {
  const { participantDiff } = await load("lib/admin-next/participants.js")
  const original = { name: "Ada", email: "ada@x.it", price: 10, membershipId: null }
  assert.deepEqual(participantDiff(original, { ...original, name: "Altro", price: 12, membership_id: "c1" }),
    { membership_id: "c1", membership_included: true, price: 12 })
  assert.deepEqual(participantDiff(original, { ...original, name: "Altro" }), { name: "Altro" })
  const linked = { ...original, membershipId: "c0", membership_id: "c0", membership_included: true }
  assert.deepEqual(participantDiff(linked, { ...linked, price: 12 }), { price: 12 })
})

test("members-only discount: payload, validation and labels as the old page", async () => {
  const m = await load("lib/admin-next/discount-codes.js")
  // Whatever was typed before choosing the restriction is not sent.
  const f = { ...m.EMPTY_DISCOUNT, code: "typed", restrictedEmail: "a@x.it", restrictedMembershipId: "c1", discountValue: "15", maxUses: "30", restriction: "members_only" }
  assert.deepEqual(m.validateDiscount({ ...f, code: "" }), {})
  assert.deepEqual(m.buildDiscountPayload(f), { discountType: "PERCENTAGE", discountValue: 15, maxUses: 30, membersOnly: true })
  assert.deepEqual(Object.keys(m.validateDiscount({ ...f, discountValue: "0", maxUses: "1.5" })).sort(), ["discountValue", "maxUses"])
  for (const code of [{ code: "MEMBER-1A2B", members_only: true, usedCount: 2, maxUses: 30 }, { code: "MEMBER-1A2B", membersOnly: true, used_count: 2, max_uses: 30 }]) {
    assert.equal(m.codeLabel(code), "— (automatico)")
    assert.equal(m.codeTitle(code), "sconto socie/i (automatico)")
    assert.equal(m.restrictedTo(code), "Socio attivo (automatico)")
    assert.equal(m.usageLabel(code), "Socio: 2/30 usati")
  }
  assert.equal(m.codeLabel({ code: "MCP20" }), "MCP20")
  assert.equal(m.usageLabel({ usedCount: 1, maxUses: 2 }), "1 / 2")
  assert.equal(m.restrictedTo({ restrictedEmail: "a@x.it" }), "a@x.it")
})

test("campaign template: only the filled overrides are passed, trimmed", async () => {
  const { templateOverrides } = await load("lib/admin-next/newsletter.js")
  assert.deepEqual(templateOverrides({ ctaUrl: " https://a.it ", imageUrl: "", logoUrl: "  ", unsubscribeUrl: "{{unsubscribe_url}}" }),
    { ctaUrl: "https://a.it", unsubscribeUrl: "{{unsubscribe_url}}" })
  assert.deepEqual(templateOverrides(undefined), {})
})

test("subscriber custom fields: object or list, empty values as a dash", async () => {
  const { subscriberFields } = await load("lib/admin-next/newsletter.js")
  assert.deepEqual(subscriberFields({ fields: { city: "Roma", n: 0, x: null } }), [["city", "Roma"], ["n", "0"], ["x", "—"]])
  assert.deepEqual(subscriberFields({ fields: [{ title: "Città", value: "Roma" }] }), [["Città", "Roma"]])
  assert.deepEqual(subscriberFields({}), [])
})
