"use client"

import { Suspense, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { DataList } from "@/components/admin-next/DataList"
import { Pager } from "@/components/admin-next/Pager"
import { StatusLabel } from "@/components/admin-next/StatusLabel"
import { EmptyState, ErrorState, LoadingList, StaleNotice } from "@/components/admin-next/States"
import { DetailPanel, Facts } from "@/components/admin-next/DetailPanel"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { EventPicker } from "@/components/admin-next/EventPicker"
import { ParticipantForm } from "@/components/admin-next/ParticipantForm"
import { EntryTimeField, OmaggioEmailDialog } from "@/components/admin-next/OmaggioEmailDialog"
import { useAdminData, useNextEvents, useNextParticipants } from "@/hooks/use-admin-list"
import { createParticipant, deleteParticipant, sendTicketToParticipant, startOmaggioJobService, startTicketJobService, updateParticipant } from "@/services/admin/participants"
import { unwrap } from "@/lib/admin-next/api"
import { useAdminFilters } from "@/hooks/use-admin-filters"
import { useSelectedEvent } from "@/hooks/use-selected-event"
import { useRowSends } from "@/hooks/use-row-sends"
import { useEmailJob } from "@/hooks/use-email-job"
import { EmailJobBox } from "@/components/admin-next/EmailJobBox"
import { BulkSendDialog } from "@/components/admin-next/BulkSendDialog"
import { LocationSendDialog } from "@/components/admin-next/LocationSendDialog"
import { MAX_JOB_RECIPIENTS, ticketRecipients } from "@/lib/admin-next/email-job"
import { exportParticipantsToExcel } from "@/lib/excel"
import { downloadStorageFile } from "@/config/firebaseStorage"
import { formatEuro } from "@/lib/admin-next/format"
import { paginate } from "@/lib/admin-next/list"
import {
  OMAGGIO_PRESET, PARTICIPANT_FILTER_DEFAULTS, PAYMENT_OPTIONS, filterParticipants, hasEmail, isLinked, isMember,
  isOmaggio, attention, freshRow, omaggioRecipients, participantDiff, paymentLabel, sortNewestFirst, splitParticipants, ticketState, txtNames,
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

const SEND_NAME = { ticket: "Biglietto", omaggio: "Email omaggio", location: "Posizione" }
const CHIP = { sending: ["info", "in invio…"], uncertain: ["todo", "esito incerto"], failed: ["bad", "invio non riuscito"], busy: ["info", "invio già in corso"] }
function SendChip({ kind, send }) {
  const chip = CHIP[send?.phase]
  return chip ? <StatusLabel tone={chip[0]}>{SEND_NAME[kind]}: {chip[1]}</StatusLabel> : null
}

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
  const { filters, update: setFilters, reset, ready: filtersReady } = useAdminFilters("participants", PARTICIPANT_FILTER_DEFAULTS)

  const [showFilters, setShowFilters] = useState(false)
  const [selected, setSelected] = useState(null)
  const [form, setForm] = useState({ open: false, initial: null })
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [resend, setResend] = useState(null) // { kind, id }: an uncertain send to repeat
  const sends = useRowSends(eventId, data)
  const [entryTime, setEntryTime] = useState("")
  const [omaggioSend, setOmaggioSend] = useState(null) // { participant }
  const [locationSend, setLocationSend] = useState(null) // { eventId, participant }
  const [bulk, setBulk] = useState(null) // { kind, eventId, ids? }: a "send to everyone" confirmation
  const ticketJob = useEmailJob(eventId, "ticket", loadAll)
  const omaggioJob = useEmailJob(eventId, "omaggio", loadAll)

  // Open dialogs, the entry time and the last result belong to one event only (also on browser back/forward).
  useEffect(() => {
    setEntryTime("")
    setOmaggioSend(null)
    setLocationSend(null)
    setBulk(null)
    setConfirmDelete(false)
    setResend(null)
    setForm((f) => (f.open ? { ...f, open: false } : f))
  }, [eventId])

  useEffect(() => { if (params.get("add") === "1" && eventId) setForm({ open: true, initial: null }) }, [params, eventId])

  // Links from "Da controllare" (?ticket=pending) and from the person search (?open=<id>).
  const router = useRouter()
  const pathname = usePathname()
  useEffect(() => {
    if (!filtersReady || params.get("ticket") !== "pending") return
    setFilters({ ...PARTICIPANT_FILTER_DEFAULTS, pageSize: filters.pageSize, ticket: "pending" })
    const next = new URLSearchParams(params.toString())
    next.delete("ticket") // from here on it is a normal filter, removable like the others
    router.replace(`${pathname}?${next.toString()}`)
  }, [filtersReady, params, pathname, router, setFilters, filters.pageSize])
  const opened = params.get("open")
  useEffect(() => { if (opened) setSelected(opened) }, [opened])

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
        {["ticket", "omaggio", "location"].map((kind) => <SendChip key={kind} kind={kind} send={sends.of(kind, p)} />)}
      </span>
    ) },
    { key: "price", label: "Importo", money: true, render: (p) => (p.price == null || p.price === "" ? "—" : formatEuro(p.price)) },
  ]

  async function save(values) {
    if (form.initial) {
      const diff = participantDiff(form.initial, values)
      if ("price" in diff && diff.price === "") diff.price = null
      if (Object.keys(diff).length) {
        const res = await updateParticipant(form.initial.id, { ...diff, event_id: eventId })
        // Cards changed, or may have (the answer of a failed request is not proof): read them again.
        if (diff.membership_id) data.participantsChanged()
        unwrap(res)
        await data.syncParticipant(eventId, form.initial.id)
      }
    } else {
      const { membershipId, ...rest } = values
      const res = await createParticipant({ ...rest, price: rest.price === "" ? null : Number(rest.price), ticket_sent: false, location_sent: false, event_id: eventId })
      // A card may have been created or renewed even when the answer got lost.
      if (rest.membership_included) data.participantsChanged()
      const created = unwrap(res)
      data.participantsChanged()
      if (created?.id) await data.syncParticipant(eventId, created.id)
      else await loadAll()
    }
  }

  const REQUESTS = {
    ticket: (p) => () => sendTicketToParticipant(p.id, eventId),
  }
  const wasSent = (kind, p) => Boolean(kind === "ticket" ? p.ticket_sent : p.location_sent)
  // An uncertain outcome is repeated only after an explicit confirmation.
  function send(kind, p) {
    if (sends.of(kind, p)?.phase === "uncertain") setResend({ kind, id: p.id })
    else sends.start(kind, p, wasSent(kind, p), REQUESTS[kind](p))
  }
  // "Riprendi" sends only what that job had not finished; a new send covers everyone still to send.
  const tickets = ticketRecipients(participants)
  const bulkTicketIds = bulk?.ids ? tickets.ids.filter((id) => bulk.ids.includes(id)) : tickets.ids
  const gifts = omaggioRecipients(participants)
  const jobRunning = (job) => job.view.state === "running"
  const openBulk = (kind, ids) => setBulk({ kind, eventId, ids })
  function resume(kind, view) {
    if (view.entryTime) setEntryTime(view.entryTime)
    openBulk(kind, kind === "ticket" ? view.participantIds : undefined)
  }

  const resendPerson = resend ? participants.find((p) => p.id === resend.id) ?? null : null
  const busy = (kind, p) => sends.of(kind, p)?.phase === "sending"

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
          <button type="button" aria-pressed={filters.omaggi} onClick={() => setFilters({ omaggi: true, ticket: "all", page: 1 })}>Omaggi</button>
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
          <label className="an-field"><span>Biglietto</span>
            <select value={filters.ticket} onChange={(e) => setFilters({ ticket: e.target.value, page: 1, ...(e.target.value === "pending" ? { omaggi: false } : {}) })}>
              <option value="all">Tutti</option><option value="pending">Da inviare</option>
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
          <button type="button" className="an-btn" disabled={jobRunning(omaggioJob) || !(gifts.send + gifts.noEmail)} onClick={() => openBulk("omaggio")}>Invia a tutti le email omaggio…</button>
          <span className="an-count">{gifts.send + gifts.noEmail} email omaggio da inviare</span>
        </div>
      ) : filters.ticket === "pending" ? (
        <div className="an-actions" style={{ marginBottom: 12 }}>
          <button type="button" className="an-btn" aria-label="Togli il filtro «Biglietti da inviare»" onClick={() => setFilters({ ticket: "all", page: 1 })}>Biglietti da inviare ×</button>
          <button type="button" className="an-btn primary" disabled={jobRunning(ticketJob) || !tickets.ids.length} onClick={() => openBulk("ticket")}>Invia a tutti i biglietti…</button>
          <span className="an-count">{tickets.ids.length} da inviare in blocco{tickets.uncertain ? `, ${tickets.uncertain} da controllare uno per uno` : ""}</span>
          {attention(participants).locationUnsent ? <Link href={`/admin-next/entrance?event=${encodeURIComponent(eventId)}#posizione`}>Posizione da inviare a {attention(participants).locationUnsent}</Link> : null}
        </div>
      ) : attention(participants).ticketsUnsent ? (
        <div className="an-actions" style={{ marginBottom: 12 }}>
          <button type="button" className="an-btn" onClick={() => setFilters({ ticket: "pending", page: 1 })}>Biglietti da inviare ({attention(participants).ticketsUnsent})</button>
        </div>
      ) : null}
      <EmailJobBox title="Biglietti" job={ticketJob} participants={participants} unreadable={ticketJob.unreadable} onResume={() => resume("ticket", ticketJob.view)} />
      <EmailJobBox title="Email omaggio" job={omaggioJob} participants={participants} unreadable={omaggioJob.unreadable} onResume={() => resume("omaggio", omaggioJob.view)} />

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
            {["ticket", "omaggio", "location"].map((kind) => {
              const state = sends.of(kind, current)
              if (!state) return null
              const warn = state.phase === "uncertain" || state.phase === "failed"
              return <SendResult key={kind} result={{ warn, text: `${SEND_NAME[kind]}: ${state.text}` }} />
            })}
            <div className="an-actions">
              {isOmaggio(current)
                ? <button type="button" className="an-btn primary" disabled={!hasEmail(current) || busy("omaggio", current)} onClick={() => setOmaggioSend({ eventId, participant: current })}>{busy("omaggio", current) ? "In invio…" : current.omaggio_email_sent ? "Reinvia l'email omaggio" : "Invia l'email omaggio"}</button>
                : <button type="button" className="an-btn primary" disabled={busy("ticket", current)} onClick={() => send("ticket", current)}>{busy("ticket", current) ? "In invio…" : current.ticket_sent ? "Reinvia il biglietto" : "Invia il biglietto"}</button>}
              <button type="button" className="an-btn" disabled={!hasEmail(current) || busy("location", current)} onClick={() => setLocationSend({ eventId, participant: current })}>{busy("location", current) ? "In invio…" : current.location_sent ? "Reinvia la posizione" : "Invia la posizione"}</button>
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

      <ConfirmDialog
        open={Boolean(resendPerson)}
        onOpenChange={(o) => !o && setResend(null)}
        title="Rimandare l'email?"
        confirmLabel="Rimanda comunque"
        onConfirm={async () => { sends.start(resend.kind, resendPerson, wasSent(resend.kind, resendPerson), REQUESTS[resend.kind](resendPerson), true) }}
      >
        <p>L&apos;esito dell&apos;invio precedente è incerto: l&apos;email potrebbe essere già arrivata a {resendPerson?.name} {resendPerson?.surname} (<span style={{ overflowWrap: "anywhere" }}>{resendPerson?.email}</span>) per «{event?.title}». Rimandando, potrebbe riceverla due volte.</p>
      </ConfirmDialog>

      <ParticipantForm open={form.open} onOpenChange={(o) => setForm((f) => ({ ...f, open: o }))} initial={form.initial} preset={form.preset} defaultPrice={event?.price} onSubmit={save} check={form.check} onRetry={() => openEdit(form.initial)} />

      {omaggioSend && omaggioSend.eventId === eventId ? (
        <OmaggioEmailDialog
          eventId={omaggioSend.eventId} currentEventId={eventId} listEventId={listEventId} refresh={loadAll} participant={omaggioSend.participant} participants={participants}
          lastUncertain={sends.of("omaggio", omaggioSend.participant)?.phase === "uncertain"}
          entryTime={entryTime} onEntryTime={setEntryTime}
          onClose={() => setOmaggioSend(null)}
          onSendOne={(p, openedSent, request, confirmed) => { sends.start("omaggio", p, openedSent, request, confirmed) }}
        />
      ) : null}

      {locationSend && locationSend.eventId === eventId ? (
        <LocationSendDialog
          eventId={locationSend.eventId} currentEventId={eventId} listEventId={listEventId} refresh={loadAll} participant={locationSend.participant} participants={participants}
          lastUncertain={sends.of("location", locationSend.participant)?.phase === "uncertain"}
          onClose={() => setLocationSend(null)}
          onSendOne={(p, openedSent, request, confirmed) => { sends.start("location", p, openedSent, request, confirmed) }}
        />
      ) : null}

      {bulk?.kind === "ticket" && bulk.eventId === eventId ? (
        <BulkSendDialog title="Inviare i biglietti a tutti?" eventTitle={event.title} eventId={bulk.eventId} currentEventId={eventId} listEventId={listEventId} refresh={loadAll}
          count={bulkTicketIds.length} blocked={bulkTicketIds.length > MAX_JOB_RECIPIENTS} onClose={() => setBulk(null)}
          onConfirm={() => ticketJob.start(() => startTicketJobService({ eventId, participantIds: bulkTicketIds }), bulkTicketIds.length)}>
          <p>Vale per tutti i biglietti da inviare dell&apos;evento, anche quelli nascosti da ricerca e filtri. Gli omaggi non sono compresi.{tickets.uncertain ? ` Esclusi perché con esito incerto o invio in corso: ${tickets.uncertain}; vanno controllati e rimandati uno per uno.` : ""}{tickets.noEmail ? ` Senza indirizzo email, risulteranno non riusciti: ${tickets.noEmail}.` : ""}</p>
          {bulkTicketIds.length > MAX_JOB_RECIPIENTS ? <p className="an-note" role="alert">Più di {MAX_JOB_RECIPIENTS} destinatari: non si può inviare in un colpo solo.</p> : null}
        </BulkSendDialog>
      ) : null}
      {bulk?.kind === "omaggio" && bulk.eventId === eventId ? (
        <BulkSendDialog title="Inviare le email omaggio a tutti?" eventTitle={event.title} eventId={bulk.eventId} currentEventId={eventId} listEventId={listEventId} refresh={loadAll}
          count={gifts.send + gifts.noEmail} onClose={() => setBulk(null)}
          onConfirm={() => omaggioJob.start(() => startOmaggioJobService({ eventId, entryTime: entryTime.trim() || null }), gifts.send + gifts.noEmail)}>
          <p>Vale per tutti gli omaggi dell&apos;evento, anche quelli nascosti da ricerca e filtri. Chi l&apos;ha già ricevuta è saltato{gifts.skipped ? ` (${gifts.skipped})` : ""}.{gifts.uncertain ? ` Esclusi perché con esito incerto o invio in corso: ${gifts.uncertain}.` : ""}{gifts.noEmail ? ` Senza indirizzo email, risulteranno non riusciti: ${gifts.noEmail}.` : ""}</p>
          <EntryTimeField value={entryTime} onChange={setEntryTime} />
        </BulkSendDialog>
      ) : null}
    </>
  )
}

export default function ParticipantsPage() {
  return <Suspense fallback={<LoadingList />}><ParticipantsScreen /></Suspense>
}
