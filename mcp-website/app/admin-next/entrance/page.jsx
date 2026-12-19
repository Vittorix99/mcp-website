"use client"

import { Suspense, useCallback, useEffect, useMemo, useState } from "react"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { EmptyState, ErrorState, LoadingList, StaleNotice } from "@/components/admin-next/States"
import { EventPicker } from "@/components/admin-next/EventPicker"
import { StatusLabel } from "@/components/admin-next/StatusLabel"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { useAdminData, useNextEvents, useNextParticipants } from "@/hooks/use-admin-list"
import { useLocationJob } from "@/hooks/use-location-job"
import { useSendCheck } from "@/hooks/use-send-check"
import { SendCheckNote } from "@/components/admin-next/SendCheckNote"
import { SendMessageField, useSendMessage } from "@/components/admin-next/LocationSendDialog"
import { useSelectedEvent } from "@/hooks/use-selected-event"
import { useError } from "@/contexts/errorContext"
import { endpoints } from "@/config/endpoints"
import { safeFetch } from "@/lib/fetch"
import { createParticipant, updateParticipant } from "@/services/admin/participants"
import { unwrap } from "@/lib/admin-next/api"
import { getEventFunnel } from "@/services/admin/stats"
import { PAYMENT_OPTIONS } from "@/lib/admin-next/participants"
import { deactivateScanToken, generateScanToken, manualEntry, verifyScanToken } from "@/services/admin/entrance"
import { EMPTY_LOCATION, canSendLocation, checkinList, doorCounters, entryRoute, normalizeLocation, packScanToken, readScanToken, scanLinkState, scanTokenKey } from "@/lib/admin-next/entrance"
import { locationRecipients, maskBirthdate, priceForMethod, sendAllowed, validateParticipant } from "@/lib/admin-next/participants"

const time = (d) => d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })

