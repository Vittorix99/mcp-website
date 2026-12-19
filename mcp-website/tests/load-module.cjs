// Loads one ES module of the app for node --test (its relative imports included).
const fs = require("node:fs")
const path = require("node:path")
const Module = require("node:module")
const swc = require("next/dist/build/swc")

const root = path.resolve(__dirname, "..")

function compile(filename) {
  const compiled = swc.transformSync(fs.readFileSync(filename, "utf8"), {
    filename,
    jsc: { parser: { syntax: "ecmascript" }, target: "es2022" },
    module: { type: "commonjs" },
  }).code
  const mod = new Module(filename, module)
  mod.filename = filename
  mod.paths = Module._nodeModulePaths(path.dirname(filename))
  mod.require = (id) => (id.startsWith(".") ? compile(path.join(path.dirname(filename), `${id}.js`)) : require(id))
  mod._compile(compiled, filename)
  return mod.exports
}

module.exports = async function load(relativePath) {
  await swc.loadBindings()
  return compile(path.join(root, relativePath))
}
