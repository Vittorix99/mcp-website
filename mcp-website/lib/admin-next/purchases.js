import { isCompletedPurchase } from "../purchase-statistics.cjs"
import { matchesQuery } from "./list"
import { PURCHASE_STATUSES } from "./purchase-status"

export const PURCHASE_FILTER_DEFAULTS = {
  query: "", event: "all", status: "all", from: "", to: "", sort: "desc", page: 1, pageSize: 25,
}

export const SEARCH_FIELDS = ["full", "payer_email", "id", "transaction_id", "order_id", "ref_id"]

const money = (value) => {
  const n = parseFloat(value || "0")
  return Number.isFinite(n) ? n : 0
}

export const purchaseTime = (p) => {
  const t = Date.parse(p?.timestamp)
  return Number.isFinite(t) ? t : 0
}

// "YYYY-MM-DD" (date input) to the start or end of that local day.
function dayBound(value, end) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "")
  if (!m) return null
  const [, y, mo, d] = m.map(Number)
  return end ? new Date(y, mo - 1, d, 23, 59, 59, 999).getTime() : new Date(y, mo - 1, d).getTime()
}

// One search box for name, email and IDs (purchase, transaction, order, event).
// Status: all | valid (completed and captured) | invalid | one of the seven real states.
export function filterPurchases(list, f) {
  const from = dayBound(f.from, false)
  const to = dayBound(f.to, true)
  return (list || [])
    .filter((p) => {
      if (!matchesQuery({ ...p, full: `${p.payer_name ?? ""} ${p.payer_surname ?? ""}` }, f.query, SEARCH_FIELDS)) return false
      if (f.event !== "all" && p.ref_id !== f.event) return false
      const status = String(p.status ?? "").toUpperCase()
      if (f.status === "valid" && !isCompletedPurchase(p)) return false
      if (f.status === "invalid" && !isInvalid(p)) return false
      if (PURCHASE_STATUSES.includes(f.status) && status !== f.status) return false
      const t = purchaseTime(p)
      if (from !== null && t < from) return false
      if (to !== null && t > to) return false
      return true
    })
    .sort((a, b) => (f.sort === "asc" ? 1 : -1) * (purchaseTime(a) - purchaseTime(b)))
}

// As in the current admin: FAILED, CANCELLED, VOIDED, REFUNDED, DECLINED, ERROR.
// A COMPLETED purchase whose capture is not completed is neither valid nor invalid.
const INVALID = new Set(PURCHASE_STATUSES.filter((s) => s !== "COMPLETED"))
export const isInvalid = (p) => INVALID.has(String(p?.status ?? "").toUpperCase())

export function totals(list) {
  const valid = (list || []).filter(isCompletedPurchase)
  const sum = (key) => Math.round(valid.reduce((s, p) => s + money(p[key]), 0) * 100) / 100
  return { gross: sum("amount_total"), fees: sum("paypal_fee"), net: sum("net_amount"), count: valid.length }
}

export const findById = (list, id) =>
  (list || []).find((p) => p.id === id || p.transaction_id === id || p.order_id === id) ?? null
