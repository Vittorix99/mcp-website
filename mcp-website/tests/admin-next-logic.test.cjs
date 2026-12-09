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

test("navigation: desktop shows 7 entries, phone shows 4 with Persone", async () => {
  const { visibleItems } = await load("lib/admin-next/nav.js")
  assert.deepEqual(visibleItems("desktop").map((i) => i.key),
    ["serata", "eventi", "partecipanti", "acquisti", "tessere", "messaggi", "altro"])
  assert.deepEqual(visibleItems("mobile").map((i) => i.key),
    ["serata", "partecipanti", "acquisti", "altro"])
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
