const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const Module = require("node:module")
const swc = require("next/dist/build/swc")

const root = path.resolve(__dirname, "..")

async function loadAdminService(relativePath, requests) {
  await swc.loadBindings()
  const filename = path.join(root, relativePath)
  const source = fs.readFileSync(filename, "utf8")
  const compiled = swc.transformSync(source, {
    filename,
    jsc: { parser: { syntax: "ecmascript" } },
    module: { type: "commonjs" },
  }).code
  const serviceModule = new Module(filename, module)
  serviceModule.filename = filename
  serviceModule.paths = Module._nodeModulePaths(path.dirname(filename))
  serviceModule.require = (specifier) => {
    if (specifier === "@/lib/fetch") return { safeFetch: async (...args) => {
      requests.push(args)
      return []
    } }
    if (specifier === "@/config/endpoints") return { endpoints }
    return require(specifier)
  }
  serviceModule._compile(compiled, filename)
  return serviceModule.exports
}

const endpoints = {
  admin: {
    getAllPurchases: "/admin/purchases",
    getMemberships: "/admin/memberships",
  },
}

test("getAllPurchases keeps the legacy URL unless eventId is provided", async () => {
  const requests = []
  const { getAllPurchases } = await loadAdminService("services/admin/purchases.js", requests)

  await getAllPurchases()
  await getAllPurchases("event /& 42")

  assert.deepEqual(requests, [
    ["/admin/purchases", "GET"],
    ["/admin/purchases?event_id=event%20%2F%26%2042", "GET"],
  ])
})

test("getMemberships keeps the legacy URL and encodes a requested year", async () => {
  const requests = []
  const { getMemberships } = await loadAdminService("services/admin/memberships.js", requests)

  await getMemberships()
  await getMemberships("2026/27")

  assert.deepEqual(requests, [
    ["/admin/memberships", "GET"],
    ["/admin/memberships?year=2026%2F27", "GET"],
  ])
})

test("admin event and discount detail callers compile as JSX", async () => {
  await swc.loadBindings()
  for (const relativePath of [
    "app/admin/events/[id]/content.jsx",
    "app/admin/discount-codes/[id]/page.jsx",
  ]) {
    const filename = path.join(root, relativePath)
    const source = fs.readFileSync(filename, "utf8")
    assert.doesNotThrow(() => swc.transformSync(source, {
      filename,
      jsc: {
        parser: { syntax: "ecmascript", jsx: true },
        transform: { react: { runtime: "automatic" } },
      },
      module: { type: "commonjs" },
    }), relativePath)
  }
})

test("discount detail keeps matching-code purchases with missing or conflicting event links", async () => {
  // Execute the page's actual loader/filter callbacks without mounting unrelated UI components.
  const vm = require("node:vm")
  const acorn = require("acorn")
  await swc.loadBindings()
  const filename = path.join(root, "app/admin/discount-codes/[id]/page.jsx")
  const code = swc.transformSync(fs.readFileSync(filename, "utf8"), {
    filename,
    jsc: { target: "es2022", parser: { syntax: "ecmascript", jsx: true },
      transform: { react: { runtime: "automatic" } } },
    module: { type: "commonjs" },
  }).code
  const declarations = {}
  function visit(node) {
    if (!node || typeof node !== "object") return
    if (node.type === "VariableDeclarator" && ["loadAll", "filteredPurchases"].includes(node.id?.name)) {
      declarations[node.id.name] = node.init
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit)
      else if (value && typeof value === "object") visit(value)
    }
  }
  visit(acorn.parse(code, { ecmaVersion: "latest" }))
  const rows = [
    { id: "legacy", discount_code_id: "code-1" },
    { id: "conflicting", discountCodeId: "code-1", ref_id: "other-event" },
    { id: "different-code", discount_code_id: "code-2", ref_id: "event-1" },
  ]
  const noOp = () => {}
  const sandbox = { discountCodeId: "code-1", purchases: [],
    setLoading: noOp, setCode: noOp, setMaxUses: noOp, setIsActive: noOp, setParticipants: noOp,
    _discountCodes: { getDiscountCode: async () => ({ eventId: "event-1" }) },
    _purchases: { getAllPurchases: async eventId => eventId ? rows.filter(row => row.ref_id === eventId) : rows },
    _participants: { getParticipantsByEvent: async () => [] },
    _sonner: { toast: { error: noOp } },
  }
  sandbox.setPurchases = value => { sandbox.purchases = value }
  const context = vm.createContext(sandbox)
  const callback = node => vm.runInContext(`(${code.slice(node.start, node.end)})`, context)
  await callback(declarations.loadAll)()
  const filtered = callback(declarations.filteredPurchases.arguments[0])()
  assert.deepEqual(Array.from(filtered, row => row.id), ["legacy", "conflicting"])
})
