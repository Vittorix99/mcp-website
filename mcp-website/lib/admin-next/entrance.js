import { matchesQuery } from "./list"

export const scanTokenKey = (eventId) => `mcp_scan_token_${eventId}`
export const buildScanUrl = (origin, token) => `${String(origin).replace(/\/$/, "")}/scan/${token}`

// The scan link is remembered in this browser (same key as today) and lasts 12 hours.
export const SCAN_TOKEN_TTL_MS = 12 * 60 * 60 * 1000

export function packScanToken(token, origin, now = Date.now()) {
  const expiresAt = new Date(now + SCAN_TOKEN_TTL_MS).toISOString()
  return { token, scan_url: buildScanUrl(origin, token), expires_at: expiresAt }
}

// Returns the saved link while it is still valid, otherwise null.
export function readScanToken(raw, now = Date.now()) {
  try {
    const saved = JSON.parse(raw)
    if (!saved?.token || !saved.scan_url) return null
    const expires = Date.parse(saved.expires_at)
    if (!Number.isFinite(expires) || expires <= now) return null
    return { token: saved.token, url: saved.scan_url, expiresAt: new Date(expires) }
  } catch {
    return null
  }
}

// People still to check in first, then by surname. Search is by name.
export function checkinList(participants, { query = "", onlyMissing = true } = {}) {
  const list = (participants || [])
    .filter((p) => matchesQuery({ ...p, full: `${p.name ?? ""} ${p.surname ?? ""}` }, query, ["full"]))
    .filter((p) => (onlyMissing ? p.entered !== true : true))
  return list.sort((a, b) => {
    if (Boolean(a.entered) !== Boolean(b.entered)) return a.entered ? 1 : -1
    return `${a.surname || ""} ${a.name || ""}`.toLowerCase().localeCompare(`${b.surname || ""} ${b.name || ""}`.toLowerCase())
  })
}

// With a card the entry goes through the manual-entry service; without one it is
// written on the participant (same two paths as today).
export const entryRoute = (p) => (p?.membershipId ? "membership" : "participant")

export const canSendLocation = (data) => Boolean(String(data?.address ?? "").trim())

export const EMPTY_LOCATION = { label: "", maps_url: "", maps_embed_url: "", address: "", message: "" }
export function normalizeLocation(data) {
  const out = { ...EMPTY_LOCATION }
  for (const key of Object.keys(out)) out[key] = String(data?.[key] ?? "")
  return out
}

// The text to send with one location email: only what was typed and differs from the saved
// message. Otherwise nothing is sent and the server uses the saved one.
export function locationMessageOverride(draft, saved) {
  const text = String(draft ?? "").trim()
  return text && text !== String(saved ?? "").trim() ? text : undefined
}

// What a verify answer says about a saved scan link. Only the server's explicit refusal makes it
// "invalid": a network or server failure says nothing, so the link is kept ("unknown").
export function scanLinkState(res) {
  if (res?.valid === true) return "valid"
  if (res?.valid === false && ["inactive", "expired", "not_found"].includes(res.reason)) return "invalid"
  return "unknown"
}

// Door counters from the event funnel (real scans), as the current admin shows them.
// null when the answer has no figures.
export function doorCounters(funnel) {
  const entered = funnel?.entered
  const total = funnel?.registered
  if (funnel?.error || entered == null || total == null) return null
  const a = funnel.anomalies || {}
  const warnings = [
    a.missing_scan > 0 && `${a.missing_scan} con flag ingresso ma senza scan (non contati)`,
    a.flag_mismatch > 0 && `${a.flag_mismatch} con scan ma flag ingresso non allineato`,
    a.orphan_scan > 0 && `${a.orphan_scan} scan senza partecipante`,
  ].filter(Boolean)
  return { entered, total, missing: Math.max(0, total - entered), warnings }
}
