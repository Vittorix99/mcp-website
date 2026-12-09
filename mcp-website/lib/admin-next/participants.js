import { matchesQuery } from "./list"

const MANUAL_METHODS = new Set(["cash", "iban", "private_paypal"])

export function paymentMethodOf(p) {
  return String(p?.payment_method ?? p?.paymentMethod ?? "").toLowerCase()
}
export const isOmaggio = (p) => paymentMethodOf(p) === "omaggio"
export const isMember = (p) => Boolean(p?.membershipId)

export function normalizeGender(value) {
  const g = String(value || "nd").toLowerCase()
  if (g === "male" || g === "maschio") return "male"
  if (g === "female" || g === "femmina") return "female"
  return "nd"
}

// createdAt may be a Firestore-like { seconds } object or an ISO string.
export function createdMillis(p) {
  const c = p?.createdAt
  if (c && typeof c === "object" && Number.isFinite(c.seconds)) return c.seconds * 1000
  const t = Date.parse(c)
  return Number.isFinite(t) ? t : 0
}

export const sortNewestFirst = (list) => [...list].sort((a, b) => createdMillis(b) - createdMillis(a))

export function splitParticipants(list) {
  const omaggi = []
  const regular = []
  for (const p of list || []) (isOmaggio(p) ? omaggi : regular).push(p)
  return { regular, omaggi }
}

export const PARTICIPANT_FILTER_DEFAULTS = {
  query: "", gender: "all", location: "all", member: "all", payment: "all", riduzione: "all",
  omaggi: false, page: 1, pageSize: 25,
}

const yes = (flag, value) => flag === "all" || (flag === "yes" ? value : !value)

// Same filters as today (gender, location sent, member, payment, reduction) plus the
// gift tickets ("omaggi") that used to live in a separate table.
export function filterParticipants(list, f) {
  return (list || []).filter((p) => {
    if (Boolean(f.omaggi) !== isOmaggio(p)) return false
    if (!matchesQuery({ ...p, full: `${p.name ?? ""} ${p.surname ?? ""}` }, f.query, ["full", "email"])) return false
    if (f.gender !== "all" && normalizeGender(p.gender) !== f.gender) return false
    if (!yes(f.location, Boolean(p.location_sent))) return false
    if (!yes(f.member, isMember(p))) return false
    if (f.payment !== "all" && paymentMethodOf(p) !== f.payment) return false
    if (!yes(f.riduzione, Boolean(p.riduzione))) return false
    return true
  })
}

// Mirrors the backend rule (domain/revenue_rules.py): cash, iban or private_paypal,
// no linked purchase, price above zero with at most two decimals.
export function manualReceived(list) {
  let cents = 0
  for (const p of list || []) {
    if (p?.purchase_id) continue
    if (!MANUAL_METHODS.has(paymentMethodOf(p))) continue
    const price = Number(p.price)
    if (!Number.isFinite(price) || price <= 0) continue
    const c = Math.round(price * 100)
    if (Math.abs(c - price * 100) > 1e-6) continue
    cents += c
  }
  return cents / 100
}

// "Da controllare": tickets not sent, always (skipping people added with
// send_ticket_on_create === false and gift tickets); location not sent, only once
// the first location has gone out.
// One rule for the badge and for the "Da controllare" count.
// sent | pending (expected, not sent yet) | skipped (added without sending, or a gift ticket)
export function ticketState(p) {
  if (p?.ticket_sent) return "sent"
  if (isOmaggio(p) || p?.send_ticket_on_create === false) return "skipped"
  return "pending"
}

export function attention(list) {
  const people = (list || []).filter((p) => !isOmaggio(p))
  const ticketsUnsent = people.filter((p) => ticketState(p) === "pending").length
  const locationStarted = people.some((p) => p.location_sent)
  const locationUnsent = locationStarted ? people.filter((p) => !p.location_sent).length : 0
  return { ticketsUnsent, locationUnsent, total: ticketsUnsent + locationUnsent }
}

export const enteredCount = (list) => (list || []).filter((p) => p?.entered === true).length

export function txtNames(list) {
  return [...(list || [])]
    .sort((a, b) => `${a.surname || ""} ${a.name || ""}`.toLowerCase().localeCompare(`${b.surname || ""} ${b.name || ""}`.toLowerCase()))
    .map((p) => `${p.name || ""} ${p.surname || ""}`.trim() || "Partecipante")
    .join("\n")
}

export const PAYMENT_OPTIONS = [
  { value: "website", label: "Sito" },
  { value: "private_paypal", label: "PayPal privato" },
  { value: "iban", label: "Bonifico" },
  { value: "cash", label: "Contanti" },
  { value: "omaggio", label: "Omaggio" },
]
export const paymentLabel = (p) => PAYMENT_OPTIONS.find((o) => o.value === paymentMethodOf(p))?.label ?? (paymentMethodOf(p) || "—")

// Birthdate is typed as DD-MM-YYYY; the mask adds the dashes.
export function maskBirthdate(value) {
  const d = String(value ?? "").replace(/\D/g, "").slice(0, 8)
  if (d.length > 4) return `${d.slice(0, 2)}-${d.slice(2, 4)}-${d.slice(4)}`
  if (d.length > 2) return `${d.slice(0, 2)}-${d.slice(2)}`
  return d
}

// Fields locked when the participant is linked to a membership card (as today).
export const LINKED_LOCKED = ["name", "surname", "email", "phone", "birthdate"]

export function isLinked(p) {
  return Boolean(p?.membership_id ?? p?.membershipId)
}

// send_ticket_on_create is only a meaningful choice when creating a participant.
// The edit form always seeds it as false, so it must never be compared on edit:
// otherwise it silently flips an unsent ticket to "skipped" on an unrelated edit.
const EDIT_EXCLUDED = new Set(["send_ticket_on_create"])

// Only the changed fields are sent on edit; locked fields are never sent for a linked person.
export function participantDiff(original, edited) {
  const locked = isLinked(original) ? new Set(LINKED_LOCKED) : new Set()
  const diff = {}
  for (const key of Object.keys(edited)) {
    if (locked.has(key) || EDIT_EXCLUDED.has(key)) continue
    if (edited[key] !== original[key]) diff[key] = edited[key]
  }
  return diff
}

export function validateParticipant(f, { creating }) {
  const errors = {}
  if (!String(f.name ?? "").trim()) errors.name = "Inserisci il nome"
  if (!String(f.surname ?? "").trim()) errors.surname = "Inserisci il cognome"
  const email = String(f.email ?? "").trim()
  if (!email) errors.email = "Inserisci l'email"
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "Email non valida"
  const bd = String(f.birthdate ?? "")
  if (bd && !/^\d{2}-\d{2}-\d{4}$/.test(bd)) errors.birthdate = "Usa il formato GG-MM-AAAA"
  else if (!bd && creating) errors.birthdate = "Serve la data di nascita: senza, il sistema la rifiuta come minorenne"
  if (f.price !== "" && f.price != null && !(Number(f.price) >= 0)) errors.price = "Importo non valido"
  if (creating && !f.payment_method) errors.payment_method = "Scegli il metodo di pagamento"
  return errors
}
