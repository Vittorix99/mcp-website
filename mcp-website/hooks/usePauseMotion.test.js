import test from "node:test"
import assert from "node:assert/strict"
import { computePaused } from "./usePauseMotion.js"

test("computePaused is true when prefers-reduced-motion matches", () => {
  assert.equal(computePaused(true, false), true)
})
test("computePaused is true when the stored toggle is set", () => {
  assert.equal(computePaused(false, true), true)
})
test("computePaused is false when neither is set", () => {
  assert.equal(computePaused(false, false), false)
})
