"use client"

import { Suspense, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { DataList } from "@/components/admin-next/DataList"
import { EmptyState, ErrorState, LoadingList } from "@/components/admin-next/States"
import { EventPicker } from "@/components/admin-next/EventPicker"
import { StatusLabel } from "@/components/admin-next/StatusLabel"
import { useAdminEvents } from "@/hooks/useAdminEvents"
import { useAdminParticipants } from "@/hooks/useAdminParticipants"
import { useSelectedEvent } from "@/hooks/use-selected-event"
import { getAllPurchases } from "@/services/admin/purchases"
import { capacityRatio, formatEuro } from "@/lib/admin-next/format"
import { formatEventDate } from "@/lib/admin-next/events"
import { attention, enteredCount, manualReceived, paymentLabel, sortNewestFirst, splitParticipants, ticketState } from "@/lib/admin-next/participants"
import { purchaseStatus } from "@/lib/admin-next/purchase-status"

const q = (id) => `?event=${encodeURIComponent(id)}`

function onlineNet(purchases) {
  return (Array.isArray(purchases) ? purchases : [])
    .filter((p) => purchaseStatus(p.status).key === "COMPLETED")
    .reduce((sum, p) => sum + (Number(p.net_amount) || 0), 0)
}

function SerataScreen() {
  const { events, loading } = useAdminEvents()
  const { event, kind, select } = useSelectedEvent(events)
  const { participants } = useAdminParticipants(event?.id)
  const [purchases, setPurchases] = useState(null)
  const [purchasesError, setPurchasesError] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!event?.id) return undefined
    let cancelled = false
    setPurchases(null)
    setPurchasesError(false)
    getAllPurchases(event.id)
      .then((res) => { if (!cancelled) (res?.error ? setPurchasesError(true) : setPurchases(res)) })
      .catch(() => { if (!cancelled) setPurchasesError(true) })
    return () => { cancelled = true }
  }, [event?.id, retry])

  const { regular } = useMemo(() => splitParticipants(participants), [participants])
  const todo = useMemo(() => attention(participants), [participants])
  const latest = useMemo(() => sortNewestFirst(participants).slice(0, 5), [participants])

  if (loading && !events.length) return <LoadingList rows={4} />
  if (!event) {
    return (
      <>
        <PageHeader title="Serata" />
        <EmptyState title="Nessun evento" action={<Link className="an-btn primary" href="/admin/events">Nuovo evento</Link>}>
          Non c&apos;è ancora nessun evento. Creane uno per iniziare.
        </EmptyState>
      </>
    )
  }

  const capacity = Number(event.maxParticipants ?? event.max_participants) || 0
  const sold = participants.length || Number(event.participantsCount) || 0
  const net = purchases ? onlineNet(purchases) : null
  const manual = manualReceived(participants)
  const columns = [
    { key: "name", label: "Nome", primary: true, render: (p) => `${p.name ?? ""} ${p.surname ?? ""}`.trim() || "—" },
    { key: "payment", label: "Pagamento", render: (p) => paymentLabel(p) },
    { key: "ticket", label: "Biglietto", render: (p) => <StatusLabel tone={{ sent: "ok", pending: "todo", skipped: "off" }[ticketState(p)]}>{{ sent: "Inviato", pending: "Da inviare", skipped: "Non inviato" }[ticketState(p)]}</StatusLabel> },
  ]

  return (
    <>
      <section className="an-night" aria-labelledby="an-night-title">
        <h1 id="an-night-title">{event.title}</h1>
        <p>{formatEventDate(event)}{event.startTime ? ` · ${event.startTime}` : ""}{event.location ? ` · ${event.location}` : ""}</p>
        {events.length > 1 ? <EventPicker events={events} value={event.id} onChange={select} label="Cambia evento" /> : null}

        <div className="an-nums">
          <div className="an-num">
            <span className="sub">Venduti</span>
            <strong>{sold}{capacity ? ` / ${capacity}` : ""}</strong>
            {capacity ? <div className="an-bar" role="img" aria-label={`${Math.round(capacityRatio(sold, capacity) * 100)}% della capienza`}><i style={{ width: `${capacityRatio(sold, capacity) * 100}%` }} /></div> : null}
            <span className="sub">Entrati: <b>{enteredCount(regular)}</b></span>
          </div>
          <div className="an-num">
            <span className="sub">Incasso online (netto)</span>
            <strong>{purchasesError ? "Non disponibile" : net == null ? "…" : formatEuro(net)}</strong>
            <span className="sub">Incassi manuali: <b>{formatEuro(manual)}</b></span>
          </div>
          <Link className={`an-num attention`} href={`/admin-next/participants${q(event.id)}`}>
            <span className="sub">Da controllare</span>
            <strong>{todo.total}</strong>
            <span className="sub">{todo.ticketsUnsent} biglietti da inviare{todo.locationUnsent ? ` · ${todo.locationUnsent} posizioni` : ""}</span>
            <span className="go">Apri l&apos;elenco</span>
          </Link>
        </div>

        <div className="an-quick">
          <Link className="an-btn primary" href={`/admin-next/entrance${q(event.id)}`}>Scansiona</Link>
          <Link className="an-btn" href={`/admin-next/participants${q(event.id)}&add=1`}>Aggiungi</Link>
          <Link className="an-btn" href={`/admin-next/entrance${q(event.id)}#posizione`}>Invia posizione</Link>
          <Link className="an-btn" href={`/admin-next/events${q(event.id)}`}>Modifica evento</Link>
        </div>
      </section>

      {kind === "last" ? (
        <div className="an-note" style={{ marginTop: 14 }}>
          Nessuna serata in programma: questa è l&apos;ultima. <Link href="/admin/events"><b>Nuovo evento</b></Link>
        </div>
      ) : null}
      {purchasesError ? <div style={{ marginTop: 14 }}><ErrorState title="Incasso non disponibile" onRetry={() => setRetry((n) => n + 1)}>Non sono riuscito a leggere gli acquisti.</ErrorState></div> : null}

      <section className="an-section">
        <h2>Ultimi partecipanti</h2>
        {latest.length ? <DataList caption="Ultimi partecipanti" columns={columns} rows={latest} getKey={(p) => p.id} secondary={(p) => p.email} />
          : <EmptyState title="Ancora nessun partecipante">Compariranno qui appena arrivano.</EmptyState>}
        <p style={{ marginTop: 10 }}><Link href={`/admin-next/participants${q(event.id)}`}>Tutti i partecipanti</Link></p>
      </section>
    </>
  )
}

export default function SerataPage() {
  return <Suspense fallback={<LoadingList rows={4} />}><SerataScreen /></Suspense>
}
