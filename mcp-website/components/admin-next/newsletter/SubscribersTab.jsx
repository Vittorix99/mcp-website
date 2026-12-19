"use client"

import { useCallback, useEffect, useState } from "react"
import { DataList } from "@/components/admin-next/DataList"
import { DetailPanel, Facts } from "@/components/admin-next/DetailPanel"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { StatusLabel } from "@/components/admin-next/StatusLabel"
import { EmptyState, ErrorState, LoadingList } from "@/components/admin-next/States"
import { Notice } from "@/components/admin-next/newsletter/shared"
import { addSenderSubscriberToGroup, deleteSenderSubscriber, getSenderSubscriber, getSenderSubscriberEvents, listSenderGroupSubscribers, listSenderGroups, listSenderSubscribers, removeSenderSubscriberFromGroup, updateSenderSubscriber, upsertSenderSubscriber } from "@/services/admin/sender"
import { unwrap } from "@/lib/admin-next/api"
import { hasMorePages, listOf, matchSubscriber, str, subscriberFields, subscriberGroups, subscriberName, subscriberPayload, subscriberStatus, validateSubscriber } from "@/lib/admin-next/newsletter"

const PAGE = 25
const BATCH = 100
const NO_FILTERS = { email: "", firstname: "", lastname: "", group: "", status: "" }
const groupTitle = (g) => g?.title ?? g?.name ?? String(g?.id ?? "")
const statusTone = (s) => (s.toLowerCase() === "active" ? "ok" : s ? "off" : "off")

