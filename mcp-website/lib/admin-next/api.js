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
