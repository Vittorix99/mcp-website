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

// A fetcher the test settles by hand.
function gate() {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  const fetcher = () => { fetcher.calls += 1; return promise }
  fetcher.calls = 0
  return { fetcher, resolve, reject }
}
const tick = () => new Promise((r) => setImmediate(r))

test("cache: identical requests in flight share one fetch", async () => {
  const { createListCache } = await load("lib/admin-next/list-cache.js")
  const cache = createListCache()
  const g = gate()
  const a = cache.load("u|participants|e1", g.fetcher, { owner: "u" })
  const b = cache.load("u|participants|e1", g.fetcher, { owner: "u" })
  assert.equal(g.fetcher.calls, 1)
  assert.equal(cache.get("u|participants|e1").status, "loading")
  g.resolve([{ id: "p1" }])
  const [ra, rb] = await Promise.all([a, b])
  assert.deepEqual(ra.data, [{ id: "p1" }])
  assert.equal(rb.status, "fresh")
  assert.equal(g.fetcher.calls, 1)
})

test("cache: revisiting shows the old data at once and refreshes in the background", async () => {
  const { createListCache } = await load("lib/admin-next/list-cache.js")
  const cache = createListCache()
  const key = "u|purchases|all"
  await cache.load(key, async () => [{ id: "a" }], { owner: "u" })
  const g = gate()
  const pending = cache.load(key, g.fetcher, { owner: "u" })
  const during = cache.get(key)
  assert.equal(during.status, "refreshing")
  assert.deepEqual(during.data, [{ id: "a" }]) // old data stays visible
  g.resolve([{ id: "a" }, { id: "b" }])
  await pending
  assert.equal(cache.get(key).status, "fresh")
  assert.equal(cache.get(key).data.length, 2)
})

test("cache: a failed refresh keeps the old data and says it is outdated; a retry recovers", async () => {
  const { createListCache, listView } = await load("lib/admin-next/list-cache.js")
  const cache = createListCache()
  const key = "u|memberships|2026"
  await cache.load(key, async () => [{ id: "m1" }], { owner: "u" })
  const failed = await cache.load(key, async () => { throw new Error("rete") }, { owner: "u", force: true })
  assert.equal(failed.status, "failed")
  assert.equal(failed.error, "rete")
  assert.deepEqual(failed.data, [{ id: "m1" }])
  const view = listView(failed)
  assert.equal(view.failed, true)
  assert.equal(view.fresh, false) // never looks like fresh data
  const retry = await cache.load(key, async () => [{ id: "m1" }, { id: "m2" }], { owner: "u", force: true })
  assert.equal(retry.status, "fresh")
  assert.equal(retry.error, null)
  assert.equal(retry.data.length, 2)
})

test("cache: a first load that fails has no data and is failed, not empty", async () => {
  const { createListCache, listView } = await load("lib/admin-next/list-cache.js")
  const cache = createListCache()
  const res = await cache.load("u|events|all", async () => { throw new Error("x") }, { owner: "u" })
  assert.equal(res.data, null)
  assert.equal(listView(res).failed, true)
})

test("cache: invalidate marks the entry outdated and an older request in flight cannot overwrite it", async () => {
  const { createListCache } = await load("lib/admin-next/list-cache.js")
  const cache = createListCache()
  const key = "u|participants|e1"
  await cache.load(key, async () => [{ id: "old" }], { owner: "u" })
  const slow = gate()
  const first = cache.load(key, slow.fetcher, { owner: "u", force: true })
  cache.invalidate("u|participants|")
  assert.equal(cache.get(key).status, "stale")
  const fast = gate()
  const second = cache.load(key, fast.fetcher, { owner: "u" })
  assert.equal(fast.fetcher.calls, 1) // a new fetch: the one in flight predates the change
  fast.resolve([{ id: "new" }])
  await second
  slow.resolve([{ id: "predates the change" }])
  await first
  assert.deepEqual(cache.get(key).data, [{ id: "new" }])
  assert.equal(cache.get(key).status, "fresh")
})

