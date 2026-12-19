// Event form: conversion between the stored event and the form, validation, and the
// payload sent to the existing services (same conversions as useAdminEvents).
export const EVENT_STATUS_OPTIONS = [
  { value: "coming_soon", label: "In arrivo" },
  { value: "active", label: "Attivo" },
  { value: "sold_out", label: "Esaurito" },
  { value: "ended", label: "Concluso" },
]

export const PURCHASE_MODE_OPTIONS = [
  { value: "PUBLIC", label: "Pubblico" },
  { value: "ONLY_ALREADY_REGISTERED_MEMBERS", label: "Solo soci già registrati" },
  { value: "ONLY_MEMBERS", label: "Solo soci (anche nuovi)" },
  { value: "ON_REQUEST", label: "Su richiesta" },
]

export const EMPTY_EVENT = {
  title: "", locationHint: "", date: "", startTime: "", endTime: "", price: "", fee: "",
  maxParticipants: "", note: "", lineup: "", status: "active", purchaseMode: "PUBLIC",
  external_link: "", onlyFemales: false, over21Only: false, image: null,
}

// Stored "DD-MM-YYYY" to the date input's "YYYY-MM-DD" (and back).
export function toInputDate(value) {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(value ?? ""))
  return m ? `${m[3]}-${m[2]}-${m[1]}` : ""
}
export function fromInputDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ""))
  return m ? `${m[3]}-${m[2]}-${m[1]}` : ""
}

const text = (v) => (v == null ? "" : String(v))

// What the edit form of event `id` may be built from, given the result of a fetch made during
// this visit (`refresh()`). Anything but a fresh answer gives no data to build or save from.
export function visitEvent(id, res) {
  if (res?.status !== "fresh") return { id, status: "failed", event: null }
  const event = res.data?.find((e) => e.id === id) ?? null
  return { id, status: event ? "ready" : "missing", event }
}

// The fields on screen and the baseline they are compared with: always built together, so only
// what the operator touched is ever sent.
export function formState(event) {
  const original = event ? eventToForm(event) : null
  return { original, form: original ?? EMPTY_EVENT }
}

export function eventToForm(event) {
  return {
    title: text(event.title),
    locationHint: text(event.locationHint),
    date: toInputDate(event.date),
    startTime: text(event.startTime),
    endTime: text(event.endTime),
    price: text(event.price),
    fee: text(event.fee),
    maxParticipants: text(event.maxParticipants),
    note: text(event.note),
    lineup: (Array.isArray(event.lineup) ? event.lineup : []).join("\n"),
    status: event.status || "active",
    purchaseMode: String(event.purchase_mode || event.purchaseMode || "PUBLIC").replace(/[\s-]+/g, "_").toUpperCase(),
    external_link: text(event.external_link ?? event.externalLink),
    onlyFemales: Boolean(event.onlyFemales),
    over21Only: Boolean(event.over21Only),
    image: null,
  }
}

export function validateEvent(f) {
  const errors = {}
  if (!text(f.title).trim()) errors.title = "Inserisci il titolo"
  // The server refuses an empty location hint.
  if (!text(f.locationHint).trim()) errors.locationHint = "Inserisci il luogo"
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text(f.date))) errors.date = "Scegli la data"
  if (!text(f.startTime).trim()) errors.startTime = "Inserisci l'ora di inizio"
  for (const key of ["price", "fee"]) {
    if (text(f[key]).trim() !== "" && !(Number(f[key]) >= 0)) errors[key] = "Importo non valido"
  }
  const max = text(f.maxParticipants).trim()
  if (max !== "" && !(Number.isInteger(Number(max)) && Number(max) >= 0)) errors.maxParticipants = "Numero intero, zero o più"
  const link = text(f.external_link).trim()
  if (link && !/^https?:\/\/\S+$/i.test(link)) errors.external_link = "Il link deve iniziare con http:// o https://"
  return errors
}

const optionalNumber = (v) => {
  if (v === "" || v == null) return null
  const n = Number.parseFloat(v)
  return Number.isFinite(n) ? n : null
}

// Only the fields that changed are sent on edit, as today. `original` is eventToForm(event).
export function formToPayload(form, original = null) {
  const keys = original ? Object.keys(form).filter((k) => form[k] !== original[k]) : Object.keys(form)
  const out = {}
  for (const key of keys) {
    const value = form[key]
    if (key === "date") out.date = fromInputDate(value)
    else if (key === "lineup") out.lineup = text(value).split("\n").map((l) => l.trim()).filter(Boolean)
    else if (key === "price" || key === "fee") out[key] = optionalNumber(value)
    else if (key === "maxParticipants") out.maxParticipants = text(value).trim() === "" ? "" : Number(value)
    else if (key === "external_link") out.external_link = text(value).trim()
    else out[key] = value
  }
  return out
}
