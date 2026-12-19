// Event helpers. Admin events carry `date` as "DD-MM-YYYY" (see useAdminEvents).
export function parseEventDate(value) {
  if (typeof value !== "string") return null
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(value.trim())
  if (!m) return null
  const [, d, mo, y] = m.map(Number)
  const date = new Date(y, mo - 1, d)
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d ? date : null
}

function startOfDay(now) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate())
}

// The evening the admin opens on: the nearest upcoming event; with none, the latest past one.
export function pickCurrentEvent(events, now = new Date()) {
  const today = startOfDay(now).getTime()
  const dated = (Array.isArray(events) ? events : [])
    .map((event) => ({ event, time: parseEventDate(event?.date)?.getTime() }))
    .filter((item) => item.time !== undefined)
  const upcoming = dated.filter((i) => i.time >= today).sort((a, b) => a.time - b.time)
  if (upcoming.length) return { event: upcoming[0].event, kind: "next" }
  const past = dated.filter((i) => i.time < today).sort((a, b) => b.time - a.time)
  if (past.length) return { event: past[0].event, kind: "last" }
  return { event: null, kind: null }
}

const dayFormat = new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", month: "short", year: "numeric" })

export function formatEventDate(event) {
  const date = parseEventDate(event?.date)
  return date ? dayFormat.format(date) : "Data da definire"
}

export const EVENT_FILTER_DEFAULTS = { query: "", status: "all", when: "all", page: 1, pageSize: 25 }

// `when`: all | upcoming | past. Newest date first, undated events last.
export function filterEvents(events, filters, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const words = String(filters.query ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().split(/\s+/).filter(Boolean)
  return (Array.isArray(events) ? events : [])
    .filter((event) => {
      if (filters.status !== "all" && event.status !== filters.status) return false
      const time = parseEventDate(event.date)?.getTime()
      if (filters.when === "upcoming" && !(time >= today)) return false
      if (filters.when === "past" && !(time < today)) return false
      const text = `${event.title ?? ""} ${event.locationHint ?? ""}`.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
      return words.every((w) => text.includes(w))
    })
    .sort((a, b) => (parseEventDate(b.date)?.getTime() ?? -Infinity) - (parseEventDate(a.date)?.getTime() ?? -Infinity))
}
