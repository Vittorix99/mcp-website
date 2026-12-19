// Discount codes: display, validation and CSV export (formats as in the current admin).
export const DISCOUNT_TYPES = [
  { value: "PERCENTAGE", label: "Percentuale" },
  { value: "FIXED", label: "Importo fisso" },
  { value: "FIXED_PRICE", label: "Prezzo finale" },
]

export const RESTRICTIONS = [
  { value: "none", label: "Nessuna restrizione" },
  { value: "membership", label: "Solo una tessera (ID)" },
  { value: "email", label: "Solo un'email" },
  { value: "members_only", label: "Solo socie/i (automatico)" },
]

const pick = (code, camel, snake) => code?.[camel] ?? code?.[snake]

export const isMembersOnly = (code) => Boolean(pick(code, "membersOnly", "members_only"))
// A members-only code has an internal MEMBER-… string that is never typed or shared.
export const codeLabel = (code) => (isMembersOnly(code) ? "— (automatico)" : code?.code)
export const codeTitle = (code) => (isMembersOnly(code) ? "sconto socie/i (automatico)" : code?.code)
export const restrictedTo = (code) => (isMembersOnly(code) ? "Socio attivo (automatico)"
  : pick(code, "restrictedMembershipId", "restricted_membership_id") || pick(code, "restrictedEmail", "restricted_email") || "Nessuno")
export function usageLabel(code) {
  const { used, max } = usage(code)
  return isMembersOnly(code) ? `Socio: ${used}/${max} usati` : `${used} / ${max}`
}

export function describeDiscount(code) {
  const value = Number(pick(code, "discountValue", "discount_value") ?? 0)
  const type = pick(code, "discountType", "discount_type")
  if (type === "PERCENTAGE") return `−${value}%`
  if (type === "FIXED") return `−${value} €`
  if (type === "FIXED_PRICE") return `Prezzo finale ${value} €`
  return "—"
}

export function usage(code) {
  const used = Number(pick(code, "usedCount", "used_count") ?? 0)
  const max = Number(pick(code, "maxUses", "max_uses") ?? 0)
  return { used, max, left: Math.max(0, max - used), exhausted: max > 0 && used >= max }
}

export const isActive = (code) => Boolean(pick(code, "isActive", "is_active"))

export const EMPTY_DISCOUNT = { code: "", discountType: "PERCENTAGE", discountValue: "", maxUses: "1", restriction: "none", restrictedMembershipId: "", restrictedEmail: "" }

export function validateDiscount(f) {
  const errors = {}
  // Not stricter than the backend: it is the one that rejects unusable codes.
  if (f.restriction !== "members_only" && !/^\S{2,32}$/.test(String(f.code ?? "").trim())) errors.code = "Da 2 a 32 caratteri, senza spazi"
  const value = Number(f.discountValue)
  if (!(value > 0)) errors.discountValue = "Inserisci un valore maggiore di zero"
  else if (f.discountType === "PERCENTAGE" && value > 100) errors.discountValue = "La percentuale non può superare 100"
  const max = Number(f.maxUses)
  if (!(Number.isInteger(max) && max >= 1)) errors.maxUses = "Almeno 1 utilizzo"
  if (f.restriction === "membership" && !String(f.restrictedMembershipId ?? "").trim()) errors.restrictedMembershipId = "Inserisci l'ID della tessera"
  if (f.restriction === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(f.restrictedEmail ?? "").trim())) errors.restrictedEmail = "Email non valida"
  return errors
}

export function buildDiscountPayload(f) {
  const payload = {
    discountType: f.discountType,
    discountValue: Number(f.discountValue),
    maxUses: Number.parseInt(f.maxUses, 10),
  }
  // As the old page: members-only carries no code and no other restriction.
  if (f.restriction === "members_only") return { ...payload, membersOnly: true }
  payload.code = String(f.code).trim().toUpperCase()
  if (f.restriction === "membership") payload.restrictedMembershipId = String(f.restrictedMembershipId).trim()
  if (f.restriction === "email") payload.restrictedEmail = String(f.restrictedEmail).trim().toLowerCase()
  return payload
}

export function escapeCsv(value) {
  const str = String(value ?? "")
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str
}
export const toCsv = (rows) => rows.map((row) => row.map(escapeCsv).join(",")).join("\n")
