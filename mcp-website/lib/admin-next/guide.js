// Event guide: ordered sections shown to people with a ticket.
export const SECTION_TYPES = [
  { value: "text", label: "Testo" },
  { value: "how_to_reach", label: "Come arrivare" },
  { value: "info", label: "Info" },
  { value: "warning", label: "Avviso" },
  { value: "checklist", label: "Checklist" },
]

export function newSection(order, id) {
  return { id, type: "text", title: "", content: "", order, visible: true }
}

const renumber = (list) => list.map((s, i) => ({ ...s, order: i }))

export const sortSections = (list) => renumber([...(list || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)))

export function moveSection(list, from, to) {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list
  const next = [...list]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return renumber(next)
}

export function updateSection(list, index, patch) {
  return list.map((s, i) => (i === index ? { ...s, ...patch } : s))
}

export function removeSection(list, index) {
  return renumber(list.filter((_, i) => i !== index))
}

// A section needs a title or some content; empty ones are reported, not silently dropped.
export function emptySections(list) {
  return list.map((s, i) => (!String(s.title ?? "").trim() && !String(s.content ?? "").trim() ? i + 1 : null)).filter(Boolean)
}
