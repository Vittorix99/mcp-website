// Pure helpers to change one row of a cached list from a confirmed server answer.

export const normalizeParticipant = (p) => ({ ...p, isMember: !!p.membership_included })

// Oldest first, as the participants list has always been delivered to the screens.
export const sortParticipants = (list) => [...list].sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0))

export const prepareParticipants = (list) => sortParticipants((Array.isArray(list) ? list : []).map(normalizeParticipant))

export function removeRow(list, id) {
  return Array.isArray(list) ? list.filter((row) => row.id !== id) : list
}

export function patchRow(list, id, changes) {
  return Array.isArray(list) ? list.map((row) => (row.id === id ? { ...row, ...changes } : row)) : list
}

// Replaces the row with the same id, or adds it. `after` (e.g. a sort) runs on the result.
export function upsertRow(list, row, after = (x) => x) {
  const base = Array.isArray(list) ? list : []
  const next = base.some((r) => r.id === row.id) ? base.map((r) => (r.id === row.id ? row : r)) : [...base, row]
  return after(next)
}

// A membership appears in the list of a year only when that year is one of its years.
// `yearKey` is "all" for the list without a year.
export function reconcileMembership(list, row, yearKey) {
  const inYear = yearKey === "all" || (Array.isArray(row.membership_years) && row.membership_years.map(Number).includes(Number(yearKey)))
  return inYear ? upsertRow(list, row) : removeRow(list, row.id)
}
