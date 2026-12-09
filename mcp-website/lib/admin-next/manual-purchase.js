// Manual purchases and order recovery. Pure helpers, no React, no network.
//
// A manual purchase is only a record in the purchases list. It does not create
// participants, does not take a seat and does not touch PayPal. It carries a
// "MANUAL-" id and payment method "manual", and its capture status is "MANUAL"
// so that it is never counted as money received online.

export const MANUAL_PREFIX = "MANUAL-"
export const MANUAL_METHOD = "manual"
export const MANUAL_CAPTURE = "MANUAL"

export const isManualPurchase = (p) =>
  String(p?.order_id ?? "").startsWith(MANUAL_PREFIX) ||
  String(p?.transaction_id ?? "").startsWith(MANUAL_PREFIX) ||
  String(p?.payment_method ?? "").toLowerCase() === MANUAL_METHOD

// "12", "12,5", "12.50" -> "12.50". Anything else -> null. Zero is allowed (free entry).
export function parseAmount(value) {
  const raw = String(value ?? "").trim().replace(",", ".")
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(raw)) return null
  return Number(raw).toFixed(2)
}

export const EMPTY_MANUAL_PURCHASE = { payer_name: "", payer_surname: "", payer_email: "", amount: "", event_id: "", when: "" }

export function validateManualPurchase(form) {
  const errors = {}
  if (!String(form.payer_name ?? "").trim()) errors.payer_name = "Scrivi il nome"
  if (!String(form.payer_surname ?? "").trim()) errors.payer_surname = "Scrivi il cognome"
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(form.payer_email ?? "").trim())) errors.payer_email = "Email non valida"
  if (parseAmount(form.amount) === null) errors.amount = "Importo non valido (esempio: 12,50)"
  if (!form.event_id) errors.event_id = "Scegli l'evento"
  if (form.when && Number.isNaN(new Date(form.when).getTime())) errors.when = "Data non valida"
  return errors
}

// `id` is a random token from the caller, so this stays deterministic under test.
export function manualPurchasePayload(form, id, now = new Date()) {
  const when = form.when ? new Date(form.when) : now
  return {
    payer_name: form.payer_name.trim(),
    payer_surname: form.payer_surname.trim(),
    payer_email: form.payer_email.trim().toLowerCase(),
    amount_total: parseAmount(form.amount),
    currency: "EUR",
    order_id: `${MANUAL_PREFIX}${id}`,
    transaction_id: `${MANUAL_PREFIX}${id}`,
    timestamp: when.toISOString(),
    type: "event",
    status: "COMPLETED",
    capture_status: MANUAL_CAPTURE,
    payment_method: MANUAL_METHOD,
    event_id: form.event_id,
    ref_id: form.event_id,
    event_purchase_type: "PUBLIC",
    participants_count: 0,
  }
}

// PayPal order ids are letters and digits (17 characters); accept 8 to 64 to stay tolerant.
export function validateOrderId(value) {
  const id = String(value ?? "").trim()
  if (!id) return "Scrivi l'ID dell'ordine PayPal"
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) return "L'ID dell'ordine non sembra valido: solo lettere e numeri, senza spazi"
  return ""
}
