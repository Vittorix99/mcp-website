"use client"

import { Suspense, useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { DataList } from "@/components/admin-next/DataList"
import { Pager } from "@/components/admin-next/Pager"
import { StatusLabel } from "@/components/admin-next/StatusLabel"
import { EmptyState, ErrorState, LoadingList } from "@/components/admin-next/States"
import { useAdminFilters } from "@/hooks/use-admin-filters"
import { getAllEventsAdmin } from "@/services/admin/events"
import { formatEuro } from "@/lib/admin-next/format"
import { EVENT_FILTER_DEFAULTS, filterEvents, formatEventDate } from "@/lib/admin-next/events"
import { EVENT_STATUS_OPTIONS } from "@/lib/admin-next/event-form"
import { paginate } from "@/lib/admin-next/list"

const STATUS_TONE = { active: "ok", coming_soon: "info", sold_out: "todo", ended: "off" }
const statusLabel = (s) => EVENT_STATUS_OPTIONS.find((o) => o.value === s)?.label ?? s ?? "—"

function EventsScreen() {
  const router = useRouter()
  const params = useSearchParams()
  const { filters, update, reset, ready } = useAdminFilters("events", EVENT_FILTER_DEFAULTS)
  const [events, setEvents] = useState(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    setFailed(false)
    try {
      const res = await getAllEventsAdmin()
      if (res?.error) throw new Error(res.error)
      setEvents(Array.isArray(res) ? res : [])
    } catch {
      setFailed(true)
    }
  }, [])
  useEffect(() => { load() }, [load])

  // Links such as /events?event=<id> (from the evening screen) go straight to that event.
  const wanted = params.get("event")
  useEffect(() => { if (wanted) router.replace(`/admin-next/events/${wanted}`) }, [wanted, router])

  const filtered = useMemo(() => (events ? filterEvents(events, filters) : []), [events, filters])
  const page = paginate(filtered, filters.page, filters.pageSize)
  const active = filters.status !== "all" || filters.when !== "all" || filters.query.trim() !== ""

  const columns = [
    { key: "title", label: "Evento", primary: true, render: (e) => e.title || "Senza titolo" },
    { key: "status", label: "Stato", render: (e) => <StatusLabel tone={STATUS_TONE[e.status] ?? "off"}>{statusLabel(e.status)}</StatusLabel> },
    { key: "people", label: "Partecipanti", render: (e) => (e.maxParticipants ? `${e.participantsCount ?? 0} / ${e.maxParticipants}` : `${e.participantsCount ?? 0}`) },
    { key: "price", label: "Prezzo", money: true, render: (e) => (e.price == null || e.price === "" ? "—" : formatEuro(e.price)) },
  ]

  return (
    <>
      <PageHeader title="Eventi" description="Crea e modifica le serate, la guida e i codici sconto." actions={<Link className="an-btn primary" href="/admin-next/events/new">Nuovo evento</Link>} />
      <div className="an-toolbar">
        <label className="an-field grow"><span>Cerca</span><input type="search" value={filters.query} onChange={(e) => update({ query: e.target.value, page: 1 })} placeholder="Titolo o luogo" /></label>
        <label className="an-field"><span>Stato</span>
          <select value={filters.status} onChange={(e) => update({ status: e.target.value, page: 1 })}>
            <option value="all">Tutti</option>
            {EVENT_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <label className="an-field"><span>Quando</span>
          <select value={filters.when} onChange={(e) => update({ when: e.target.value, page: 1 })}>
            <option value="all">Tutti</option><option value="upcoming">Prossimi</option><option value="past">Passati</option>
          </select>
        </label>
        {active ? <button type="button" className="an-btn" onClick={reset}>Azzera filtri</button> : null}
      </div>
      {failed ? <ErrorState onRetry={load}>Gli eventi non si sono caricati.</ErrorState>
        : !events || !ready ? <LoadingList />
        : filtered.length === 0 ? <EmptyState title={active ? "Nessun evento con questi filtri" : "Nessun evento"} action={active ? <button type="button" className="an-btn" onClick={reset}>Azzera filtri</button> : <Link className="an-btn primary" href="/admin-next/events/new">Crea il primo evento</Link>} />
        : (
          <>
            <DataList caption="Eventi" columns={columns} rows={page.rows} getKey={(e) => e.id} secondary={(e) => `${formatEventDate(e)}${e.startTime ? ` · ${e.startTime}` : ""}`} onRowClick={(e) => router.push(`/admin-next/events/${e.id}`)} />
            <Pager page={page} onPage={(p) => update({ page: p })} pageSize={filters.pageSize} onPageSize={(s) => update({ pageSize: s, page: 1 })} />
          </>
        )}
    </>
  )
}

export default function EventsPage() {
  return <Suspense fallback={<LoadingList />}><EventsScreen /></Suspense>
}
