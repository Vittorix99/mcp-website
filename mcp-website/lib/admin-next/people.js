// One search for people across tickets (participants), membership cards and purchases.
// Works on lists already loaded: typing never asks the server anything.
import { matchesQuery, normalizeText } from "./list"
import { parseEventDate } from "./events"

const digits = (v) => String(v ?? "").replace(/\D/g, "")
// Last 9 digits: the same number with and without +39.
const phoneKey = (v) => (digits(v).length >= 6 ? digits(v).slice(-9) : "")
const emailKey = (v) => String(v ?? "").trim().toLowerCase()
const nameKey = (v) => normalizeText(v).split(/\s+/).filter(Boolean).sort().join(" ")

// The events whose tickets are searched without asking: the upcoming ones and the latest `past` ones.
export function recentEvents(events, now = new Date(), past = 3) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const time = (e) => parseEventDate(e?.date)?.getTime() ?? 0
  const upcoming = (events || []).filter((e) => time(e) >= today)
  const done = (events || []).filter((e) => time(e) < today).sort((a, b) => time(b) - time(a)).slice(0, past)
  return [...upcoming, ...done]
}

function records({ tickets = [], cards = [], purchases = [] }) {
  const person = (name, surname) => `${name ?? ""} ${surname ?? ""}`.trim()
  return [
    ...tickets.flatMap(({ eventId, rows }) => (rows || []).map((row) => ({ type: "tickets", eventId, row, name: person(row.name, row.surname), email: row.email, phone: row.phone }))),
    ...(cards || []).map((row) => ({ type: "cards", row, name: person(row.name, row.surname), email: row.email, phone: row.phone })),
    ...(purchases || []).map((row) => ({ type: "purchases", row, name: person(row.payer_name, row.payer_surname), email: row.payer_email, phone: row.payer_phone })),
  ]
}

function hit(r, query) {
  if (matchesQuery(r, query, ["name", "email"])) return true
  const q = digits(query)
  return q.length >= 4 && /^[\d\s+().-]+$/.test(query.trim()) && digits(r.phone).includes(q)
}

// Records are the same person only with the same name AND the same email or phone: an address or a
// number is often shared (families, the omaggio default address).
export function searchPeople(query, lists, limit = 30) {
  if (String(query ?? "").trim().length < 2) return { people: [], total: 0 }
  const all = records(lists)
  const byKey = new Map()
  const groups = new Set()
  for (const r of all) {
    const name = nameKey(r.name)
    const keys = [emailKey(r.email) && `${name}|e:${emailKey(r.email)}`, phoneKey(r.phone) && `${name}|p:${phoneKey(r.phone)}`].filter(Boolean)
    let group = keys.map((k) => byKey.get(k)).find(Boolean)
    if (!group) { group = { key: keys[0] ?? `${r.type}:${r.eventId ?? ""}:${r.row.id}`, records: [] }; groups.add(group) }
    for (const k of keys) {
      const other = byKey.get(k)
      if (other && other !== group) {
        group.records.push(...other.records)
        for (const [key, value] of byKey) if (value === other) byKey.set(key, group)
        groups.delete(other)
      }
      byKey.set(k, group)
    }
    group.records.push(r)
  }
  const found = [...groups].filter((g) => g.records.some((r) => hit(r, query)))
  const people = found.map((g) => {
    const first = (field) => g.records.map((r) => r[field]).find((v) => String(v ?? "").trim()) ?? ""
    const of = (type) => g.records.filter((r) => r.type === type)
    return { key: g.key, name: first("name"), email: first("email"), phone: first("phone"), tickets: of("tickets"), cards: of("cards"), purchases: of("purchases") }
  }).sort((a, b) => a.name.localeCompare(b.name, "it"))
  return { people: people.slice(0, limit), total: people.length }
}
