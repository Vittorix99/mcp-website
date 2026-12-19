"use client"

import { Suspense, useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { EventPicker } from "@/components/admin-next/EventPicker"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { ErrorState, LoadingList } from "@/components/admin-next/States"
import { AgeBox, Box, FunnelBox, GenderBox, TiersBox, useRead } from "@/components/admin-next/analytics/parts"
import { FlowBox, RetentionBox, RevenueBox, SalesBox, TrendBox } from "@/components/admin-next/analytics/Charts"
import { useAdminFilters } from "@/hooks/use-admin-filters"
import { getAllEventsAdmin } from "@/services/admin/events"
import { getAgeDistribution, getAnalyticsGlobalSnapshot, getAudienceRetention, getDashboardSnapshot, getEntranceFlow, getEventFunnel, getGenderDistribution, getMembershipTrend, getRevenueBreakdown, getSalesOverTime, rebuildAnalytics } from "@/services/admin/stats"
import { listOrFailed, unwrap } from "@/lib/admin-next/api"
import { ACTIVITY_LABELS, DEFAULT_BUCKET_MINUTES, ENTRANCE_BUCKET_OPTIONS, ENTRANCE_SPAN_OPTIONS, ageRows, dominantBand, entranceWindowLabel, genderSplitText, percentText, yearOptions } from "@/lib/admin-next/analytics"
import { pickCurrentEvent } from "@/lib/admin-next/events"
import { formatDateTime, formatEuro } from "@/lib/admin-next/format"

const VIEWS = [["riepilogo", "Riepilogo"], ["evento", "Per evento"], ["tessere", "Tessere"]]
const DEFAULTS = { eventId: "", bucket: DEFAULT_BUCKET_MINUTES, year: new Date().getFullYear() }
const euroOrLate = (v) => (v == null ? "Da ricalcolare" : formatEuro(v))

function Figures({ items }) {
  return <dl className="an-figures">{items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
}

function Summary({ refreshKey, onRebuild }) {
  const snap = useRead(() => getDashboardSnapshot(), [true, refreshKey])
  const k = snap.data?.kpis ?? {}
  const g = snap.data?.global_cards ?? {}
  const upcoming = snap.data?.upcoming_events ?? []
  const recent = snap.data?.recent_activity ?? []
  return (
    <div className="an-stack">
      <Box title="Numeri generali" read={snap} empty={!snap.data}>
        <Figures items={[
          ["Online eventi (netto)", formatEuro(k.total_revenue_net)],
          ["Incassi manuali", euroOrLate(k.manual_received)],
          ["Totale ricevuto (lordo)", euroOrLate(k.total_received)],
          ["Eventi", k.events ?? 0],
          ["Tessere attive", k.active_members ?? 0],
          ["Persone diverse", k.unique_participants ?? 0],
          ["Riempimento medio", percentText(k.avg_fill_rate)],
          ["Online del mese (netto)", formatEuro(k.this_month_revenue)],
          ["Pagamento medio", formatEuro(g.avg_unit_payment)],
          ["Omaggi", g.omaggi_total ?? 0],
          ["Fascia d'età più numerosa", g.age_band_dominant && g.age_band_dominant !== "unknown" ? g.age_band_dominant : "—"],
        ]} />
        <p className="an-chart-note">Genere: {genderSplitText(g.gender_split)}</p>
      </Box>
      <div className="an-split">
        <Box title="Prossimi eventi" read={snap} empty={upcoming.length === 0} emptyText="Nessun evento imminente.">
          <ul className="an-link-list">{upcoming.slice(0, 5).map((e) => (
            <li key={e.id}><Link href={`/admin-next/events/${e.id}`}><b>{e.title}</b><span>{e.date || "—"} · {e.start_time || "--:--"} · {e.participants || 0}/{e.max_participants || 0} · riempimento {percentText(e.fill_rate)}</span></Link></li>
          ))}</ul>
        </Box>
        <Box title="Attività recente" read={snap} empty={recent.length === 0} emptyText="Nessuna attività recente.">
          <ul className="an-link-list">{recent.slice(0, 10).map((a) => (
            <li key={`${a.type}-${a.id}`}><span><b>{ACTIVITY_LABELS[a.type] ?? "Attività"}</b> {a.subtitle || "—"}{typeof a.amount === "number" ? ` · ${formatEuro(a.amount)}` : ""}</span><span className="an-chart-note">{a.timestamp ? formatDateTime(new Date(a.timestamp)) : "—"}</span></li>
          ))}</ul>
        </Box>
      </div>
      <p className="an-chart-note">I numeri vengono da un riepilogo calcolato in anticipo. Se sembrano vecchi, <button type="button" className="an-btn quiet" onClick={onRebuild}>ricalcola i dati aggregati</button>.</p>
    </div>
  )
}

function ByEvent({ events, filters, update, refreshKey }) {
  const eventId = filters.eventId
  const event = events.find((e) => e.id === eventId)
  const span = filters.span ?? null
  const flow = useRead((id) => getEntranceFlow(id, { ...(span == null ? {} : { spanHours: span }), bucketMinutes: filters.bucket }), [eventId, span, filters.bucket, refreshKey])
  const sales = useRead(getSalesOverTime, [eventId, refreshKey])
  const retention = useRead(getAudienceRetention, [eventId, refreshKey])
  const revenue = useRead(getRevenueBreakdown, [eventId, refreshKey])
  const funnel = useRead(getEventFunnel, [eventId, refreshKey])
  const gender = useRead(getGenderDistribution, [eventId, refreshKey])
  const age = useRead(getAgeDistribution, [eventId, refreshKey])
  if (!events.length) return <Box title="Per evento" empty emptyText="Non ci sono ancora eventi." />
  return (
    <div className="an-stack">
      <div className="an-toolbar">
        <EventPicker events={events} value={eventId} onChange={(id) => update({ eventId: id, span: null })} />
        <label className="an-field"><span>Durata del flusso</span>
          <select value={span ?? "event"} onChange={(e) => update({ span: e.target.value === "event" ? null : Number(e.target.value) })}>
            <option value="event">Orari dell&apos;evento</option>
            {ENTRANCE_SPAN_OPTIONS.map((h) => <option key={h} value={h}>{h} ore</option>)}
          </select>
        </label>
        <label className="an-field"><span>Ogni quanti minuti</span>
          <select value={filters.bucket} onChange={(e) => update({ bucket: Number(e.target.value) })}>
            {ENTRANCE_BUCKET_OPTIONS.map((m) => <option key={m} value={m}>{m} minuti</option>)}
          </select>
        </label>
      </div>
      {event ? <p className="an-chart-note">Ingressi: {span == null ? entranceWindowLabel(event) : `da ${event.start_time || "22:00"} per ${span} ore`}</p> : null}
      <FunnelBox read={funnel} />
      <div className="an-split">
        <SalesBox read={sales} />
        <RevenueBox read={revenue} />
      </div>
      <FlowBox read={flow} />
      <div className="an-split">
        <TiersBox read={revenue} />
        <RetentionBox read={retention} />
      </div>
      <div className="an-split">
        <GenderBox read={gender} />
        <AgeBox read={age} />
      </div>
    </div>
  )
}

function Members({ filters, update, refreshKey }) {
  const trend = useRead(getMembershipTrend, [filters.year, refreshKey])
  const global = useRead(() => getAnalyticsGlobalSnapshot(), [true, refreshKey])
  const bands = global.data?.charts?.age_bands_distribution ?? []
  const total = bands.reduce((s, b) => s + (b.count || 0), 0)
  const dominant = dominantBand(bands)
  return (
    <div className="an-stack">
      <div className="an-seg" role="group" aria-label="Anno">
        {yearOptions().map((y) => <button key={y} type="button" aria-pressed={filters.year === y} onClick={() => update({ year: y })}>{y}</button>)}
      </div>
      {trend.data ? <Figures items={[["Nuove nell'anno", trend.data.totalYear], ["Tessere attive in totale", trend.data.totalActive]]} /> : null}
      <TrendBox read={trend} year={filters.year} />
      <AgeBox read={{ ...global, data: { bands, total, dominant } }} title="Età di tutte le persone" />
    </div>
  )
}

function Analytics() {
  const router = useRouter()
  const params = useSearchParams()
  const view = VIEWS.find(([key]) => key === params.get("vista"))?.[0] ?? "riepilogo"
  const { filters, update, ready } = useAdminFilters("analytics", DEFAULTS)
  const [events, setEvents] = useState(null)
  const [eventsFailed, setEventsFailed] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [confirm, setConfirm] = useState(false)
  const [note, setNote] = useState("")

  const loadEvents = useCallback(() => {
    setEventsFailed(false)
    getAllEventsAdmin().then((r) => {
      const { failed, items } = listOrFailed(r)
      if (failed) { setEventsFailed(true); return }
      setEvents(items)
    }).catch(() => setEventsFailed(true))
  }, [])
  useEffect(() => { loadEvents() }, [loadEvents])
  const known = useMemo(() => (events ?? []).some((e) => e.id === filters.eventId), [events, filters.eventId])
  useEffect(() => {
    if (!ready || !events || !events.length || known) return
    const latest = pickCurrentEvent(events).event ?? events[0]
    update({ eventId: latest.id })
  }, [ready, events, known, update])

  return (
    <>
      <PageHeader title="Analytics" description="Vendite, ingressi e pubblico per evento, più l'andamento delle tessere."
        back={{ href: "/admin-next/more", label: "Altro" }}
        actions={<button type="button" className="an-btn" onClick={() => setRefreshKey((k) => k + 1)}>Aggiorna</button>} />
      <div className="an-seg an-seg-scroll" role="group" aria-label="Vista" style={{ marginBottom: 14 }}>
        {VIEWS.map(([key, label]) => <button key={key} type="button" aria-pressed={view === key} onClick={() => router.replace(`/admin-next/more/analytics?vista=${key}`)}>{label}</button>)}
      </div>
      {note ? <p className="an-note" role="status">{note}</p> : null}
      {eventsFailed ? <ErrorState onRetry={loadEvents}>Gli eventi non si sono caricati.</ErrorState> : !ready || !events ? <LoadingList rows={3} /> : view === "riepilogo" ? <Summary refreshKey={refreshKey} onRebuild={() => setConfirm(true)} />
        : view === "evento" ? <ByEvent events={events} filters={filters} update={update} refreshKey={refreshKey} />
        : <Members filters={filters} update={update} refreshKey={refreshKey} />}
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Ricalcolare i dati aggregati?" confirmLabel="Ricalcola" onConfirm={async () => {
        const res = unwrap(await rebuildAnalytics("all"))
        setNote(`Ricalcolo messo in coda${res?.job_id ? ` (lavoro ${res.job_id})` : ""}. Aggiorna tra qualche minuto.`)
        setRefreshKey((k) => k + 1)
      }}>I numeri del riepilogo vengono ricostruiti da zero dai dati di eventi, acquisti e tessere. Non cambia nessun dato reale.</ConfirmDialog>
    </>
  )
}

export default function AnalyticsPage() {
  return <Suspense fallback={<LoadingList />}><Analytics /></Suspense>
}