function CreateSheet({ open, onOpenChange, groups, groupsFailed, onCreated }) {
  const [form, setForm] = useState({ email: "", firstname: "", lastname: "", phone: "", groups: [] })
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setForm({ email: "", firstname: "", lastname: "", phone: "", groups: [] }); setError("") } }, [open])
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  async function submit(e) {
    e.preventDefault()
    const found = validateSubscriber(form)
    if (found.email) { setError(found.email); return }
    setBusy(true); setError("")
    try {
      unwrap(await upsertSenderSubscriber({ email: form.email.trim(), firstname: form.firstname || undefined, lastname: form.lastname || undefined, phone: form.phone || undefined, groups: form.groups.length ? form.groups : undefined }))
      await onCreated(); onOpenChange(false)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return (
    <DetailPanel open={open} onOpenChange={(o) => !busy && onOpenChange(o)} title="Nuovo iscritto" description="Aggiungi un iscritto alla newsletter">
      <form className="an-stack" onSubmit={submit} noValidate>
        <div className="an-form">
          <div className="wide"><label className="an-field"><span>Email</span><input type="email" value={form.email} onChange={set("email")} autoComplete="off" /></label></div>
          <label className="an-field"><span>Nome</span><input value={form.firstname} onChange={set("firstname")} /></label>
          <label className="an-field"><span>Cognome</span><input value={form.lastname} onChange={set("lastname")} /></label>
          <div className="wide"><label className="an-field"><span>Telefono</span><input type="tel" value={form.phone} onChange={set("phone")} placeholder="+39…" /></label></div>
        </div>
        {groupsFailed ? <p className="an-err" role="alert">I gruppi non si sono caricati: riprova ad aprire questo modulo.</p> : groups.length ? (
          <fieldset className="an-field"><legend className="an-sr">Gruppi</legend><span>Gruppi</span>
            {groups.map((g) => { const id = String(g.id); return <label className="an-check" key={id}><input type="checkbox" checked={form.groups.includes(id)} onChange={() => setForm((f) => ({ ...f, groups: f.groups.includes(id) ? f.groups.filter((x) => x !== id) : [...f.groups, id] }))} /> {groupTitle(g)}</label> })}
          </fieldset>
        ) : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        <div className="an-actions"><button type="submit" className="an-btn primary" disabled={busy}>{busy ? "Salvo…" : "Aggiungi"}</button><button type="button" className="an-btn" disabled={busy} onClick={() => onOpenChange(false)}>Annulla</button></div>
      </form>
    </DetailPanel>
  )
}

function SubscriberPanel({ subscriber, groups, onClose, onChanged }) {
  const email = subscriber?.email
  const [fresh, setFresh] = useState(null)
  const [events, setEvents] = useState(null)
  const [form, setForm] = useState({})
  const [assign, setAssign] = useState("")
  const [busy, setBusy] = useState("")
  const [note, setNote] = useState("")
  const [confirm, setConfirm] = useState(false)

  const load = useCallback(async () => {
    if (!email) return
    const [s, ev] = await Promise.allSettled([getSenderSubscriber(email), getSenderSubscriberEvents(email)])
    const data = s.status === "fulfilled" && !s.value?.error ? s.value?.data ?? s.value : null
    setFresh(data)
    // null (not {}) on failure, so the figures below keep showing "—" instead of a
    // misleading "0" that looks like a genuine zero count.
    setEvents(ev.status === "fulfilled" && !ev.value?.error ? ev.value?.data ?? ev.value ?? {} : null)
  }, [email])
  useEffect(() => {
    setFresh(null); setEvents(null); setNote(""); setAssign("")
    if (subscriber) setForm({ firstname: str(subscriber.firstname), lastname: str(subscriber.lastname), phone: str(subscriber.phone), subscriber_status: subscriberStatus(subscriber) })
    load()
  }, [email]) // eslint-disable-line react-hooks/exhaustive-deps

  const current = fresh ?? subscriber
  const mine = subscriberGroups(current)
  const mineIds = mine.map((g) => String(g.id ?? g))
  const campaign = events?.email_campaign ?? {}

  async function act(key, fn, okText) {
    setBusy(key); setNote("")
    try { unwrap(await fn()); setNote(okText); await load(); await onChanged() } catch (e) { setNote(e.message) } finally { setBusy("") }
  }

  return (
    <>
      <DetailPanel open={Boolean(subscriber)} onOpenChange={(o) => !o && onClose()} title={email ?? ""} description="Scheda iscritto">
        {subscriber ? (
          <div className="an-stack">
            <Facts items={[["Nome", subscriberName(current) || "—"], ["Stato", <StatusLabel key="s" tone={statusTone(subscriberStatus(current))}>{subscriberStatus(current) || "—"}</StatusLabel>], ["Iscritto dal", str(current.created).slice(0, 10) || "—"]]} />
            {subscriberFields(current).length ? (
              <section className="an-box" aria-label="Campi personalizzati">
                <b>Campi personalizzati</b>
                <Facts items={subscriberFields(current)} />
              </section>
            ) : null}
            <dl className="an-figures" aria-label="Email ricevute">
              {[["Inviate", campaign.sent_count], ["Aperte", campaign.opened_count], ["Click", campaign.clicked_count], ["Disiscrizioni", campaign.unsubscribed]].map(([l, v]) => <div key={l}><dt>{l}</dt><dd>{events ? v ?? 0 : "—"}</dd></div>)}
            </dl>
            <form className="an-box" onSubmit={(e) => { e.preventDefault(); act("save", () => updateSenderSubscriber(subscriberPayload(form, email)), "Dati salvati.") }}>
              <b>Dati</b>
              <div className="an-form">
                <label className="an-field"><span>Nome</span><input value={form.firstname ?? ""} onChange={(e) => setForm((f) => ({ ...f, firstname: e.target.value }))} /></label>
                <label className="an-field"><span>Cognome</span><input value={form.lastname ?? ""} onChange={(e) => setForm((f) => ({ ...f, lastname: e.target.value }))} /></label>
                <label className="an-field"><span>Telefono</span><input value={form.phone ?? ""} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} /></label>
                <label className="an-field"><span>Stato</span><select value={form.subscriber_status ?? ""} onChange={(e) => setForm((f) => ({ ...f, subscriber_status: e.target.value }))}><option value="">—</option><option value="active">active</option><option value="unsubscribed">unsubscribed</option></select></label>
              </div>
              <div className="an-actions"><button type="submit" className="an-btn primary" disabled={Boolean(busy)}>{busy === "save" ? "Salvo…" : "Salva"}</button></div>
            </form>
            <section className="an-box" aria-label="Gruppi">
              <b>Gruppi</b>
              {mine.length ? mine.map((g) => <p key={g.id ?? g}>{groupTitle(g)} <button type="button" className="an-btn" disabled={Boolean(busy)} onClick={() => act("rm", () => removeSenderSubscriberFromGroup(email, g.id ?? g), "Rimosso dal gruppo.")}>Rimuovi</button></p>) : <p>Nessun gruppo.</p>}
              <div className="an-toolbar">
                <label className="an-field grow"><span>Aggiungi a un gruppo</span><select value={assign} onChange={(e) => setAssign(e.target.value)}><option value="">Scegli…</option>{groups.filter((g) => !mineIds.includes(String(g.id))).map((g) => <option key={g.id} value={g.id}>{groupTitle(g)}</option>)}</select></label>
                <button type="button" className="an-btn" disabled={!assign || Boolean(busy)} onClick={() => act("add", () => addSenderSubscriberToGroup(email, assign), "Aggiunto al gruppo.").then(() => setAssign(""))}>Aggiungi</button>
              </div>
            </section>
            {events && ["got", "opened", "clicked"].some((k) => events?.email?.[k]?.length) ? (
              <section className="an-box" aria-label="Eventi email">
                <b>Eventi email</b>
                {[["got", "Ricevute"], ["opened", "Aperte"], ["clicked", "Click"]].map(([k, label]) => (events?.email?.[k]?.length ? <p key={k}><b>{label}</b> ({events.email[k].length}): {events.email[k].slice(0, 5).map((e) => str(e.campaign_title ?? e.title ?? e.subject ?? e.created ?? "")).filter(Boolean).join(" · ") || "—"}</p> : null))}
              </section>
            ) : null}
            {note ? <Notice>{note}</Notice> : null}
            <div className="an-actions"><button type="button" className="an-btn danger" disabled={Boolean(busy)} onClick={() => setConfirm(true)}>Elimina iscritto</button></div>
          </div>
        ) : null}
      </DetailPanel>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Eliminare l'iscritto?" danger confirmLabel="Elimina" onConfirm={async () => { unwrap(await deleteSenderSubscriber(email)); await onChanged(); onClose() }}>
        {email} viene eliminato da Sender.
      </ConfirmDialog>
    </>
  )
}

export function SubscribersTab() {
  const [page, setPage] = useState(1)
  const [rows, setRows] = useState(null)
  const [more, setMore] = useState(false)
  const [failed, setFailed] = useState(false)
  const [groups, setGroups] = useState([])
  const [groupsFailed, setGroupsFailed] = useState(false)
  const [filters, setFilters] = useState(NO_FILTERS)
  const [results, setResults] = useState(null) // null = not searching
  const [searching, setSearching] = useState(false)
  const [creating, setCreating] = useState(false)
  const [selected, setSelected] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    listSenderGroups().then((r) => {
      if (r?.error) { setGroupsFailed(true); return }
      setGroups(listOf(r))
    }).catch(() => setGroupsFailed(true))
  }, [])

  useEffect(() => {
    let live = true
    setFailed(false)
    listSenderSubscribers({ per_page: PAGE, page }).then((res) => {
      if (!live) return
      if (res?.error) { setFailed(true); return }
      setRows(listOf(res)); setMore(hasMorePages(res, page, PAGE))
    }).catch(() => live && setFailed(true))
    return () => { live = false }
  }, [page, reloadKey])

  const hasFilters = Object.values(filters).some((v) => v.trim())

  async function search(e) {
    e.preventDefault()
    if (!hasFilters) return
    setSearching(true); setSelected(null)
    try {
      let all = []
      for (let p = 1; ; p++) {
        const res = unwrap(filters.group ? await listSenderGroupSubscribers(filters.group, { per_page: BATCH, page: p }) : await listSenderSubscribers({ per_page: BATCH, page: p }))
        all = all.concat(listOf(res))
        if (!hasMorePages(res, p, BATCH)) break
      }
      setResults(all.filter((s) => matchSubscriber(s, filters)))
    } catch { setFailed(true) } finally { setSearching(false) }
  }

  function clear() { setFilters(NO_FILTERS); setResults(null); setSelected(null) }
  const shown = results ?? rows
  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }))

  const columns = [
    { key: "email", label: "Email", primary: true, render: (s) => s.email },
    { key: "name", label: "Nome", render: (s) => subscriberName(s) || "—" },
    { key: "groups", label: "Gruppi", render: (s) => subscriberGroups(s).map(groupTitle).join(", ") || "—" },
    { key: "status", label: "Stato", render: (s) => <StatusLabel tone={statusTone(subscriberStatus(s))}>{subscriberStatus(s) || "—"}</StatusLabel> },
  ]

  return (
    <div className="an-stack">
      <form className="an-filters" onSubmit={search} role="search" aria-label="Cerca iscritti" style={{ display: "grid" }}>
        <label className="an-field"><span>Email</span><input value={filters.email} onChange={set("email")} /></label>
        <label className="an-field"><span>Nome</span><input value={filters.firstname} onChange={set("firstname")} /></label>
        <label className="an-field"><span>Cognome</span><input value={filters.lastname} onChange={set("lastname")} /></label>
        <label className="an-field"><span>Gruppo</span><select value={filters.group} onChange={set("group")}><option value="">Tutti</option>{groups.map((g) => <option key={g.id} value={String(g.id)}>{groupTitle(g)}</option>)}</select>{groupsFailed ? <span className="an-err" role="alert">I gruppi non si sono caricati.</span> : null}</label>
        <label className="an-field"><span>Stato</span><select value={filters.status} onChange={set("status")}><option value="">Tutti</option><option value="active">Attivi</option><option value="unsubscribed">Disiscritti</option></select></label>
        <div className="an-actions"><button type="submit" className="an-btn primary" disabled={!hasFilters || searching}>{searching ? "Cerco…" : "Cerca"}</button>{hasFilters || results ? <button type="button" className="an-btn" onClick={clear}>Azzera</button> : null}</div>
      </form>
      <div className="an-actions"><button type="button" className="an-btn primary" onClick={() => setCreating(true)}>Nuovo iscritto</button></div>
      {failed ? <ErrorState onRetry={() => { setFailed(false); setReloadKey((k) => k + 1) }}>Gli iscritti non si sono caricati.</ErrorState>
        : !shown || searching ? <LoadingList />
        : shown.length === 0 ? <EmptyState title={results ? "Nessun risultato" : "Nessun iscritto"}>{results ? "Cambia i filtri di ricerca." : "Aggiungi il primo iscritto."}</EmptyState>
        : (
          <>
            <DataList caption="Iscritti" columns={columns} rows={shown} getKey={(s) => s.id ?? s.email} onRowClick={(s) => setSelected(s)} />
            {results ? <p className="an-count" role="status">{results.length} risultati</p> : (
              <div className="an-pager"><span className="an-count" role="status">Pagina {page}</span>
                <div className="an-actions"><button type="button" className="an-btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Indietro</button><button type="button" className="an-btn" disabled={!more} onClick={() => setPage((p) => p + 1)}>Avanti</button></div></div>
            )}
          </>
        )}
      <CreateSheet open={creating} onOpenChange={setCreating} groups={groups} groupsFailed={groupsFailed} onCreated={async () => { clear(); setReloadKey((k) => k + 1) }} />
      <SubscriberPanel subscriber={selected} groups={groups} onClose={() => setSelected(null)} onChanged={async () => setReloadKey((k) => k + 1)} />
    </div>
  )
}
