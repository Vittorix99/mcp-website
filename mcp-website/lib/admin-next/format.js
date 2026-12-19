// Display formatting. Amounts are euros (not cents), as returned by the admin API.
const euroWhole = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0, useGrouping: "always" })
const euroCents = new Intl.NumberFormat("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" })
const NBSP = " "

export function formatEuro(value) {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value
  if (typeof n !== "number" || !Number.isFinite(n)) return "—"
  const formatter = Number.isInteger(n) ? euroWhole : euroCents
  return `${formatter.format(n)}${NBSP}€`
}

// "42 / 120": sold over capacity, with a safe ratio for the capacity bar.
export function capacityRatio(sold, capacity) {
  const s = Number(sold)
  const c = Number(capacity)
  if (!Number.isFinite(s) || !Number.isFinite(c) || c <= 0 || s < 0) return 0
  return Math.min(1, s / c)
}

const dateTime = new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
export function formatDateTime(value) {
  const t = Date.parse(value)
  return Number.isFinite(t) ? dateTime.format(new Date(t)) : "—"
}
