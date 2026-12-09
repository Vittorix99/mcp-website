// Pure helpers for the Analytics page. No React, no network.

export const ENTRANCE_SPAN_OPTIONS = [3, 4, 6, 8, 10, 12]
export const ENTRANCE_BUCKET_OPTIONS = [5, 10, 15, 30, 60]
export const DEFAULT_BUCKET_MINUTES = 30

export const TIER_ORDER = ["super_early", "early", "regular", "late"]
export const TIER_LABELS = { super_early: "Super early", early: "Early", regular: "Regular", late: "Late" }

export const FLOW_ANOMALY_LABELS = {
  missing_scan: "presenze senza scansione",
  flag_mismatch: "presenze da riallineare",
  orphan_scan: "scansioni senza registrazione",
  stale_timestamp: "orari da verificare",
}

export const ACTIVITY_LABELS = { purchase: "Acquisto", participant: "Partecipante", membership: "Tessera", message: "Messaggio" }

export function yearOptions(now = new Date()) {
  const y = now.getFullYear()
  return [y, y - 1, y - 2]
}

// "22:00", "22:0", "22" -> "22:00"; anything invalid -> "".
export function normalizeClock(value) {
  const parts = String(value ?? "").trim().split(":")
  if (parts.length < 2) return ""
  const h = Number(parts[0])
  const m = Number(parts[1])
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) return ""
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`
}

export function entranceWindowLabel(event) {
  const start = normalizeClock(event?.start_time ?? event?.startTime) || "22:00"
  const end = normalizeClock(event?.end_time ?? event?.endTime)
  return end ? `${start}–${end}` : `${start} · fine non indicata, durata predefinita 8 ore`
}

export const pct = (part, whole) => (whole > 0 ? Math.round((Number(part) / Number(whole)) * 100) : 0)

export const percentText = (value) => `${Number(value || 0).toFixed(1)}%`.replace(".", ",")

// Backend percentages arrive as numbers with a dot: show them with the Italian comma.
const plainPercent = (value) => `${Number(value ?? 0)}%`.replace(".", ",")

// Funnel: three stages scaled on the registered count, never above 100%.
export function funnelStages(funnel) {
  if (!funnel) return []
  const base = funnel.registered || funnel.ticketsSold || 0
  return [
    ["Biglietti venduti", funnel.ticketsSold],
    ["Entrati", funnel.entered],
    ["Ingressi con tessera", funnel.scanned],
  ].map(([label, value]) => ({ label, value: Number(value) || 0, pct: Math.min(100, pct(value, base)) }))
}

export function funnelFacts(funnel) {
  if (!funnel) return []
  return [
    ["Capienza massima", funnel.maxParticipants || "—"],
    ["Registrati", funnel.registered ?? funnel.ticketsSold ?? "—"],
    ["Biglietti su capienza", plainPercent(funnel.fillRatePct)],
    ["Entrati", funnel.entered ?? "—"],
    ["Tasso di presenza", plainPercent(funnel.showRatePct)],
    ["Ingressi con tessera", funnel.scanned ?? "—"],
    ["Ingressi con tessera su totale", plainPercent(funnel.scanCoveragePct)],
  ]
}

export function flowBuckets(flow) {
  return (flow?.buckets ?? []).map((b) => ({ ...b, key: b.bucketStart || b.hourLabel, label: String(b.hourLabel ?? b.bucketStart ?? "").slice(0, 5) }))
}

export function flowAnomalies(flow) {
  return Object.entries(flow?.anomalies ?? {})
    .filter(([, count]) => Number(count) > 0)
    .map(([key, count]) => `${FLOW_ANOMALY_LABELS[key] ?? key.replaceAll("_", " ")}: ${count}`)
}

// Revenue per tier in the fixed order, with average price and fee.
export function tierRows(revenue) {
  const byTier = revenue?.byTier ?? []
  const rows = TIER_ORDER.map((key) => byTier.find((t) => t.tier === key)).filter(Boolean)
  const count = rows.reduce((s, t) => s + (t.count || 0), 0)
  return {
    count,
    gross: rows.reduce((s, t) => s + (t.gross || 0), 0),
    net: rows.reduce((s, t) => s + (t.net || 0), 0),
    rows: rows.map((t) => ({
      tier: t.tier,
      label: TIER_LABELS[t.tier] ?? t.tier,
      count: t.count || 0,
      share: pct(t.count, count),
      gross: t.gross || 0,
      net: t.net || 0,
      fee: (t.gross || 0) - (t.net || 0),
      average: t.count > 0 ? (t.gross || 0) / t.count : 0,
    })),
  }
}

export function genderRows(gender) {
  if (!gender) return []
  return [
    { key: "male", label: "Maschi", count: gender.male || 0, pct: gender.malePct || 0 },
    { key: "female", label: "Femmine", count: gender.female || 0, pct: gender.femalePct || 0 },
    { key: "unknown", label: "Non indicato", count: gender.unknown || 0, pct: gender.unknownPct || 0 },
  ]
}

// Age bands with "unknown" moved to the end and renamed.
export function ageRows(bands) {
  const list = bands ?? []
  const known = list.filter((b) => b.band !== "unknown")
  const unknown = list.find((b) => b.band === "unknown")
  const total = list.reduce((s, b) => s + (b.count || 0), 0)
  const row = (b, label) => ({ band: label ?? b.band, count: b.count || 0, pct: b.pct ?? pct(b.count, total) })
  return [...known.map((b) => row(b)), ...(unknown?.count > 0 ? [row(unknown, "Non indicata")] : [])]
}

export function dominantBand(bands) {
  const known = (bands ?? []).filter((b) => b.band !== "unknown")
  if (!known.length) return null
  return known.reduce((a, b) => (b.count > a.count ? b : a)).band
}

export function genderSplitText(split) {
  const s = split ?? {}
  return `Maschi ${s.male || 0} · Femmine ${s.female || 0} · Non indicato ${s.unknown || 0}`
}

export function monthlyTrendHasData(monthly) {
  return (monthly ?? []).some((m) => Number(m.newMembers) > 0)
}
