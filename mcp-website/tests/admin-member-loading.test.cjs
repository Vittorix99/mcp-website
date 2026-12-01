const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const Module = require("node:module")
const swc = require("next/dist/build/swc")

const filename = path.resolve(__dirname, "..", "hooks/useAdminMemberships.js")

const settle = () => new Promise((resolve) => setImmediate(resolve))

// Runs the real hook with a minimal React: render() reads the current state.
async function mountHook() {
  await swc.loadBindings()
  const compiled = swc.transformSync(fs.readFileSync(filename, "utf8"), {
    filename,
    jsc: { parser: { syntax: "ecmascript" } },
    module: { type: "commonjs" },
  }).code

  const slots = []
  let cursor = 0
  const slot = (create) => {
    const index = cursor++
    if (!(index in slots)) slots[index] = create()
    return slots[index]
  }
  const react = {
    useState: (initial) => {
      const state = slot(() => ({ value: typeof initial === "function" ? initial() : initial }))
      return [state.value, (next) => {
        state.value = typeof next === "function" ? next(state.value) : next
      }]
    },
    useRef: (initial) => slot(() => ({ current: initial })),
    useCallback: (callback) => callback,
    useEffect: () => {},
  }

  const calls = []
  const request = (name) => (id) => new Promise((resolve, reject) => {
    calls.push({ name, id, resolve, reject })
  })
  const services = {
    getMembershipById: request("base"),
    getMembershipPurchases: request("purchases"),
    getMembershipEvents: request("events"),
  }
  const errors = []

  const hookModule = new Module(filename, module)
  hookModule.filename = filename
  hookModule.require = (specifier) => {
    if (specifier === "react") return react
    if (specifier === "@/services/admin/memberships") return services
    if (specifier.startsWith("@/")) return { useError: () => ({ setError: (error) => errors.push(error) }) }
    return require(specifier)
  }
  hookModule._compile(compiled, filename)

  const render = () => {
    cursor = 0
    return hookModule.exports.useAdminMemberships({ autoLoadList: false })
  }
  const call = (name, id) => calls.find((item) => item.name === name && item.id === id)
  return { render, calls, call, errors }
}

test("the member page requests base data, purchases and events together", async () => {
  const { render, calls } = await mountHook()

  render().loadOne("m1")

  assert.deepEqual(calls.map(({ name, id }) => [name, id]).sort(), [
    ["base", "m1"], ["events", "m1"], ["purchases", "m1"],
  ])
})

test("base data is shown first, purchases and events follow", async () => {
  const { render, call } = await mountHook()
  const done = render().loadOne("m1")

  call("base", "m1").resolve({ id: "m1", name: "Synthetic" })
  await settle()

  let state = render()
  assert.deepEqual(state.selected, { id: "m1", name: "Synthetic", purchases: [], events: [] })
  assert.equal(state.loading, false)
  assert.equal(state.extrasLoading, true)

  call("purchases", "m1").resolve([{ id: "p1" }])
  call("events", "m1").resolve([{ id: "e1" }])
  await done

  state = render()
  assert.deepEqual(state.selected.purchases, [{ id: "p1" }])
  assert.deepEqual(state.selected.events, [{ id: "e1" }])
  assert.equal(state.extrasLoading, false)
})

test("early purchases and events wait for the base data", async () => {
  const { render, call } = await mountHook()
  const done = render().loadOne("m1")

  call("purchases", "m1").resolve([{ id: "p1" }])
  call("events", "m1").resolve({ error: "Synthetic" })
  await settle()
  assert.equal(render().selected, null)

  call("base", "m1").resolve({ id: "m1" })
  await done

  assert.deepEqual(render().selected, { id: "m1", purchases: [{ id: "p1" }], events: [] })
})

for (const [label, fail] of [
  ["returns an error", (base) => base.resolve({ error: "Synthetic base failure" })],
  ["rejects", (base) => base.reject(new Error("Synthetic base failure"))],
]) {
  test(`no member is shown when the base request ${label}, even if the others fail too`, async (t) => {
    t.mock.method(console, "error", () => {})
    const { render, call, errors } = await mountHook()
    const done = render().loadOne("m1")

    call("purchases", "m1").reject(new Error("Synthetic extras failure"))
    await settle()
    fail(call("base", "m1"))
    call("events", "m1").resolve([])
    await done
    await settle()

    const state = render()
    assert.equal(state.selected, null)
    assert.equal(state.loading, false)
    assert.equal(state.extrasLoading, false)
    assert.equal(errors.length, 1)
  })
}

test("a slower previous member never overwrites the current one", async () => {
  const { render, call } = await mountHook()
  const first = render().loadOne("m1")
  const second = render().loadOne("m2")

  for (const [id, done] of [["m2", second], ["m1", first]]) {
    call("base", id).resolve({ id })
    call("purchases", id).resolve([{ id: `purchase-${id}` }])
    call("events", id).resolve([])
    await done
  }

  assert.deepEqual(render().selected, { id: "m2", purchases: [{ id: "purchase-m2" }], events: [] })
})

test("late purchases of a previous member never reach the current one", async () => {
  const { render, call } = await mountHook()
  const first = render().loadOne("m1")
  call("base", "m1").resolve({ id: "m1" })
  await settle()

  const second = render().loadOne("m2")
  call("base", "m2").resolve({ id: "m2" })
  call("purchases", "m2").resolve([{ id: "purchase-m2" }])
  call("events", "m2").resolve([])
  await second

  call("purchases", "m1").resolve([{ id: "purchase-m1" }])
  call("events", "m1").resolve([{ id: "event-m1" }])
  await first

  assert.deepEqual(render().selected, { id: "m2", purchases: [{ id: "purchase-m2" }], events: [] })
})
