// The admin services return `{ error }` instead of throwing. Screens that must not
// pretend an action worked (forms, confirmations) unwrap the result so a refusal
// keeps the dialog open and shows the server's message.
export function unwrap(res, fallback = "Operazione non riuscita. Riprova.") {
  if (res && typeof res === "object" && res.error) {
    const detail = Array.isArray(res.details) && res.details[0]?.message ? `: ${res.details[0].message}` : ""
    throw new Error(`${typeof res.error === "string" ? res.error : fallback}${detail}`)
  }
  return res
}

// A list-shaped safeFetch call never rejects: on a server error it resolves with
// `{ error, status }`, not an array. A plain `Array.isArray(res)` check can't tell
// that apart from a genuinely empty `[]`, so screens that render "nothing here"
// end up lying about a failed lookup. This turns the result into an explicit
// `failed` flag plus the items, so the caller can show a distinguishable error
// state instead of folding "failed" into "empty".
export function listOrFailed(res) {
  if (res && typeof res === "object" && !Array.isArray(res) && res.error) return { failed: true, items: [] }
  return { failed: false, items: Array.isArray(res) ? res : [] }
}
