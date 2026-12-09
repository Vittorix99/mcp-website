// Typed confirmation for destructive actions (e.g. type the purchase ID).
// Exact match after trimming; an empty expected value never confirms.
export function confirmationMatches(expected, typed) {
  const want = String(expected ?? "").trim()
  if (!want) return false
  return String(typed ?? "").trim() === want
}
