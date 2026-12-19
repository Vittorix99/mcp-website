"use client"

import { useEffect, useState } from "react"
import { Facts } from "@/components/admin-next/DetailPanel"
import { ageRows, funnelFacts, funnelStages, genderRows, percentText, tierRows } from "@/lib/admin-next/analytics"
import { formatEuro } from "@/lib/admin-next/format"

// Loads one read. `key` falsy means "nothing to load". Errors come back as text.
export function useRead(fetcher, deps) {
  const [state, setState] = useState({ data: null, loading: false, error: "" })
  useEffect(() => {
    const [key] = deps
    if (!key) { setState({ data: null, loading: false, error: "" }); return }
    let cancelled = false
    setState((s) => ({ ...s, loading: true, error: "" }))
    Promise.resolve(fetcher(key))
      .then((res) => { if (!cancelled) setState(res?.error ? { data: null, loading: false, error: String(res.error) } : { data: res, loading: false, error: "" }) })
      .catch((e) => { if (!cancelled) setState({ data: null, loading: false, error: e?.message || "Errore di rete" }) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return state
}

// One card: title, then loading, error, empty or content.
export function Box({ title, note, read, empty, emptyText = "Nessun dato per questa scelta.", children }) {
  return (
    <section className="an-box an-chart-box" aria-busy={read?.loading || undefined}>
      <h2>{title}</h2>
      {note ? <p className="an-chart-note">{note}</p> : null}
      {read?.loading ? <span className="an-skel" style={{ height: 120 }} />
        : read?.error ? <p className="an-err" role="alert">{read.error}</p>
        : empty ? <p className="an-chart-note">{emptyText}</p>
        : children}
    </section>
  )
}

export function Meter({ label, value, share, tone }) {
  return (
    <div className="an-meter">
      <div className="an-meter-head"><span>{label}</span><b>{value}</b></div>
      <div className="an-meter-track" role="img" aria-label={`${label}: ${share}%`}><i style={{ width: `${Math.min(100, share)}%` }} data-tone={tone} /></div>
    </div>
  )
}

export function FunnelBox({ read }) {
  const f = read.data
  return (
    <Box title="Dall'acquisto all'ingresso" read={read} empty={!f}>
      {f ? (<>
        <Facts items={funnelFacts(f)} />
        {funnelStages(f).map((s) => <Meter key={s.label} label={s.label} value={s.value} share={s.pct} />)}
      </>) : null}
    </Box>
  )
}

export function GenderBox({ read }) {
  const rows = genderRows(read.data)
  const total = rows.reduce((s, r) => s + r.count, 0)
  return (
    <Box title="Genere" read={read} empty={total === 0}>
      {rows.map((r) => <Meter key={r.key} label={r.label} value={`${r.count} (${r.pct}%)`} share={r.pct} tone={r.key} />)}
    </Box>
  )
}

export function AgeBox({ read, title = "Età" }) {
  const rows = ageRows(read.data?.bands)
  return (
    <Box title={title} note={read.data?.dominant ? `Fascia più numerosa: ${read.data.dominant} · totale ${read.data.total}` : undefined} read={read} empty={!read.data || read.data.total === 0}>
      {rows.map((r) => <Meter key={r.band} label={r.band} value={`${r.count} (${r.pct}%)`} share={r.pct} tone={r.band === "Non indicata" ? "unknown" : undefined} />)}
    </Box>
  )
}

export function TiersBox({ read }) {
  const t = tierRows(read.data)
  return (
    <Box title="Biglietti per fascia di prezzo" read={read} empty={t.rows.length === 0}>
      <p className="an-chart-note">{t.count} biglietti · incassato {formatEuro(t.gross)} · netto {formatEuro(t.net)} · commissioni {formatEuro(t.gross - t.net)}</p>
      {t.rows.map((r) => (
        <div key={r.tier}>
          <Meter label={r.label} value={`${r.count} (${r.share}%)`} share={r.share} />
          <p className="an-chart-note">media {formatEuro(r.average)} a biglietto · commissioni {formatEuro(r.fee)} · lordo {formatEuro(r.gross)} · netto {formatEuro(r.net)}</p>
        </div>
      ))}
    </Box>
  )
}

export function MoneyFacts({ revenue }) {
  if (!revenue) return null
  const late = (v) => (v == null ? "Da ricalcolare" : formatEuro(v))
  return (
    <Facts items={[
      ["Online lordo", formatEuro(revenue.totalGross)],
      ["Online netto", formatEuro(revenue.totalNet)],
      ["Commissioni PayPal del sito", formatEuro(revenue.paypalFees)],
      ["Incassi manuali", late(revenue.manualReceived)],
      ["Totale ricevuto (lordo)", late(revenue.totalReceived)],
    ]} />
  )
}

export function RetentionFacts({ data }) {
  return <p className="an-chart-note">Totale {data.totalParticipants} · nuovi {data.new} · di ritorno {data.returning}</p>
}

export { percentText }
