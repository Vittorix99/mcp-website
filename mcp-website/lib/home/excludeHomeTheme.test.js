import test from "node:test"
import assert from "node:assert/strict"
import { excludeHomeTheme } from "./excludeHomeTheme.js"

test("excludeHomeTheme drops the home_theme key from the generic list", () => {
  const input = { home_theme: "doel", payment_blocked: false }
  assert.deepEqual(excludeHomeTheme(input), { payment_blocked: false })
})
test("excludeHomeTheme is a no-op when home_theme is absent", () => {
  assert.deepEqual(excludeHomeTheme({ payment_blocked: false }), { payment_blocked: false })
})
