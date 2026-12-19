// Loads one ES module of the app for node --test (its relative imports included).
const fs = require("node:fs")
const path = require("node:path")
const Module = require("node:module")
const swc = require("next/dist/build/swc")

const root = path.resolve(__dirname, "..")

module.exports = async function load(relativePath) {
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
