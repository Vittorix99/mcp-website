"use client"

import { Suspense, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { DataList } from "@/components/admin-next/DataList"
import { Pager } from "@/components/admin-next/Pager"
import { StatusLabel } from "@/components/admin-next/StatusLabel"
import { EmptyState, ErrorState, LoadingList, StaleNotice } from "@/components/admin-next/States"
import { DetailPanel, Facts } from "@/components/admin-next/DetailPanel"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { EventPicker } from "@/components/admin-next/EventPicker"
import { ParticipantForm } from "@/components/admin-next/ParticipantForm"
import { OmaggioEmailDialog } from "@/components/admin-next/OmaggioEmailDialog"
import { useAdminData, useNextEvents, useNextParticipants } from "@/hooks/use-admin-list"
import { createParticipant, deleteParticipant, sendLocationToParticipant, sendTicketToParticipant, updateParticipant } from "@/services/admin/participants"
import { unwrap } from "@/lib/admin-next/api"
import { useAdminFilters } from "@/hooks/use-admin-filters"
import { useSelectedEvent } from "@/hooks/use-selected-event"
import { exportParticipantsToExcel } from "@/lib/excel"
import { downloadStorageFile } from "@/config/firebaseStorage"
import { formatEuro } from "@/lib/admin-next/format"
import { paginate } from "@/lib/admin-next/list"
import {
  OMAGGIO_PRESET, PARTICIPANT_FILTER_DEFAULTS, PAYMENT_OPTIONS, filterParticipants, hasEmail, isLinked, isMember,
  isOmaggio, freshRow, omaggioRecipients, participantDiff, paymentLabel, sortNewestFirst, splitParticipants, ticketState, txtNames,
} from "@/lib/admin-next/participants"

function downloadText(text, filename) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }))
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

const TICKET_TONE = { sent: "ok", pending: "todo", skipped: "off" }
const TICKET_TEXT = { sent: "Biglietto inviato", pending: "Biglietto da inviare", skipped: "Biglietto non inviato" }
const TICKET_FACT = { sent: "Inviato", pending: "Da inviare", skipped: "Non inviato (scelta fatta all'aggiunta o omaggio)" }

const FLAG = [["all", "Tutti"], ["yes", "Sì"], ["no", "No"]]

const OmaggioStatus = ({ sent }) => <StatusLabel tone={sent ? "ok" : "todo"}>{sent ? "Email omaggio inviata" : "Email omaggio non inviata"}</StatusLabel>

const SendResult = ({ result }) => (
  <div className="an-note" role={result.warn ? "alert" : "status"} style={result.warn ? { border: "2px solid var(--an-red)", background: "var(--an-white)", fontWeight: 700 } : undefined}><p>{result.text}</p></div>
)

function FlagSelect({ label, value, onChange }) {
  return (
    <label className="an-field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>{FLAG.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
    </label>
  )
}

