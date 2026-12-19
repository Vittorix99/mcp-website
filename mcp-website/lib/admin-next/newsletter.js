// Newsletter (Sender) and consent helpers. Pure logic, same rules as the current admin.
export const str = (v) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "")

// Sender answers with a list, or { data: [...], meta }.
export const listOf = (res) => (Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [])

export function hasMorePages(res, page, size) {
  const meta = res?.meta
  return meta ? (meta.current_page ?? page) < (meta.last_page ?? 1) : listOf(res).length === size
}

// ---- campaigns ----
export const CAMPAIGN_STATUS = {
  draft: { label: "Bozza", tone: "off" },
  scheduled: { label: "Programmata", tone: "todo" },
  sending: { label: "In invio", tone: "info" },
  sent: { label: "Inviata", tone: "ok" },
}
export const campaignStatus = (status) => CAMPAIGN_STATUS[String(status ?? "").toLowerCase()] ?? { label: str(status) || "—", tone: "off" }

export function extractHtml(campaign) {
  const raw = campaign?.content_html ?? campaign?.content ?? ""
  if (typeof raw === "string") return raw
  return raw && typeof raw === "object" ? raw.html_content ?? raw.html ?? raw.text ?? "" : ""
}

// Stats come as { data: [], meta: { total } }.
export const statTotal = (s) => (s ? s?.meta?.total ?? s?.count ?? s?.total ?? null : null)

export const campaignFrom = (c) => (typeof c?.from === "string" ? c.from : c?.from?.name ?? "")

export const groupIds = (groups) => (Array.isArray(groups) ? groups.map((g) => (typeof g === "string" ? g : String(g?.id ?? ""))).filter(Boolean) : [])

export const EMPTY_CAMPAIGN = { title: "", subject: "", from_name: "Music Connecting People", content_html: "", groups: [] }
export const SENDER_ADDRESS = "no-reply@musiconnectingpeople.com"

export function validateCampaign(f) {
  const errors = {}
  if (!str(f.subject).trim()) errors.subject = "Inserisci l'oggetto"
  if (!str(f.from_name).trim()) errors.from_name = "Inserisci il nome del mittente"
  if (!str(f.content_html).trim()) errors.content_html = "Inserisci il contenuto HTML"
  return errors
}

export function campaignPayload(f) {
  return {
    title: f.title || undefined, subject: f.subject, from_name: f.from_name,
    from_email: SENDER_ADDRESS, reply_to: SENDER_ADDRESS, content_html: f.content_html,
    groups: f.groups?.length ? f.groups : undefined,
  }
}

// Local time typed in a datetime-local input, as ISO for the server. Must be in the future.
export function scheduleIso(localValue, now = new Date()) {
  const t = new Date(localValue)
  if (!localValue || Number.isNaN(t.getTime())) return { error: "Scegli data e ora" }
  if (t <= now) return { error: "La data deve essere nel futuro" }
  return { value: t.toISOString() }
}

// ---- subscribers ----
export const subscriberStatus = (s) => str(s?.status?.email) || str(s?.status)
export const subscriberGroups = (s) => (Array.isArray(s?.subscriber_tags) && s.subscriber_tags.length ? s.subscriber_tags : Array.isArray(s?.groups) ? s.groups : [])
export const subscriberName = (s) => [str(s?.firstname), str(s?.lastname)].filter(Boolean).join(" ")

export function matchSubscriber(s, f) {
  const has = (value, needle) => !needle.trim() || str(value).toLowerCase().includes(needle.trim().toLowerCase())
  if (!has(s.email, f.email ?? "") || !has(s.firstname, f.firstname ?? "") || !has(s.lastname, f.lastname ?? "")) return false
  return !f.status || subscriberStatus(s).toLowerCase() === f.status
}

export function subscriberPayload(f, email) {
  return {
    email, firstname: f.firstname || undefined, lastname: f.lastname || undefined,
    phone: f.phone || undefined, subscriber_status: f.subscriber_status || undefined,
  }
}

export const validateSubscriber = (f) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str(f.email).trim()) ? {} : { email: "Email non valida" })

// ---- fields / transactional ----
export const FIELD_TYPES = ["string", "number", "date", "boolean"]

export function validateTransactional(f) {
  const errors = {}
  for (const key of ["title", "subject", "from_name", "from_email", "content_html"]) if (!str(f[key]).trim()) errors[key] = "Obbligatorio"
  if (!errors.from_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str(f.from_email).trim())) errors.from_email = "Email non valida"
  return errors
}

export function parseVariables(text) {
  if (!str(text).trim()) return { value: undefined }
  try {
    const value = JSON.parse(text)
    return value && typeof value === "object" && !Array.isArray(value) ? { value } : { error: "Le variabili devono essere un oggetto JSON" }
  } catch { return { error: "JSON non valido" } }
}

// ---- consents and signups ----
export const isActiveRow = (r) => r?.active !== false

export function resolveEventTitle(row, titles = {}) {
  return str(row?.event_title) || str(row?.event_name) || str(row?.title) || titles[str(row?.event_id)] || str(row?.event_id) || "—"
}

export function filterConsents(rows, { query = "", eventId = "" }, titles = {}) {
  const q = query.trim().toLowerCase()
  return rows.filter((r) => {
    if (eventId && str(r.event_id) !== eventId) return false
    if (!q) return true
    return [r.email, r.name, r.surname, resolveEventTitle(r, titles)].some((v) => str(v).toLowerCase().includes(q))
  })
}

export const filterSignups = (rows, query = "") => rows.filter((r) => str(r.email).toLowerCase().includes(query.trim().toLowerCase()))

export function consentEventOptions(consents, titles = {}) {
  const byId = new Map()
  for (const row of consents) {
    const id = str(row?.event_id)
    if (id && !byId.has(id)) byId.set(id, resolveEventTitle(row, titles))
  }
  return [...byId].map(([id, title]) => ({ id, title }))
}

// The optional overrides of the event template. An empty field stays out, so the template's
// own default applies.
export function templateOverrides(fields) {
  return Object.fromEntries(
    ["ctaUrl", "imageUrl", "logoUrl", "unsubscribeUrl"]
      .map((key) => [key, String(fields?.[key] ?? "").trim()])
      .filter(([, value]) => value),
  )
}

// Custom field values of one subscriber, as [name, value] pairs.
export function subscriberFields(subscriber) {
  const fields = subscriber?.fields
  if (!fields || typeof fields !== "object") return []
  const text = (v) => (v == null || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v))
  return Array.isArray(fields)
    ? fields.map((f, i) => [f?.title ?? f?.name ?? String(i + 1), text(f?.value)])
    : Object.entries(fields).map(([key, value]) => [key, text(value)])
}
