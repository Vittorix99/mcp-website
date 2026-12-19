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
  omaggi: false, ticket: "all", page: 1, pageSize: 25,
}

const yes = (flag, value) => flag === "all" || (flag === "yes" ? value : !value)

// Same filters as today (gender, location sent, member, payment, reduction) plus the
// gift tickets ("omaggi") that used to live in a separate table.
export function filterParticipants(list, f) {
  return (list || []).filter((p) => {
    if (Boolean(f.omaggi) !== isOmaggio(p)) return false
    // "Biglietti da inviare": the same rule as attention(), so omaggi and "senza invio" are out.
    if (f.ticket === "pending" && ticketState(p) !== "pending") return false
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

// Gift tickets. Same preset as the old admin "Aggiungi omaggio", default email included.
export const OMAGGIO_PRESET = {
  name: "", surname: "", email: "musiconnectingpeople.to@gmail.com", phone: "", birthdate: "01-01-2000",
  gender: "", price: 0, payment_method: "omaggio", riduzione: false, send_ticket_on_create: false,
}

// A gift costs nothing; any other method takes the fallback (usually the event price).
export const priceForMethod = (method, fallback) => (method === "omaggio" ? 0 : fallback ?? null)

// Choosing "Omaggio" sets price 0 and switches the standard ticket off. Leaving it
// restores the fallback price: the server stores any price of 0 as a gift.
export function applyPaymentMethod(form, method, fallbackPrice) {
  if (method === "omaggio") return { ...form, payment_method: method, price: 0, send_ticket_on_create: false }
  const wasGift = form.payment_method === "omaggio" && Number(form.price) === 0
  return { ...form, payment_method: method, price: wasGift ? fallbackPrice ?? "" : form.price }
}

// The row an edit form is built from: only from a list that was just read.
export const freshRow = (res, id) => (res?.status === "fresh" ? res.data?.find((p) => p.id === id) ?? null : null)

// Send confirmations: only for the event they were opened on, with that event's list just read.
export const sendAllowed = ({ openedFor, eventId, listEventId, check }) =>
  Boolean(openedFor) && check === "fresh" && openedFor === eventId && listEventId === eventId

// One omaggio email: only an explicit "Rimanda" (already sent, or uncertain outcome) may send again;
// the server refuses an uncertain delivery otherwise.
export const singleSendSkip = (sentWhenOpened, uncertain = false) => !(sentWhenOpened || uncertain)

// A network or server failure does not say whether the email left.
export const ambiguousSend = (res) => Boolean(res?.error) && (res.status === 0 || res.status >= 500)

// A gift never gets the standard ticket, whatever the checkbox held.
export const ticketOnCreate = (form) => form.payment_method !== "omaggio" && Boolean(form.send_ticket_on_create)

export const hasEmail = (p) => Boolean(String(p?.email ?? "").trim())

// How many omaggio emails one "send to everyone" produces, in the server's order:
// already sent is skipped first, an uncertain or running delivery is never repeated, a missing address fails.
export function omaggioRecipients(list) {
  const count = { send: 0, skipped: 0, noEmail: 0, uncertain: 0 }
  for (const p of list || []) {
    if (!isOmaggio(p)) continue
    const status = p.omaggio_delivery_status
    if (p.omaggio_email_sent || status === "sent") count.skipped += 1
    else if (status === "uncertain" || status === "sending") count.uncertain += 1
    else if (!hasEmail(p)) count.noEmail += 1
    else count.send += 1
  }
  return count
}

// "Invia a tutti" la posizione: the server emails everyone with an address who has not
// received it yet, gift tickets included.
export const locationRecipients = (list) => (list || []).filter((p) => !p.location_sent && hasEmail(p)).length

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
  // Linking a card: the server copies the identity from the card, so none of it is sent.
  const linking = !isLinked(original) && Boolean(edited.membership_id)
  const diff = {}
  for (const key of Object.keys(edited)) {
    if (locked.has(key) || EDIT_EXCLUDED.has(key) || (linking && LINKED_LOCKED.includes(key))) continue
    if (edited[key] !== original[key]) diff[key] = edited[key]
  }
  if (linking) diff.membership_included = true
  return diff
}

export function validateParticipant(f, { creating, leavingGift = false }) {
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
  // Editing an omaggio into a paid method: the price must be typed, not kept at 0.
  if (leavingGift && f.payment_method !== "omaggio" && (f.price === "" || f.price == null)) errors.price = "Inserisci l'importo"
  if (creating && !f.payment_method) errors.payment_method = "Scegli il metodo di pagamento"
  return errors
}

// Same normalisation as the backend (utils/events_utils.py), which looks a card up by exact value.
export const normalizeEmail = (v) => String(v ?? "").trim().toLowerCase().replaceAll(" ", "")
export const normalizePhone = (v) => String(v ?? "").trim().replaceAll(" ", "").replace(/^[A-Za-z]+/, "")

// What adding with "Includi tesseramento" does (services/events/participants_service.py):
// the card with this email, otherwise with this phone, is renewed; with no such card a new one
// is created; a member already active is refused.
export function cardOutcome(form, cards) {
  const email = normalizeEmail(form?.email)
  const phone = normalizePhone(form?.phone)
  if (!email && !phone) return { kind: "incomplete" }
  const byEmail = email ? (cards || []).find((c) => c.email === email) : null
  const card = byEmail ?? (phone ? (cards || []).find((c) => c.phone === phone) : null)
  if (!card) return { kind: "new" }
  // The server treats a missing flag as active (MembershipResponseDTO default).
  return { kind: card.subscription_valid === false ? "renew" : "active", card, by: byEmail ? "email" : "telefono" }
}
export const sameOutcome = (a, b) => a?.kind === b?.kind && a?.card?.id === b?.card?.id

// The card fields of a new participant: a chosen card is only linked, never created or renewed.
export const createMembershipFields = (form) => ({
  membership_id: form.membership_id || null,
  membership_included: !form.membership_id && Boolean(form.membership_included),
})