function ScannerLink({ eventId }) {
  const { setError } = useError()
  const [link, setLink] = useState(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [confirm, setConfirm] = useState(false)

  const [checked, setChecked] = useState("checking") // checking | valid | unknown | gone

  // The saved link may have been switched off elsewhere: ask the server before showing it.
  useEffect(() => {
    let live = true
    const saved = readScanToken(window.localStorage.getItem(scanTokenKey(eventId)))
    setLink(saved)
    setChecked("checking")
    if (!saved) return undefined
    verifyScanToken(saved.token).then((res) => {
      if (!live) return
      const state = scanLinkState(res)
      if (state === "invalid") {
        window.localStorage.removeItem(scanTokenKey(eventId))
        setLink(null)
        setChecked("gone")
      } else setChecked(state)
    })
    return () => { live = false }
  }, [eventId])

  async function generate() {
    setBusy(true)
    try {
      const res = await generateScanToken(eventId)
      if (res?.error) return setError(res.error)
      const packed = packScanToken(res.token, window.location.origin)
      window.localStorage.setItem(scanTokenKey(eventId), JSON.stringify(packed))
      setLink(readScanToken(JSON.stringify(packed)))
      setChecked("valid")
    } finally { setBusy(false) }
  }

  async function copy() {
    try { await navigator.clipboard.writeText(link.url) } catch {}
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  async function share() {
    if (navigator.share) { try { await navigator.share({ url: link.url }) } catch {} } else copy()
  }

  async function deactivate() {
    const clear = () => { window.localStorage.removeItem(scanTokenKey(eventId)); setLink(null) }
    const res = await deactivateScanToken(link.token)
    if (!res?.error) return clear()
    // The request may have failed after the server processed it: check before giving up.
    const check = await verifyScanToken(link.token)
    if (scanLinkState(check) === "invalid") return clear()
    throw new Error(res.error)
  }

  return (
    <section className="an-box" aria-labelledby="an-scan-h">
      <h2 id="an-scan-h">Link dello scanner</h2>
      {link && checked === "checking" ? <p role="status">Verifico il link salvato…</p> : link ? (
        <>
          {checked === "unknown" ? <p className="an-note" role="alert">Non ho potuto verificare se il link è ancora attivo.</p> : null}
          <p className="an-url">{link.url}</p>
          <p className="an-count">Valido fino alle {time(link.expiresAt)}</p>
          <div className="an-actions">
            <button type="button" className="an-btn primary" onClick={copy}>{copied ? "Copiato" : "Copia"}</button>
            <button type="button" className="an-btn" onClick={share}>Condividi</button>
            <button type="button" className="an-btn danger" onClick={() => setConfirm(true)}>Disattiva</button>
          </div>
        </>
      ) : (
        <>
          {checked === "gone" ? <p className="an-note" role="status">Il link salvato non è più valido.</p> : null}
          <p>Nessun link attivo in questo browser. Genera un link per chi controlla gli ingressi: dura 12 ore.</p>
          <div className="an-actions"><button type="button" className="an-btn primary" disabled={busy} onClick={generate}>{busy ? "Genero…" : "Genera il link"}</button></div>
        </>
      )}
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Disattivare il link?" danger confirmLabel="Disattiva" onConfirm={deactivate}>
        <p>Chi ha il link non potrà più scansionare. Puoi generarne uno nuovo.</p>
      </ConfirmDialog>
    </section>
  )
}

// Counters from real scans. Read again whenever the participant list changes.
function DoorCounters({ eventId, participants, onRefresh, busy }) {
  const [state, setState] = useState({ eventId: null, counters: null })
  useEffect(() => {
    if (!eventId) return undefined
    let live = true
    getEventFunnel(eventId).then((res) => { if (live) setState({ eventId, counters: doorCounters(res) }) })
    return () => { live = false }
  }, [eventId, participants])

  const mine = state.eventId === eventId
  const counters = mine ? state.counters : null
  const value = (key) => (counters ? counters[key] : mine ? "Non disponibile" : "…")

  return (
    <>
      <dl className="an-figures" aria-label="Contatori degli ingressi">
        {[["Entrati", "entered"], ["Mancanti", "missing"], ["Totale", "total"]].map(([label, key]) => <div key={key}><dt>{label}</dt><dd>{value(key)}</dd></div>)}
      </dl>
      {counters?.warnings.length ? <p className="an-note" role="alert">Dati ingressi da verificare: {counters.warnings.join("; ")}. Il contatore «Entrati» conta solo gli scan.</p> : null}
      <div className="an-actions"><button type="button" className="an-btn" disabled={busy} onClick={onRefresh}>Aggiorna</button></div>
    </>
  )
}

// Defined at module level so the inputs keep focus while typing.
function QuickField({ k, label, form, errors, set, ...rest }) {
  return (
    <label className="an-field"><span>{label}</span><input value={form[k]} onChange={set(k)} aria-invalid={Boolean(errors[k])} {...rest} />{errors[k] ? <span className="an-err" role="alert">{errors[k]}</span> : null}</label>
  )
}

function QuickAdd({ event, onCreated }) {
  const [form, setForm] = useState({ name: "", surname: "", email: "", birthdate: "", payment_method: "cash" })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState("")
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: k === "birthdate" ? maskBirthdate(e.target.value) : e.target.value }))

  async function submit(e) {
    e.preventDefault()
    const found = validateParticipant(form, { creating: true })
    setErrors(found)
    setDone("")
    if (Object.keys(found).length) return
    setBusy(true)
    try {
      const created = unwrap(await createParticipant({ ...form, event_id: event.id, phone: "", price: priceForMethod(form.payment_method, event?.price), ticket_sent: false, location_sent: false, purchase_id: null, source: "door" }))
      await onCreated(created?.id)
      setDone(`${form.name} ${form.surname} aggiunto.`)
      setForm({ name: "", surname: "", email: "", birthdate: "", payment_method: "cash" })
    } catch (err) {
      setErrors({ form: err.message })
    } finally { setBusy(false) }
  }

  return (
    <form className="an-box an-form" onSubmit={submit} noValidate aria-labelledby="an-add-h">
      <h2 id="an-add-h" className="wide">Aggiunta rapida all&apos;ingresso</h2>
      <QuickField form={form} errors={errors} set={set} k="name" label="Nome" autoComplete="off" />
      <QuickField form={form} errors={errors} set={set} k="surname" label="Cognome" autoComplete="off" />
      <div className="wide"><QuickField form={form} errors={errors} set={set} k="email" label="Email" type="email" autoComplete="off" /></div>
      <QuickField form={form} errors={errors} set={set} k="birthdate" label="Data di nascita" placeholder="GG-MM-AAAA" inputMode="numeric" />
      <label className="an-field"><span>Pagamento</span>
        <select value={form.payment_method} onChange={set("payment_method")}>{PAYMENT_OPTIONS.filter((o) => o.value !== "website").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
      </label>
      {errors.form ? <p className="an-note wide" role="alert" style={{ border: "2px solid var(--an-red)", background: "var(--an-white)", fontWeight: 700 }}>{errors.form}</p> : null}
      <div className="an-actions wide">
        <button type="submit" className="an-btn primary" disabled={busy}>{busy ? "Aggiungo…" : "Aggiungi"}</button>
        {done ? <span role="status">{done}</span> : null}
      </div>
    </form>
  )
}

