import test from "node:test"
import assert from "node:assert/strict"
import { resolveHomeTheme } from "./resolveHomeTheme.js"

test("returns mix for a missing setting (success:false)", () => {
  assert.equal(resolveHomeTheme({ success: false, error: "timeout" }), "mix")
})
test("returns mix when value is null", () => {
  assert.equal(resolveHomeTheme({ success: true, data: { value: null } }), "mix")
})
test("returns mix for an unknown string value", () => {
  assert.equal(resolveHomeTheme({ success: true, data: { value: "nuits" } }), "mix")
})
test("returns mix for a non-string value", () => {
  assert.equal(resolveHomeTheme({ success: true, data: { value: 42 } }), "mix")
})
test("returns mix for null/undefined input", () => {
  assert.equal(resolveHomeTheme(null), "mix")
  assert.equal(resolveHomeTheme(undefined), "mix")
})
test("returns doel for the exact lowercase value", () => {
  assert.equal(resolveHomeTheme({ success: true, data: { value: "doel" } }), "doel")
})
test("trims and lowercases before matching", () => {
  assert.equal(resolveHomeTheme({ success: true, data: { value: " DOEL  " } }), "doel")
})
