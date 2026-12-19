// Membership cards: validity, search/filter/sort, export rows and the edit form.
// Same rules as the current admin: a card counts as expired when it is flagged
// invalid OR its end date ("DD-MM-YYYY") has passed; "honorary" = no purchase.
export function parseEndDate(value) {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(value ?? ""))
  return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 23, 59, 59) : null
}

export function isExpired(endDate, now = new Date()) {
  const end = parseEndDate(endDate)
  return !end || end < now
}

export const isValid = (m, now = new Date()) => Boolean(m?.subscription_valid) && !isExpired(m?.end_date, now)
export const isHonorary = (m) => !m?.purchase_id

export const MEMBERSHIP_FILTER_DEFAULTS = { query: "", status: "all", notSent: false, sort: "name_asc", page: 1, pageSize: 25 }

export const SORT_OPTIONS = [
  { value: "name_asc", label: "Nome e cognome (A-Z)" },
  { value: "name_desc", label: "Nome e cognome (Z-A)" },
  { value: "date_desc", label: "Iscrizione più recente" },
  { value: "date_asc", label: "Iscrizione meno recente" },
  { value: "events_desc", label: "Più eventi" },
  { value: "events_asc", label: "Meno eventi" },
]

const norm = (v) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()

export function filterMemberships(list, filters, now = new Date()) {
  const words = norm(filters.query).split(/\s+/).filter(Boolean)
  return (Array.isArray(list) ? list : []).filter((m) => {
    const text = norm(`${m.name ?? ""} ${m.surname ?? ""} ${m.email ?? ""} ${m.phone ?? ""}`)
    if (!words.every((w) => text.includes(w))) return false
    if (filters.notSent && m.membership_sent) return false
    if (filters.status === "valid") return isValid(m, now)
    if (filters.status === "expired") return !isValid(m, now)
    if (filters.status === "honorary") return isHonorary(m)
    return true
  })
}

export function sortMemberships(list, sort) {
  const name = (m) => norm(`${m.name ?? ""} ${m.surname ?? ""}`).trim()
  const events = (m) => (m.attended_events || []).length
  const date = (m) => {
    const t = new Date(m.start_date || m.end_date || "").getTime()
    return Number.isNaN(t) ? -Infinity : t
  }
  const by = {
    name_asc: (a, b) => name(a).localeCompare(name(b)),
    name_desc: (a, b) => name(b).localeCompare(name(a)),
    date_desc: (a, b) => date(b) - date(a),
    date_asc: (a, b) => date(a) - date(b),
    events_desc: (a, b) => events(b) - events(a),
    events_asc: (a, b) => events(a) - events(b),
  }
  return [...list].sort(by[sort] ?? by.name_asc)
}

export function membershipStats(list, price, now = new Date()) {
  const total = list.length
  return {
    total,
    valid: list.filter((m) => isValid(m, now)).length,
    honorary: list.filter(isHonorary).length,
    // Estimated total: every listed card at the yearly price (as today).
    estimated: Number.isFinite(price) ? total * price : null,
  }
}

export function listExportRows(list) {
  return list.map((m) => ({
    Nome: m.name, Cognome: m.surname, Email: m.email,
    "Inviata tessera": m.membership_sent ? "Sì" : "No",
    "Valida fino a": m.end_date,
  }))
}

// The event whose date is nearest to the signup day, shown in the honorary export.
export function closestEvent(isoDate, events) {
  const target = new Date(isoDate).getTime()
  if (!isoDate || Number.isNaN(target)) return null
  let best = null
  let bestDiff = Infinity
  for (const event of events ?? []) {
    const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(event.date ?? ""))
    if (!m) continue
    const diff = Math.abs(target - new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime())
    if (diff < bestDiff) { bestDiff = diff; best = event }
  }
  return best
}

export function honoraryExportRows(list, events) {
  return list.filter(isHonorary).map((m) => {
    const ev = closestEvent(m.start_date, events)
    return {
      "Data iscrizione": m.start_date || "", Nome: m.name || "", Cognome: m.surname || "", Email: m.email || "",
      "Evento piu vicino": ev ? (ev.date ? `${ev.title} (${ev.date})` : ev.title) : "",
    }
  })
}

// ---- edit form ----
export const EMPTY_MEMBERSHIP = { name: "", surname: "", email: "", phone: "", birthdate: "", start_date: "", subscription_valid: true, send_card_on_create: false }

export function membershipToForm(m) {
  const t = new Date(m.start_date)
  return {
    name: m.name ?? "", surname: m.surname ?? "", email: m.email ?? "", phone: m.phone ?? "", birthdate: m.birthdate ?? "",
    start_date: m.start_date && !Number.isNaN(t.getTime()) ? t.toISOString().slice(0, 10) : (m.start_date ?? ""),
    subscription_valid: m.subscription_valid ?? true, send_card_on_create: false,
  }
}

export function validateMembership(f) {
  const errors = {}
  if (!String(f.name ?? "").trim()) errors.name = "Inserisci il nome"
  if (!String(f.surname ?? "").trim()) errors.surname = "Inserisci il cognome"
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(f.email ?? "").trim())) errors.email = "Email non valida"
  const bd = String(f.birthdate ?? "")
  if (bd && !/^\d{2}-\d{2}-\d{4}$/.test(bd)) errors.birthdate = "Usa il formato GG-MM-AAAA"
  return errors
}

// Edit sends only changed fields; create sends everything entered.
export function membershipPayload(form, original = null) {
  // Create accepts only the card holder's data (the server refuses start_date and subscription_valid).
  const CREATE_KEYS = ["name", "surname", "email", "phone", "birthdate", "send_card_on_create"]
  const keys = original ? Object.keys(form).filter((k) => k !== "send_card_on_create" && form[k] !== original[k]) : CREATE_KEYS
  const out = {}
  for (const key of keys) {
    if (key === "send_card_on_create") out[key] = form[key] === true
    else if (key === "start_date" && !form[key]) continue
    else out[key] = typeof form[key] === "string" ? form[key].trim() : form[key]
  }
  return out
}

// Purchases of one card: `type` "" keeps them all; newest first unless `newestFirst` is false.
export function memberPurchases(purchases, { type = "", newestFirst = true } = {}) {
  const at = (p) => Date.parse(p?.timestamp) || 0
  return (purchases || [])
    .filter((p) => !type || p.type === type)
    .sort((a, b) => (newestFirst ? at(b) - at(a) : at(a) - at(b)))
}

// Same rule as the current admin: no model id, or the error the server gives when the setting is
// missing. Any other failure says nothing about the configuration.
export function walletModelMissing(res) {
  if (res?.error) return ["internal server error", "membership_settings/current_model", "model_id"].some((t) => String(res.error).toLowerCase().includes(t))
  return !(typeof res?.model_id === "string" && res.model_id.trim())
}
