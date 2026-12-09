"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { EventForm } from "@/components/admin-next/EventForm"
import { GuideEditor } from "@/components/admin-next/GuideEditor"
import { DiscountCodes } from "@/components/admin-next/DiscountCodes"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { StatusLabel } from "@/components/admin-next/StatusLabel"
import { EmptyState, ErrorState, LoadingList } from "@/components/admin-next/States"
import { deleteEvent, getAllEventsAdmin, updateEvent } from "@/services/admin/events"
import { unwrap } from "@/lib/admin-next/api"
import { formatEventDate } from "@/lib/admin-next/events"
import { EVENT_STATUS_OPTIONS } from "@/lib/admin-next/event-form"

const TABS = [["dati", "Dati"], ["guida", "Guida"], ["sconti", "Codici sconto"]]

export default function EventDetailPage() {
  const { id } = useParams()
  const router = useRouter()
  const [event, setEvent] = useState(undefined)
  const [failed, setFailed] = useState(false)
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

  const load = useCallback(async () => {
    setFailed(false)
    try {
      const res = unwrap(await getAllEventsAdmin())
      setEvent((Array.isArray(res) ? res : []).find((e) => e.id === id) ?? null)
    } catch {
      setFailed(true)
    }
  }, [id])
  useEffect(() => { load() }, [load])

  async function save(payload) {
    unwrap(await updateEvent(id, payload))
    await load()
    setSaved(true)
    setTimeout(() => setSaved(false), 4000)
  }

  if (failed) return <ErrorState onRetry={load}>L&apos;evento non si è caricato.</ErrorState>
  if (event === undefined) return <LoadingList />
  if (event === null) return <EmptyState title="Evento non trovato" action={<Link className="an-btn" href="/admin-next/events">Torna agli eventi</Link>} />

  const status = EVENT_STATUS_OPTIONS.find((o) => o.value === event.status)?.label ?? event.status

  return (
    <>
      <PageHeader
        title={event.title || "Evento"}
        description={`${formatEventDate(event)}${event.startTime ? ` · ${event.startTime}` : ""} · ${status ?? "—"}`}
        actions={
          <>
            <Link className="an-btn" href={`/admin-next/participants?event=${id}`}>Partecipanti ({event.participantsCount ?? 0})</Link>
            <Link className="an-btn" href={`/admin-next/entrance?event=${id}`}>Ingresso</Link>
            <Link className="an-btn" href="/admin-next/events">Tutti gli eventi</Link>
          </>
        }
      />
      <div className="an-seg" role="group" aria-label="Sezioni dell'evento" style={{ marginBottom: 14 }}>
        {TABS.map(([key, label]) => <button key={key} type="button" aria-pressed={tab === key} onClick={() => changeTab(key)}>{label}</button>)}
      </div>

      {tab === "dati" ? (
        <div className="an-stack">
          <div className="an-box"><EventForm event={event} onSubmit={save} /></div>
          {saved ? <p role="status" className="an-note"><StatusLabel tone="ok">Salvato</StatusLabel> Le modifiche sono attive.</p> : null}
          <div className="an-box">
            <h2 style={{ fontSize: "1rem" }}>Elimina evento</h2>
            <p>L&apos;evento sparisce dal sito. Se ha già partecipanti o acquisti, il server può rifiutare.</p>
            <div className="an-actions"><button type="button" className="an-btn danger" onClick={() => setConfirmDelete(true)}>Elimina evento</button></div>
          </div>
          <ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete} title="Eliminare l'evento?" danger confirmLabel="Elimina evento" requireText={event.title} onConfirm={async () => { unwrap(await deleteEvent(id)); router.push("/admin-next/events") }}>
            Stai per eliminare «{event.title}».
          </ConfirmDialog>
        </div>
      ) : null}
      {tab === "guida" ? <GuideEditor eventId={id} slug={event.slug} onDirtyChange={setGuideDirty} /> : null}
      {tab === "sconti" ? <DiscountCodes eventId={id} /> : null}
    </>
  )
}
