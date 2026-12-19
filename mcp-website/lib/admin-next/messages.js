// Contact-form messages: time handling, search and the three numbers on top.
export function millis(ts) {
  if (!ts) return 0
  if (typeof ts.toMillis === "function") return ts.toMillis()
  if (typeof ts.seconds === "number") return ts.seconds * 1000
  const t = new Date(ts).getTime()
  return Number.isNaN(t) ? 0 : t
}

export const MESSAGE_FILTER_DEFAULTS = { query: "", answered: "all", page: 1, pageSize: 25 }

const norm = (v) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()

// One search over name, surname, email and text; `answered`: all | answered | unanswered. Newest first.
export function filterMessages(messages, filters) {
  const words = norm(filters.query).split(/\s+/).filter(Boolean)
  return (Array.isArray(messages) ? messages : [])
    .filter((m) => {
      if (filters.answered === "answered" && !m.answered) return false
      if (filters.answered === "unanswered" && m.answered) return false
      const text = norm(`${m.name ?? ""} ${m.surname ?? ""} ${m.email ?? ""} ${m.message ?? ""}`)
      return words.every((w) => text.includes(w))
    })
    .sort((a, b) => millis(b.timestamp) - millis(a.timestamp))
}

export function messageStats(messages, now = Date.now()) {
  const list = Array.isArray(messages) ? messages : []
  return {
    total: list.length,
    last24h: list.filter((m) => now - millis(m.timestamp) < 86400000).length,
    unanswered: list.filter((m) => !m.answered).length,
  }
}

export const fullName = (m) => `${m?.name ?? ""} ${m?.surname ?? ""}`.trim() || m?.email || "Senza nome"
