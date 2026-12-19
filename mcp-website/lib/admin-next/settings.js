// Site settings: the server sends a map or a list of { key, value }; values keep their type.
export function normalizeSettings(payload) {
  if (Array.isArray(payload?.settings)) {
    return Object.fromEntries(payload.settings.filter((s) => s?.key).map((s) => [s.key, s.value]))
  }
  if (payload?.settings && typeof payload.settings === "object") return payload.settings
  return null
}

export function toInput(value) {
  if (value === null || value === undefined) return ""
  if (typeof value === "object") return JSON.stringify(value)
  return String(value)
}

// Text typed by the admin back to the type the setting had (the old admin saved everything as text).
export function fromInput(text, original) {
  if (typeof original === "boolean") return { value: text === true || text === "true" }
  if (typeof original === "number") {
    const n = Number(text)
    return String(text).trim() !== "" && Number.isFinite(n) ? { value: n } : { error: "Inserisci un numero" }
  }
  if (original !== null && typeof original === "object") {
    try { return { value: JSON.parse(text) } } catch { return { error: "JSON non valido" } }
  }
  return { value: text }
}
