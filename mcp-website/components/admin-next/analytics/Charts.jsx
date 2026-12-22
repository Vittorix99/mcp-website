"use client"

import { Bar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { flowAnomalies, flowBuckets, tierRows } from "@/lib/admin-next/analytics"
import { formatEuro } from "@/lib/admin-next/format"
import { Box, MoneyFacts, RetentionFacts } from "@/components/admin-next/analytics/parts"

// Brand tokens, read once as plain values because SVG attributes cannot use var() in recharts props reliably.
const INK = "#11100e"
const ORANGE = "#ff5a14"
const TEAL = "#0a6a74"
const GRID = "#d6cdb8"
const TICK = { fill: "#4a453c", fontSize: 12 }
const TIP = { contentStyle: { background: "#fff", border: "2px solid #11100e", borderRadius: 0, fontSize: 13 }, labelStyle: { fontWeight: 700 } }

function Frame({ label, height = 260, children }) {
  return <div className="an-chart-frame" role="img" aria-label={label} style={{ height }}><ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer></div>
}

export function SalesBox({ read }) {
  const days = read.data?.dailySales ?? []
  const datedTotal = days.at(-1)?.cumulative ?? 0
  const total = read.data?.totalSold ?? datedTotal
  const undated = Math.max(0, total - datedTotal)
  const note = undated ? `${total} biglietti totali, ${undated} senza data`
    : days.length ? `${total} biglietti in ${days.length} giorni di vendita` : undefined
  return (
    <Box title="Vendite nel tempo" note={note} read={read} empty={days.length === 0}>
      <Frame label={`Biglietti venduti per giorno, ${total} in totale`}>
        <ComposedChart data={days} margin={{ top: 8, right: 4, left: -16, bottom: 0 }}>
          <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="day" tick={TICK} tickLine={false} axisLine={{ stroke: INK }} tickFormatter={(v) => `G${v}`} interval="preserveStartEnd" />
          <YAxis yAxisId="l" tick={TICK} tickLine={false} axisLine={false} allowDecimals={false} />
          <YAxis yAxisId="r" orientation="right" tick={TICK} tickLine={false} axisLine={false} allowDecimals={false} />
          <Tooltip {...TIP} labelFormatter={(v, p) => `Giorno ${v}${p?.[0]?.payload?.date ? ` · ${p[0].payload.date}` : ""}`} />
          <Bar yAxisId="l" dataKey="ticketsSold" name="Biglietti del giorno" fill={ORANGE} />
          <Line yAxisId="r" type="monotone" dataKey="cumulative" name="Totale" stroke={INK} strokeWidth={2} dot={false} />
        </ComposedChart>
      </Frame>
      <p className="an-chart-note"><i className="an-key" style={{ background: ORANGE }} /> biglietti del giorno · <i className="an-key" style={{ background: INK }} /> totale</p>
    </Box>
  )
}

export function FlowBox({ read }) {
  const flow = read.data
  const buckets = flowBuckets(flow)
  const anomalies = flowAnomalies(flow)
  const labels = Object.fromEntries(buckets.map((b) => [b.key, b.label]))
  return (
    <Box title="Flusso degli ingressi" read={read} empty={!flow || (buckets.length === 0 && !flow.invalidWindow)}>
      {flow ? (<>
        <p className="an-chart-note">Totale {flow.totalEntered ?? "—"} · nel periodo {flow.inWindow ?? "—"} · fuori periodo {flow.outsideWindow ?? "—"} · senza orario {flow.missingTimestamp ?? "—"}</p>
        {flow.invalidWindow ? <p className="an-err" role="alert">Data o orari dell&apos;evento da verificare: il grafico non è disponibile.</p> : (
          <Frame label={`Ingressi per fascia oraria, ${flow.inWindow ?? 0} nel periodo`}>
            <ComposedChart data={buckets} margin={{ top: 8, right: 4, left: -16, bottom: 0 }}>
              <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="key" tick={TICK} tickLine={false} axisLine={{ stroke: INK }} interval="preserveStartEnd" minTickGap={24} tickFormatter={(v) => labels[v] ?? v} />
              <YAxis yAxisId="l" tick={TICK} tickLine={false} axisLine={false} allowDecimals={false} />
              <YAxis yAxisId="r" orientation="right" tick={TICK} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip {...TIP} labelFormatter={(v) => labels[v] ?? v} />
              <Bar yAxisId="l" dataKey="count" name="Ingressi" fill={TEAL} />
              <Line yAxisId="r" type="monotone" dataKey="cumulative" name="Totale" stroke={INK} strokeWidth={2} dot={false} />
            </ComposedChart>
          </Frame>
        )}
        <p className="an-chart-note"><i className="an-key" style={{ background: TEAL }} /> ingressi nella fascia · <i className="an-key" style={{ background: INK }} /> totale</p>
        {anomalies.length ? <p className="an-note" role="status">Da verificare: {anomalies.join(" · ")}</p> : null}
      </>) : null}
    </Box>
  )
}

export function RevenueBox({ read }) {
  const t = tierRows(read.data)
  return (
    <Box title="Incassi per fascia di prezzo" read={read} empty={t.rows.length === 0}>
      <MoneyFacts revenue={read.data} />
      <Frame label="Incasso lordo e netto per fascia di prezzo" height={220}>
        <BarChart data={t.rows} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
          <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={{ stroke: INK }} />
          <YAxis tick={TICK} tickLine={false} axisLine={false} tickFormatter={(v) => formatEuro(v).replace(",00", "")} width={60} />
          <Tooltip {...TIP} formatter={(v) => formatEuro(v)} />
          <Bar dataKey="gross" name="Lordo" fill={ORANGE} />
          <Bar dataKey="net" name="Netto" fill={INK} />
        </BarChart>
      </Frame>
      <p className="an-chart-note"><i className="an-key" style={{ background: ORANGE }} /> lordo · <i className="an-key" style={{ background: INK }} /> netto</p>
    </Box>
  )
}

export function RetentionBox({ read }) {
  const r = read.data
  return (
    <Box title="Pubblico nuovo e di ritorno" read={read} empty={!r}>
      {r ? (<>
        <RetentionFacts data={r} />
        <Frame label="Partecipanti per categoria di ritorno" height={Math.max(120, (r.breakdown?.length ?? 1) * 44)}>
          <BarChart data={r.breakdown} layout="vertical" margin={{ top: 0, right: 24, left: 0, bottom: 0 }}>
            <CartesianGrid stroke={GRID} strokeDasharray="3 3" horizontal={false} />
            <XAxis type="number" tick={TICK} tickLine={false} axisLine={{ stroke: INK }} allowDecimals={false} />
            <YAxis dataKey="category" type="category" tick={TICK} width={120} axisLine={false} tickLine={false} />
            <Tooltip {...TIP} formatter={(v, _n, p) => [`${v} (${p.payload.pct}%)`, "Persone"]} />
            <Bar dataKey="count" name="Persone" fill={TEAL} />
          </BarChart>
        </Frame>
      </>) : null}
    </Box>
  )
}

export function TrendBox({ read, year }) {
  const monthly = read.data?.monthly ?? []
  const has = monthly.some((m) => Number(m.newMembers) > 0)
  return (
    <Box title={`Nuove tessere per mese · ${year}`} read={read} empty={!has} emptyText="Nessuna nuova tessera in questo anno.">
      <Frame label={`Nuove tessere per mese nel ${year}, ${read.data?.totalYear ?? 0} in totale`} height={240}>
        <BarChart data={monthly} margin={{ top: 8, right: 4, left: -16, bottom: 0 }}>
          <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={{ stroke: INK }} />
          <YAxis tick={TICK} tickLine={false} axisLine={false} allowDecimals={false} />
          <Tooltip {...TIP} />
          <Bar dataKey="newMembers" name="Nuove tessere" fill={ORANGE} />
        </BarChart>
      </Frame>
    </Box>
  )
}