test("cache: patch changes the cached rows; a request that started before is dropped", async () => {
  const { createListCache } = await load("lib/admin-next/list-cache.js")
  const cache = createListCache()
  const key = "u|participants|e1"
  await cache.load(key, async () => [{ id: "p1", sent: false }], { owner: "u" })
  const g = gate()
  const inFlight = cache.load(key, g.fetcher, { owner: "u", force: true })
  assert.equal(cache.patch(key, (rows) => rows.map((r) => ({ ...r, sent: true }))), true)
  g.resolve([{ id: "p1", sent: false }]) // read before the change was made
  await inFlight
  assert.deepEqual(cache.get(key).data, [{ id: "p1", sent: true }])
  assert.equal(cache.get(key).status, "stale") // asks for a new read
  assert.equal(cache.patch("u|participants|missing", (r) => r), false)
})

test("cache: a user change or logout clears the other owner's lists and drops their late answers", async () => {
  const { createListCache } = await load("lib/admin-next/list-cache.js")
  const cache = createListCache()
  await cache.load("a|participants|e1", async () => [{ id: "x" }], { owner: "a" })
  await cache.load("b|participants|e1", async () => [{ id: "y" }], { owner: "b" })
  const g = gate()
  const late = cache.load("a|purchases|all", g.fetcher, { owner: "a" })
  cache.retainOwner("b")
  assert.equal(cache.get("a|participants|e1").data, null)
  assert.deepEqual(cache.get("b|participants|e1").data, [{ id: "y" }])
  g.resolve([{ id: "secret" }])
  await late
  assert.equal(cache.get("a|purchases|all").data, null) // the old user's answer did not come back
  cache.retainOwner(null) // logout
  assert.equal(cache.size(), 0)
})

test("cache: lists are keyed by event; a late answer for A never lands in B", async () => {
  const { createListCache, listView } = await load("lib/admin-next/list-cache.js")
  const cache = createListCache()
  const A = "u|participants|eventA"
  const B = "u|participants|eventB"
  const ga = gate()
  const gb = gate()
  const pa = cache.load(A, ga.fetcher, { owner: "u" })
  // The user switches to event B while A is still loading: B shows loading, not A's list.
  assert.equal(listView(cache.get(B)).status, "loading")
  assert.equal(listView(cache.get(B)).data, null)
  const pb = cache.load(B, gb.fetcher, { owner: "u" })
  gb.resolve([{ id: "b1" }])
  await pb
  ga.resolve([{ id: "a1" }]) // A answers late
  await pa
  assert.deepEqual(cache.get(B).data, [{ id: "b1" }])
  assert.deepEqual(cache.get(A).data, [{ id: "a1" }])
  // Back to A shows A's cached list at once, then refreshes.
  const g2 = gate()
  cache.load(A, g2.fetcher, { owner: "u" })
  assert.equal(listView(cache.get(A)).status, "refreshing")
  assert.deepEqual(listView(cache.get(A)).data, [{ id: "a1" }])
})

test("view: statuses fresh / refreshing / failed, and refresh() resolves when the data is up to date", async () => {
  const { createListCache, listView } = await load("lib/admin-next/list-cache.js")
  const cache = createListCache()
  const key = "u|participants|e1"
  assert.deepEqual([listView(cache.get(key)).status, listView(cache.get(key)).data], ["loading", null])
  const g = gate()
  const first = cache.load(key, g.fetcher, { owner: "u" })
  assert.equal(listView(cache.get(key)).refreshing, true)
  g.resolve([{ id: "p" }])
  await first
  assert.equal(listView(cache.get(key)).fresh, true)
  // refresh(): a forced load; its promise settles only when the new answer is in.
  const g2 = gate()
  let settled = false
  const refresh = cache.load(key, g2.fetcher, { owner: "u", force: true }).then((r) => { settled = true; return r })
  await tick()
  assert.equal(settled, false)
  assert.equal(listView(cache.get(key)).status, "refreshing")
  assert.equal(listView(cache.get(key)).fresh, false) // a dialog must not trust it yet
  g2.resolve([{ id: "p" }, { id: "q" }])
  const done = await refresh
  assert.equal(done.status, "fresh")
  assert.equal(done.data.length, 2)
  // a refresh that fails resolves too, as failed
  const failedRes = await cache.load(key, async () => { throw new Error("boom") }, { owner: "u", force: true })
  assert.equal(listView(failedRes).failed, true)
  assert.equal(listView(failedRes).fresh, false)
  // a view with no key (no event chosen) is loading with no data
  assert.deepEqual([listView(cache.get(key), false).status, listView(cache.get(key), false).data], ["loading", null])
})

