// Navigation model of the new admin. Pure data and helpers, no React.
export const ADMIN_NEXT_BASE = "/admin-next"

export const navItems = [
  { key: "serata", label: "Serata", href: ADMIN_NEXT_BASE, desktop: true, mobile: true },
  { key: "eventi", label: "Eventi", href: `${ADMIN_NEXT_BASE}/events`, desktop: true, mobile: false },
  { key: "partecipanti", label: "Partecipanti", mobileLabel: "Persone", href: `${ADMIN_NEXT_BASE}/participants`, desktop: true, mobile: true },
  { key: "cerca", label: "Cerca", href: `${ADMIN_NEXT_BASE}/search`, desktop: true, mobile: true },
  { key: "acquisti", label: "Acquisti", href: `${ADMIN_NEXT_BASE}/purchases`, desktop: true, mobile: true },
  { key: "tessere", label: "Tessere", href: `${ADMIN_NEXT_BASE}/memberships`, desktop: true, mobile: false },
  { key: "messaggi", label: "Messaggi", href: `${ADMIN_NEXT_BASE}/messages`, desktop: true, mobile: false },
  { key: "analytics", label: "Analytics", href: `${ADMIN_NEXT_BASE}/more/analytics`, desktop: true, mobile: false },
  { key: "altro", label: "Altro", href: `${ADMIN_NEXT_BASE}/more`, desktop: true, mobile: true },
]

// On a phone, Eventi, Tessere, Messaggi and Analytics live inside "Altro".
const MOBILE_UNDER_MORE = new Set(["eventi", "tessere", "messaggi", "analytics"])

export const moreSections = [
  { key: "ordini", label: "Ordini", href: `${ADMIN_NEXT_BASE}/more/orders` },
  { key: "newsletter", label: "Newsletter", href: `${ADMIN_NEXT_BASE}/more/newsletter` },
  { key: "foto", label: "Foto", href: `${ADMIN_NEXT_BASE}/more/photos` },
  { key: "radio", label: "Radio", href: `${ADMIN_NEXT_BASE}/more/radio` },
  { key: "impostazioni", label: "Impostazioni", href: `${ADMIN_NEXT_BASE}/more/settings` },
]

export function visibleItems(mode) {
  return navItems.filter((item) => (mode === "mobile" ? item.mobile : item.desktop))
}

function matches(item, pathname) {
  if (item.key === "serata") return pathname === ADMIN_NEXT_BASE
  return pathname === item.href || pathname.startsWith(`${item.href}/`)
}

export function isActive(item, pathname, mode = "desktop") {
  if (!pathname) return false
  if (mode === "mobile" && item.key === "altro") {
    if (matches(item, pathname)) return true
    return navItems.some((other) => MOBILE_UNDER_MORE.has(other.key) && matches(other, pathname))
  }
  if (mode === "mobile" && MOBILE_UNDER_MORE.has(item.key)) return false
  // Analytics lives under /more but has its own entry on the desktop menu.
  if (item.key === "altro" && navItems.some((other) => other.key === "analytics" && matches(other, pathname))) return false
  return matches(item, pathname)
}