function ParticipantsScreen() {
  const { events, loading: eventsLoading, failed: eventsFailed, refresh: refreshEvents } = useNextEvents()
  const { event, select } = useSelectedEvent(events)
  const eventId = event?.id
  const params = useSearchParams()
  const { participants, eventId: listEventId, loading, failed, ready, refreshing, refresh: loadAll } = useNextParticipants(eventId)
  const data = useAdminData()
  const { filters, update: setFilters, reset } = useAdminFilters("participants", PARTICIPANT_FILTER_DEFAULTS)

  const [showFilters, setShowFilters] = useState(false)
  const [selected, setSelected] = useState(null)
  const [form, setForm] = useState({ open: false, initial: null })
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [sending, setSending] = useState(false)
  const [entryTime, setEntryTime] = useState("")
  const [omaggioSend, setOmaggioSend] = useState(null) // { participant } for one, { participant: null } for all
  const [omaggioDone, setOmaggioDone] = useState(null) // { participantId, text }

  // Open dialogs, the entry time and the last result belong to one event only (also on browser back/forward).
  useEffect(() => {
    setEntryTime("")
    setOmaggioDone(null)
    setOmaggioSend(null)
    setConfirmDelete(false)
    setForm((f) => (f.open ? { ...f, open: false } : f))
  }, [eventId])

  useEffect(() => { if (params.get("add") === "1" && eventId) setForm({ open: true, initial: null }) }, [params, eventId])

  const { regular, omaggi } = useMemo(() => splitParticipants(participants), [participants])
  const sorted = useMemo(() => sortNewestFirst(filterParticipants(participants, filters)), [participants, filters])
  const page = paginate(sorted, filters.page, filters.pageSize)
  const current = selected ? participants.find((p) => p.id === selected) ?? null : null
  const slug = (event?.title || "evento").replace(/\s+/g, "_").toLowerCase()

  const columns = [
    { key: "name", label: "Nome", primary: true, render: (p) => `${p.name ?? ""} ${p.surname ?? ""}`.trim() || "—" },
    { key: "payment", label: "Pagamento", render: (p) => paymentLabel(p) },
    { key: "entered", label: "Ingresso", render: (p) => (p.entered ? <StatusLabel tone="ok">Entrato</StatusLabel> : <StatusLabel tone="off">Non entrato</StatusLabel>) },
    { key: "sent", label: "Invii", render: (p) => (
      <span className="an-chips">
        {isOmaggio(p) ? <OmaggioStatus sent={p.omaggio_email_sent} /> : <StatusLabel tone={TICKET_TONE[ticketState(p)]}>{TICKET_TEXT[ticketState(p)]}</StatusLabel>}
        <StatusLabel tone={p.location_sent ? "ok" : "off"}>{p.location_sent ? "Posizione inviata" : "Posizione non inviata"}</StatusLabel>
      </span>
    ) },
    { key: "price", label: "Importo", money: true, render: (p) => (p.price == null || p.price === "" ? "—" : formatEuro(p.price)) },
  ]

  async function save(values) {
    if (form.initial) {
      const diff = participantDiff(form.initial, values)
      if ("price" in diff && diff.price === "") diff.price = null
      if (Object.keys(diff).length) {
        unwrap(await updateParticipant(form.initial.id, { ...diff, event_id: eventId }))
        await data.syncParticipant(eventId, form.initial.id)
      }
    } else {
      const { membershipId, ...rest } = values
      const created = unwrap(await createParticipant({ ...rest, price: rest.price === "" ? null : Number(rest.price), ticket_sent: false, location_sent: false, event_id: eventId }))
      data.participantsChanged()
      if (created?.id) await data.syncParticipant(eventId, created.id)
      else await loadAll()
    }
  }

  async function ticket(p) {
    setSending(true)
    try {
      unwrap(await sendTicketToParticipant(p.id, eventId))
      await data.syncParticipant(eventId, p.id)
    } catch (e) {
      window.dispatchEvent(new CustomEvent("errorToast", { detail: e.message }))
    } finally { setSending(false) }
  }

  async function location(p) {
    setSending(true)
    try {
      unwrap(await sendLocationToParticipant({ eventId, participantId: p.id }))
      await data.syncParticipant(eventId, p.id)
    } catch (e) {
      window.dispatchEvent(new CustomEvent("errorToast", { detail: e.message }))
    } finally { setSending(false) }
  }

  // Editing starts from a list read now: until then (or if that fails) nothing can be saved.
  async function openEdit(p) {
    setForm({ open: true, initial: p, check: "loading" })
    const row = freshRow(await loadAll(), p.id)
    setForm((f) => (f.open && f.initial?.id === p.id && f.check === "loading" ? (row ? { open: true, initial: row } : { ...f, check: "failed" }) : f))
  }

  // Close the menu and keep focus on its button, so the form returns focus there.
  function openAdd(e, preset) {
    const menu = e.currentTarget.closest("details")
    if (menu) { menu.open = false; menu.querySelector("summary")?.focus() }
    setForm({ open: true, initial: null, preset })
  }

  const addMenu = (
    <details className="an-menu">
      <summary className="an-btn primary">Aggiungi</summary>
      <div role="menu">
        <button type="button" onClick={(e) => openAdd(e)}>Aggiungi partecipante</button>
        <button type="button" onClick={(e) => openAdd(e, OMAGGIO_PRESET)}>Aggiungi omaggio</button>
      </div>
    </details>
  )

  const exportMenu = (
    <details className="an-menu">
      <summary className="an-btn">Esporta</summary>
      <div role="menu">
        <button type="button" disabled={!sorted.length} onClick={() => exportParticipantsToExcel(sorted, event?.title, eventId)}>Excel (elenco filtrato)</button>
        <button type="button" disabled={!regular.length} onClick={() => downloadText(txtNames(regular), `partecipanti_${slug}_${eventId}.txt`)}>TXT in ordine alfabetico</button>
        <button type="button" disabled={!regular.some((p) => p.riduzione)} onClick={() => downloadText(txtNames(regular.filter((p) => p.riduzione)), `riduzione_${slug}_${eventId}.txt`)}>TXT riduzioni</button>
        <button type="button" disabled={!omaggi.length} onClick={() => downloadText(txtNames(omaggi), `omaggi_${slug}_${eventId}.txt`)}>TXT omaggi</button>
      </div>
    </details>
  )

  if (eventsLoading && !events.length) return <LoadingList />
  if (!event) return <EmptyState title="Nessun evento">Crea un evento per vedere i partecipanti.</EmptyState>

  return (
    <>
      <PageHeader
        title="Partecipanti"
        description={ready ? `${regular.length} partecipanti${omaggi.length ? ` · ${omaggi.length} omaggi` : ""}` : "Carico l'elenco…"}
        actions={<>
          {addMenu}
          {exportMenu}
        </>}
      />

      <div className="an-toolbar">
        <div className="grow"><EventPicker events={events} value={eventId} onChange={select} /></div>
        <label className="an-field grow">
          <span>Cerca</span>
          <input type="search" value={filters.query} onChange={(e) => setFilters({ query: e.target.value, page: 1 })} placeholder="Nome, cognome o email" />
        </label>
        <div className="an-seg" role="group" aria-label="Tipo di biglietto">
          <button type="button" aria-pressed={!filters.omaggi} onClick={() => setFilters({ omaggi: false, page: 1 })}>Partecipanti</button>
          <button type="button" aria-pressed={filters.omaggi} onClick={() => setFilters({ omaggi: true, page: 1 })}>Omaggi</button>
        </div>
        <button type="button" className="an-btn" aria-expanded={showFilters} onClick={() => setShowFilters((v) => !v)}>Filtri</button>
      </div>

      {showFilters ? (
        <div className="an-filters">
          <label className="an-field"><span>Genere</span>
            <select value={filters.gender} onChange={(e) => setFilters({ gender: e.target.value, page: 1 })}>
              <option value="all">Tutti</option><option value="male">Maschio</option><option value="female">Femmina</option><option value="nd">Non indicato</option>
            </select>
          </label>
          <FlagSelect label="Posizione inviata" value={filters.location} onChange={(v) => setFilters({ location: v, page: 1 })} />
          <FlagSelect label="Socio" value={filters.member} onChange={(v) => setFilters({ member: v, page: 1 })} />
          <label className="an-field"><span>Pagamento</span>
            <select value={filters.payment} onChange={(e) => setFilters({ payment: e.target.value, page: 1 })}>
              <option value="all">Tutti</option>{PAYMENT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <FlagSelect label="Riduzione" value={filters.riduzione} onChange={(v) => setFilters({ riduzione: v, page: 1 })} />
          <button type="button" className="an-btn" onClick={reset}>Azzera filtri</button>
        </div>
      ) : null}

      {filters.omaggi ? (
        <div className="an-actions" style={{ marginBottom: 12 }}>
          <button type="button" className="an-btn primary" onClick={(e) => openAdd(e, OMAGGIO_PRESET)}>Aggiungi omaggio</button>
          <button type="button" className="an-btn" disabled={!omaggioRecipients(participants, { skipAlreadySent: false }).send} onClick={() => { setOmaggioDone(null); setOmaggioSend({ eventId, participant: null }) }}>Invia email omaggi…</button>
          <span className="an-count">{omaggi.filter((p) => !p.omaggio_email_sent).length} email omaggio da inviare</span>
        </div>
      ) : null}
      {omaggioDone && !omaggioDone.participantId ? <SendResult result={omaggioDone} /> : null}

      {(failed && ready) || eventsFailed ? <StaleNotice onRetry={() => { loadAll(); refreshEvents() }} busy={refreshing} /> : null}
      {failed && !ready ? <ErrorState onRetry={loadAll}>I partecipanti non si sono caricati.</ErrorState> : loading && !participants.length ? <LoadingList /> : page.total === 0 ? (
        <EmptyState title={participants.length ? "Nessun risultato" : "Ancora nessun partecipante"} action={participants.length ? <button type="button" className="an-btn" onClick={reset}>Azzera filtri</button> : null}>
          {participants.length ? "Nessuno corrisponde a ricerca e filtri." : "Aggiungi il primo partecipante o aspetta le vendite."}
        </EmptyState>
      ) : (
        <>
          <DataList caption="Partecipanti" columns={columns} rows={page.rows} getKey={(p) => p.id} secondary={(p) => p.email} onRowClick={(p) => setSelected(p.id)} />
          <Pager page={page} onPage={(n) => setFilters({ page: n })} pageSize={filters.pageSize} onPageSize={(n) => setFilters({ pageSize: n, page: 1 })} />
        </>
      )}

      <DetailPanel open={Boolean(current)} onOpenChange={(o) => !o && setSelected(null)} title={current ? `${current.name ?? ""} ${current.surname ?? ""}` : ""} description="Scheda partecipante">
        {current ? (
          <>
            <Facts items={[
              ["Email", current.email], ["Telefono", current.phone], ["Data di nascita", current.birthdate],
              ["Genere", current.gender === "male" ? "Maschio" : current.gender === "female" ? "Femmina" : "—"],
              ["Pagamento", paymentLabel(current)], ["Importo", current.price == null || current.price === "" ? "—" : formatEuro(current.price)],
              ["Riduzione", current.riduzione ? "Sì" : "No"], ["Socio", isMember(current) || isLinked(current) ? "Sì" : "No"],
              isOmaggio(current) ? ["Email omaggio", current.omaggio_email_sent ? "Inviata" : "Non inviata"] : ["Biglietto", TICKET_FACT[ticketState(current)]], ["Posizione", current.location_sent ? "Inviata" : "Non inviata"],
              ["Ingresso", current.entered ? "Entrato" : "Non entrato"],
            ]} />
            <div className="an-link-row">
              {current.purchase_id ? <Link href={`/admin-next/purchases?q=${encodeURIComponent(current.purchase_id)}`}>Vai all&apos;acquisto</Link> : null}
              {current.membershipId || current.membership_id ? <Link href={`/admin-next/memberships?id=${encodeURIComponent(current.membershipId || current.membership_id)}`}>Vai alla tessera</Link> : null}
              {current.ticket_pdf_url ? <button type="button" className="an-btn quiet" onClick={() => downloadStorageFile(current.ticket_pdf_url)}>Scarica il biglietto (PDF)</button> : null}
            </div>
            {omaggioDone?.participantId === current.id ? <SendResult result={omaggioDone} /> : null}
            <div className="an-actions">
              {isOmaggio(current)
                ? <button type="button" className="an-btn primary" disabled={!hasEmail(current)} onClick={() => { setOmaggioDone(null); setOmaggioSend({ eventId, participant: current }) }}>{current.omaggio_email_sent ? "Reinvia l'email omaggio" : "Invia l'email omaggio"}</button>
                : <button type="button" className="an-btn primary" disabled={sending} onClick={() => ticket(current)}>{current.ticket_sent ? "Reinvia il biglietto" : "Invia il biglietto"}</button>}
              <button type="button" className="an-btn" disabled={sending} onClick={() => location(current)}>{current.location_sent ? "Reinvia la posizione" : "Invia la posizione"}</button>
              <button type="button" className="an-btn" onClick={() => openEdit(current)}>Modifica</button>
              <button type="button" className="an-btn danger" onClick={() => setConfirmDelete(true)}>Elimina…</button>
            </div>
          </>
        ) : null}
      </DetailPanel>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Eliminare il partecipante?"
        danger
        confirmLabel="Elimina"
        onConfirm={async () => { const id = current.id; unwrap(await deleteParticipant(id, { event_id: eventId })); data.dropParticipant(eventId, id); data.participantsChanged(); setSelected(null) }}
      >
        <p>L&apos;eliminazione è definitiva. Il sistema la rifiuta se la persona ha pagato, ha un acquisto collegato o è già entrata.</p>
      </ConfirmDialog>

      <ParticipantForm open={form.open} onOpenChange={(o) => setForm((f) => ({ ...f, open: o }))} initial={form.initial} preset={form.preset} defaultPrice={event?.price} onSubmit={save} check={form.check} onRetry={() => openEdit(form.initial)} />

      {omaggioSend && omaggioSend.eventId === eventId ? (
        <OmaggioEmailDialog
          eventId={omaggioSend.eventId} currentEventId={eventId} listEventId={listEventId} refresh={loadAll} participant={omaggioSend.participant} participants={participants}
          entryTime={entryTime} onEntryTime={setEntryTime}
          reload={() => (omaggioSend.participant ? data.syncParticipant(eventId, omaggioSend.participant.id) : loadAll())}
          onClose={() => setOmaggioSend(null)}
          onSent={(done) => setOmaggioDone({ participantId: omaggioSend.participant?.id ?? null, ...done })}
        />
      ) : null}
    </>
  )
}

export default function ParticipantsPage() {
  return <Suspense fallback={<LoadingList />}><ParticipantsScreen /></Suspense>
}