test("cache: maxAge skips a refetch of recent data, force and invalidate do not", async () => {
  const { createListCache } = await load("lib/admin-next/list-cache.js")
  let t = 1000
  const cache = createListCache({ now: () => t })
  const key = "u|events|all"
  let calls = 0
  const fetcher = async () => { calls += 1; return [calls] }
  await cache.load(key, fetcher, { owner: "u", maxAge: 5000 })
  t += 1000
  await cache.load(key, fetcher, { owner: "u", maxAge: 5000 })
  assert.equal(calls, 1)
  t += 5000
  await cache.load(key, fetcher, { owner: "u", maxAge: 5000 })
  assert.equal(calls, 2)
  cache.invalidate("u|events|")
  await cache.load(key, fetcher, { owner: "u", maxAge: 5000 })
  assert.equal(calls, 3)
})

test("rows: update, add, remove and reconcile one row", async () => {
  const rows = await load("lib/admin-next/rows.js")
  const list = [{ id: "a", createdAt: { seconds: 2 } }, { id: "b", createdAt: { seconds: 1 } }]
  assert.deepEqual(rows.sortParticipants(list).map((r) => r.id), ["b", "a"])
  assert.equal(rows.prepareParticipants([{ id: "x", membership_included: true }])[0].isMember, true)
  assert.deepEqual(rows.patchRow(list, "a", { sent: true })[0], { id: "a", createdAt: { seconds: 2 }, sent: true })
  assert.deepEqual(rows.removeRow(list, "a").map((r) => r.id), ["b"])
  const added = rows.upsertRow(list, { id: "c", createdAt: { seconds: 0 } }, rows.sortParticipants)
  assert.deepEqual(added.map((r) => r.id), ["c", "b", "a"])
  assert.equal(rows.upsertRow(list, { id: "a", name: "new" }).find((r) => r.id === "a").name, "new")
  // a card belongs to the lists of its years only
  const card = { id: "m", membership_years: [2025, 2026] }
  assert.equal(rows.reconcileMembership([], card, "2026").length, 1)
  assert.equal(rows.reconcileMembership([card], { ...card, membership_years: [2025] }, "2026").length, 0)
  assert.equal(rows.reconcileMembership([], { id: "z", membership_years: [] }, "all").length, 1)
})

test("cache: a forced refresh does not join the older request in flight", async () => {
  const { createListCache } = await load("lib/admin-next/list-cache.js")
  const cache = createListCache()
  const key = "u|participants|e1"
  const before = gate()
  const after = gate()
  const first = cache.load(key, before.fetcher, { owner: "u" })
  const forced = cache.load(key, after.fetcher, { owner: "u", force: true })
  assert.equal(after.fetcher.calls, 1)
  before.resolve([{ id: "p1", sent: false }])
  await tick()
  assert.equal(cache.get(key).data, null) // the older answer is dropped
  after.resolve([{ id: "p1", sent: true }])
  const [a, b] = await Promise.all([first, forced])
  assert.deepEqual(b.data, [{ id: "p1", sent: true }])
  assert.equal(b.status, "fresh")
  assert.equal(a, b)
})

test("cache: outdated data keeps its notice during retry, revisit and invalidate", async () => {
  const { createListCache, listView } = await load("lib/admin-next/list-cache.js")
  const cache = createListCache()
  const key = "u|participants|e1"
  await cache.load(key, async () => [{ id: "p1" }], { owner: "u" })
  await cache.load(key, async () => { throw new Error("giu") }, { owner: "u" })
  assert.equal(listView(cache.get(key)).failed, true)
  cache.invalidate("u|participants|")
  assert.equal(listView(cache.get(key)).failed, true)
  const g = gate()
  const retry = cache.load(key, g.fetcher, { owner: "u", force: true })
  const during = listView(cache.get(key))
  assert.deepEqual([during.failed, during.refreshing, during.fresh], [true, true, false])
  g.resolve([{ id: "p1" }])
  await retry
  assert.equal(listView(cache.get(key)).failed, false)
})
