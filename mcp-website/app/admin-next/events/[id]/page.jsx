"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { EventForm } from "@/components/admin-next/EventForm"
import { GuideEditor } from "@/components/admin-next/GuideEditor"
import { DiscountCodes } from "@/components/admin-next/DiscountCodes"
import { EventStats } from "@/components/admin-next/EventStats"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { StatusLabel } from "@/components/admin-next/StatusLabel"
import { EmptyState, ErrorState, LoadingList, StaleNotice } from "@/components/admin-next/States"
import { deleteEvent, updateEvent } from "@/services/admin/events"
import { useAdminData, useAdminList } from "@/hooks/use-admin-list"
import { unwrap } from "@/lib/admin-next/api"
import { formatEventDate } from "@/lib/admin-next/events"
import { EVENT_STATUS_OPTIONS, visitEvent } from "@/lib/admin-next/event-form"

const TABS = [["dati", "Dati"], ["guida", "Guida"], ["sconti", "Codici sconto"], ["statistiche", "Statistiche"]]

export default function EventDetailPage() {
  const { id } = useParams()
  const router = useRouter()
  const list = useAdminList("events", "all", { auto: false })
  const failed = list.failed && !list.data?.some((e) => e.id === id)
  // Not in a stale list is not proof: the event may be new, so "not found" waits for a fresh list.
  const event = list.data ? list.data.find((e) => e.id === id) ?? (list.fresh ? null : undefined) : undefined
  const data = useAdminData()
  const load = list.refresh
  // The cached list may show the header at once, but the edit form is built only from a fetch
  // made during this visit. If a later one fails, the form stays and saving is disabled.
  const [visit, setVisit] = useState(null)
  const loadForm = useCallback(async () => {
    const next = visitEvent(id, await load())
    setVisit((prev) => (next.status === "failed" && prev?.id === id && prev.event ? { ...prev, status: "failed" } : next))
  }, [id, load])
  useEffect(() => { loadForm() }, [loadForm])
  const fetched = visit?.id === id ? visit : null
  const [tab, setTab] = useState("dati")
  const [saved, setSaved] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [guideDirty, setGuideDirty] = useState(false)

  function changeTab(next) {
    if (tab === "guida" && guideDirty && next !== "guida") {
      if (!window.confirm("Hai modifiche non salvate nella guida. Vuoi scartarle e cambiare sezione?")) return
    }
    setTab(next)
  }

  async function save(payload) {
    unwrap(await updateEvent(id, payload))
    data.eventsChanged()
    await loadForm()
    setSaved(true)
    setTimeout(() => setSaved(false), 4000)
  }

  if (failed) return <ErrorState onRetry={loadForm}>L&apos;evento non si è caricato.</ErrorState>
  if (event === undefined) return <LoadingList />
  const staleNotice = list.failed ? <StaleNotice onRetry={loadForm} busy={list.refreshing} /> : null
  if (event === null) return <EmptyState title="Evento non trovato" action={<Link className="an-btn" href="/admin-next/events">Torna agli eventi</Link>} />

  const status = EVENT_STATUS_OPTIONS.find((o) => o.value === event.status)?.label ?? event.status

  return (
    <>
      <PageHeader
        title={event.title || "Evento"}
        description={`${formatEventDate(event)}${event.startTime ? ` · ${event.startTime}` : ""} · ${status ?? "—"}`}
        back={{ href: "/admin-next/events", label: "Eventi" }}
        actions={
          <>
            <Link className="an-btn" href={`/admin-next/participants?event=${id}`}>Partecipanti ({event.participantsCount ?? 0})</Link>
            <Link className="an-btn" href={`/admin-next/entrance?event=${id}`}>Ingresso</Link>
          </>
        }
      />
      {staleNotice}
      <div className="an-seg" role="group" aria-label="Sezioni dell'evento" style={{ marginBottom: 14 }}>
        {TABS.map(([key, label]) => <button key={key} type="button" aria-pressed={tab === key} onClick={() => changeTab(key)}>{label}</button>)}
      </div>

      {tab === "dati" ? (
        <div className="an-stack">
          {fetched?.status === "failed" ? <ErrorState onRetry={loadForm}>{fetched.event ? "Non riesco a rileggere l'evento: ricarica prima di salvare di nuovo." : "Il modulo non si apre finché non riesco a leggere i dati aggiornati."}</ErrorState> : null}
          {fetched?.event ? <div className="an-box"><EventForm event={fetched.event} onSubmit={save} disabled={fetched.status !== "ready"} /></div> : fetched ? null : <LoadingList rows={4} />}
          {saved ? <p role="status" className="an-note"><StatusLabel tone="ok">Salvato</StatusLabel> Le modifiche sono attive.</p> : null}
          <div className="an-box">
            <h2 style={{ fontSize: "1rem" }}>Elimina evento</h2>
            <p>L&apos;evento sparisce dal sito. Se ha già partecipanti o acquisti, il server può rifiutare.</p>
            <div className="an-actions"><button type="button" className="an-btn danger" onClick={() => setConfirmDelete(true)}>Elimina evento</button></div>
          </div>
          <ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete} title="Eliminare l'evento?" danger confirmLabel="Elimina evento" requireText={event.title} onConfirm={async () => { unwrap(await deleteEvent(id)); data.eventsChanged(); router.push("/admin-next/events") }}>
            Stai per eliminare «{event.title}».
          </ConfirmDialog>
        </div>
      ) : null}
      {tab === "guida" ? <GuideEditor eventId={id} slug={event.slug} onDirtyChange={setGuideDirty} /> : null}
      {tab === "sconti" ? <DiscountCodes eventId={id} /> : null}
      {tab === "statistiche" ? <EventStats event={event} /> : null}
    </>
  )
}
