// List helpers shared by every admin list: search, paging, remembered filters.
export const PAGE_SIZES = [10, 25, 50, 100]
export const DEFAULT_PAGE_SIZE = 25

export function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
}

// Every word of the query must appear in at least one of the fields.
export function matchesQuery(record, query, fields) {
  const words = normalizeText(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const haystack = fields.map((field) => normalizeText(record?.[field]))
  return words.every((word) => haystack.some((text) => text.includes(word)))
}

export function paginate(items, page = 1, pageSize = DEFAULT_PAGE_SIZE) {
  const size = PAGE_SIZES.includes(pageSize) ? pageSize : DEFAULT_PAGE_SIZE
  const total = items.length
  const pageCount = Math.max(1, Math.ceil(total / size))
  const current = Math.min(Math.max(1, Number(page) || 1), pageCount)
  const start = (current - 1) * size
  const rows = items.slice(start, start + size)
  return {
    rows,
    page: current,
    pageSize: size,
    pageCount,
    total,
    from: total === 0 ? 0 : start + 1,
    to: start + rows.length,
  }
}

const KEY_PREFIX = "admin-next:filters:"

// Filters are remembered between visits (as today in Participants, Purchases,
// Memberships and Analytics). Only keys present in `defaults` are restored, and
// storage failures (private mode, quota) never break the page.
export function loadFilters(storage, scope, defaults) {
  try {
    const raw = storage?.getItem(KEY_PREFIX + scope)
    if (!raw) return { ...defaults }
    const saved = JSON.parse(raw)
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return { ...defaults }
    const result = { ...defaults }
    for (const key of Object.keys(defaults)) {
      if (key in saved && typeof saved[key] === typeof defaults[key]) result[key] = saved[key]
    }
    return result
  } catch {
    return { ...defaults }
  }
}

export function saveFilters(storage, scope, filters) {
  try {
    storage?.setItem(KEY_PREFIX + scope, JSON.stringify(filters))
    return true
  } catch {
    return false
  }
}