function LocationBox({ eventId, listEventId, refresh, participants, send, job }) {
  const { setError } = useError()
  const [data, setData] = useState(EMPTY_LOCATION)
  const [published, setPublished] = useState(false)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [togglingPublished, setTogglingPublished] = useState(false)
  const [note, setNote] = useState("")
  const [confirmFor, setConfirmFor] = useState(null) // the event the confirmation was opened on
  const confirmOpen = confirmFor === eventId
  useEffect(() => { setConfirmFor(null) }, [eventId])
  const { check, retry } = useSendCheck(confirmOpen, refresh)
  const running = job.status === "running" || job.status === "queued"
  const message = useSendMessage(confirmOpen, eventId)

  const load = useCallback(() => {
    let live = true
    setLoading(true)
    setFailed(false)
    // Reset first: an event switch must never keep showing the previous event's
    // address/published state while the new one is loading or if it fails to load.
    setData(EMPTY_LOCATION)
    setPublished(false)
    safeFetch(`${endpoints.admin.events.getLocation}?event_id=${eventId}`, "GET").then((res) => {
      if (!live) return
      if (res?.error) { setFailed(true); return }
      setData(normalizeLocation(res))
      setPublished(Boolean(res.published))
    }).catch(() => { if (live) setFailed(true) }).finally(() => live && setLoading(false))
    return () => { live = false }
  }, [eventId])

  useEffect(() => load(), [load])

  const set = (k) => (e) => setData((d) => ({ ...d, [k]: e.target.value }))

  async function save() {
    setSaving(true)
    setNote("")
    const res = await safeFetch(endpoints.admin.events.updateLocation, "PUT", { event_id: eventId, ...data })
    setSaving(false)
    if (res?.error) return setError(res.error)
    setNote("Posizione salvata.")
    if (res) setPublished(Boolean(res.published))
  }

  async function togglePublished(next) {
    setTogglingPublished(true)
    try {
      const res = await safeFetch(endpoints.admin.events.toggleLocationPublished, "PATCH", { event_id: eventId, published: next })
      if (res?.error) return setError(res.error)
      setPublished(next)
    } finally { setTogglingPublished(false) }
  }

  const toSend = locationRecipients(participants)
  const people = toSend === 1 ? "persona" : "persone"

  return (
    <section className="an-box an-form" id="posizione" aria-labelledby="an-loc-h">
      <h2 id="an-loc-h" className="wide">Posizione</h2>
      {failed ? <div className="wide"><ErrorState onRetry={load}>La posizione non si è caricata.</ErrorState></div> : loading ? <p className="wide">Carico…</p> : (
        <>
          <label className="an-field"><span>Nome del posto</span><input value={data.label} onChange={set("label")} /></label>
          <label className="an-field"><span>Indirizzo preciso</span><input value={data.address} onChange={set("address")} /></label>
          <label className="an-field"><span>Link a Google Maps</span><input value={data.maps_url} onChange={set("maps_url")} /></label>
          <label className="an-field"><span>Link per la mappa incorporata</span><input value={data.maps_embed_url} onChange={set("maps_embed_url")} /></label>
          <label className="an-field wide"><span>Messaggio nell&apos;email</span><textarea className="an-input" rows={3} value={data.message} onChange={set("message")} /></label>
          <label className="an-check wide"><input type="checkbox" checked={published} disabled={togglingPublished} onChange={(e) => togglePublished(e.target.checked)} /> Posizione pubblicata (visibile ai soci)</label>
          <div className="an-actions wide">
            <button type="button" className="an-btn" disabled={saving} onClick={save}>{saving ? "Salvo…" : "Salva posizione"}</button>
            {note ? <span role="status">{note}</span> : null}
          </div>
          <div className="wide an-note">
            <p><b>Invio a tutti.</b> {toSend} {people} non {toSend === 1 ? "ha" : "hanno"} ancora ricevuto la posizione, omaggi compresi. Usa l&apos;indirizzo salvato; il messaggio si può cambiare prima di confermare.</p>
            {running ? (
              <div style={{ marginTop: 8 }}>
                <progress value={job.percent} max="100" aria-label="Avanzamento dell'invio" />
                <p role="status">Invio in corso: {job.sent} inviati{job.failed ? `, ${job.failed} falliti` : ""}.</p>
              </div>
            ) : job.status === "completed" ? <p role="status" style={{ marginTop: 8 }}>Invio completato: {job.sent} inviati{job.failed ? `, ${job.failed} falliti` : ""}.</p> : null}
            <div className="an-actions" style={{ marginTop: 8 }}>
              <button type="button" className="an-btn primary" disabled={running || !canSendLocation(data) || toSend === 0} onClick={() => setConfirmFor(eventId)}>Invia a tutti</button>
            </div>
            {!canSendLocation(data) ? <p>Salva prima l&apos;indirizzo preciso per poter inviare.</p> : null}
          </div>
        </>
      )}
      <ConfirmDialog open={confirmOpen} onOpenChange={(o) => !o && setConfirmFor(null)} title="Inviare la posizione a tutti?" confirmLabel={`Invia a ${toSend} ${people}`} disabled={!sendAllowed({ openedFor: confirmFor, eventId, listEventId, check }) || toSend === 0 || !message.ready} onConfirm={() => send({ message: message.override })}>
        <SendCheckNote check={check} onRetry={retry} />
        <p>Parte un&apos;email a {toSend} {people}, omaggi compresi. Non si può annullare.</p>
        <SendMessageField message={message} />
      </ConfirmDialog>
    </section>
  )
}

