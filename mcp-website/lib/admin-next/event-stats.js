// Per-event figures, same rules as the "Statistiche" tab and the event header of the current admin.
import { createdMillis, normalizeGender, paymentMethodOf } from "./participants"

const NON_PAYPAL = new Set(["private_paypal", "iban", "cash"])
export const AGE_BUCKETS = [["18–20", 18, 20], ["21–25", 21, 25], ["26–30", 26, 30], ["31+", 31, 200]]

const amount = (p) => {
  const n = Number.parseFloat(p?.price)
  return Number.isNaN(n) ? 0 : n
}
const sum = (list) => list.reduce((s, p) => s + amount(p), 0)

// Age from the `age` field, else from a DD-MM-YYYY or YYYY-MM-DD birthdate.
export function ageOf(p, now = new Date()) {
  const age = Number.parseInt(p?.age, 10)
  if (age > 0 && age < 120) return age
  const s = String(p?.birthdate ?? "").trim().replace(/[./]/g, "-")
  const dmy = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(s)
  const ymd = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s)
  if (!dmy && !ymd) return null
  const [y, m, d] = dmy ? [+dmy[3], +dmy[2], +dmy[1]] : [+ymd[1], +ymd[2], +ymd[3]]
  let years = now.getFullYear() - y
  if (now.getMonth() < m - 1 || (now.getMonth() === m - 1 && now.getDate() < d)) years--
  return years >= 0 && years < 120 ? years : null
}

export function eventStats(participants, now = new Date()) {
  const list = participants || []
  const discounted = list.filter((p) => p.discountCodeId || p.discount_code_id)
  const gender = { male: 0, female: 0, nd: 0 }
  const ages = AGE_BUCKETS.map(([label]) => ({ label, male: 0, female: 0, nd: 0, total: 0 }))
  for (const p of list) {
    const g = normalizeGender(p.gender)
    gender[g] += 1
    const age = ageOf(p, now)
    const i = age == null ? -1 : AGE_BUCKETS.findIndex(([, from, to]) => age >= from && age <= to)
    if (i >= 0) { ages[i][g] += 1; ages[i].total += 1 }
  }
  return {
    total: list.length,
    last24h: list.filter((p) => createdMillis(p) >= now.getTime() - 86400000).length,
    collected: sum(list),
    nonPaypal: sum(list.filter((p) => NON_PAYPAL.has(paymentMethodOf(p)))),
    omaggi: list.filter((p) => Number.parseFloat(p.price) === 0).length,
    discounted: discounted.length,
    discountedAmount: sum(discounted),
    gender,
    ages,
    aged: ages.reduce((s, a) => s + a.total, 0),
  }
}

export function discountSummary(codes, purchases, eventId) {
  return {
    active: codes.filter((c) => Boolean(c.isActive ?? c.is_active)).length,
    used: codes.reduce((s, c) => s + Number(c.usedCount ?? c.used_count ?? 0), 0),
    given: purchases
      .filter((p) => (p.ref_id || p.event_id) === eventId && (p.discountCodeId || p.discount_code_id))
      .reduce((s, p) => s + Number(p.discountAmount ?? p.discount_amount ?? 0), 0),
  }
}