function EntranceScreen() {
  const { events, loading, failed: eventsFailed, refresh: refreshEvents } = useNextEvents()
  const { event, select } = useSelectedEvent(events)
  const eventId = event?.id
  const { participants, eventId: listEventId, refresh: loadAll, failed, ready, refreshing } = useNextParticipants(eventId)
  const data = useAdminData()
  const { send: sendLocationToAll, job } = useLocationJob(eventId, loadAll)
  const { setError } = useError()
  const [query, setQuery] = useState("")
  const [onlyMissing, setOnlyMissing] = useState(true)
  const [busyId, setBusyId] = useState(null)

    const list = useMemo(() => checkinList(participants, { query, onlyMissing }), [participants, query, onlyMissing])

  const mark = useCallback(async (p, value) => {
    setBusyId(p.id)
    try {
      if (entryRoute(p) === "membership") {
        const res = await manualEntry(eventId, p.membershipId, value)
        if (res?.error) return setError(res.error)
        await data.syncParticipant(eventId, p.id)
        data.participantsChanged()
      } else {
        unwrap(await updateParticipant(p.id, { entered: value, entered_at: value ? new Date().toISOString() : null, event_id: eventId }))
        await data.syncParticipant(eventId, p.id)
      }
    } catch (e) {
      setError(e.message)
    } finally { setBusyId(null) }
  }, [eventId, data, setError])

  if (loading && !events.length) return <LoadingList />
  if (!event) return <EmptyState title="Nessun evento">Crea un evento per gestire gli ingressi.</EmptyState>

  return (
    <>
      <PageHeader
        title="Ingressi e posizione"
        description="Contatori dagli scan, link dello scanner e posizione."
        back={{ href: eventId ? `/admin-next/events/${eventId}` : "/admin-next/events", label: "Evento" }}
      />
      <div className="an-toolbar"><div className="grow"><EventPicker events={events} value={eventId} onChange={select} /></div></div>

      <div className="an-split">
        <div className="an-stack">
          <ScannerLink eventId={eventId} />
          <DoorCounters eventId={eventId} participants={participants} onRefresh={loadAll} busy={refreshing} />
          <section className="an-section" style={{ marginTop: 0 }} aria-labelledby="an-in-h">
            <h2 id="an-in-h">Chi sta entrando</h2>
            <div className="an-toolbar">
              <label className="an-field grow"><span>Cerca per nome</span><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
              <label className="an-check"><input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} /> Solo chi manca</label>
            </div>
            {(failed && ready) || eventsFailed ? <StaleNotice onRetry={() => { loadAll(); refreshEvents() }} busy={refreshing} /> : null}
            {!ready ? (failed ? <ErrorState onRetry={loadAll}>I partecipanti non si sono caricati.</ErrorState> : <LoadingList rows={3} />) : list.length === 0 ? <EmptyState title={onlyMissing ? "Sono entrati tutti" : "Nessun risultato"}>{onlyMissing ? "Nessuno è ancora da far entrare." : "Prova a cambiare la ricerca."}</EmptyState> : (
              <ul className="an-list">
                {list.map((p) => (
                  <li key={p.id} className="an-card">
                    <span className="an-card-main an-cell-main"><b>{p.name} {p.surname}</b><small>{p.email}</small>{p.birthdate ? <small>Nato il {p.birthdate}</small> : null}</span>
                    {p.entered ? <StatusLabel tone="ok">Entrato</StatusLabel> : null}
                    {entryRoute(p) === "membership" ? <StatusLabel tone="info">Socio</StatusLabel> : <StatusLabel tone="off">Senza tessera</StatusLabel>}
                    <button type="button" className={`an-btn ${p.entered ? "" : "primary"}`} disabled={busyId === p.id} onClick={() => mark(p, !p.entered)}>
                      {p.entered ? "Annulla ingresso" : "Segna entrato"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        <div className="an-stack">
          <QuickAdd event={event} onCreated={async (id) => { data.participantsChanged(); if (id) await data.syncParticipant(eventId, id); else await loadAll() }} />
          <LocationBox eventId={eventId} listEventId={listEventId} refresh={loadAll} participants={participants} send={sendLocationToAll} job={job} />
        </div>
      </div>
    </>
  )
}

export default function EntrancePage() {
  return <Suspense fallback={<LoadingList />}><EntranceScreen /></Suspense>
}
