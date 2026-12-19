"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { DataList } from "@/components/admin-next/DataList"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { Pager } from "@/components/admin-next/Pager"
import { StatusLabel } from "@/components/admin-next/StatusLabel"
import { EmptyState, ErrorState, LoadingList } from "@/components/admin-next/States"
import { Notice } from "@/components/admin-next/newsletter/shared"
import { getAllEventsAdmin } from "@/services/admin/events"
import { deleteNewsletterSignup, getNewsletterConsents, getNewsletterSignups, updateNewsletterSignup } from "@/services/admin/newsletter"
import { unwrap } from "@/lib/admin-next/api"
import { formatDateTime } from "@/lib/admin-next/format"
import { paginate } from "@/lib/admin-next/list"
import { millis } from "@/lib/admin-next/messages"
import { consentEventOptions, filterConsents, filterSignups, isActiveRow, resolveEventTitle, str } from "@/lib/admin-next/newsletter"

const when = (r) => (millis(r.timestamp) ? formatDateTime(new Date(millis(r.timestamp))) : "—")
// DataList calls getKey(row) with a single argument, so a key built from an unsupplied
// index always collides as `${email}-undefined` for rows without an id. Build the
// fallback from fields that are actually passed instead.
const rowKey = (r) => r.id ?? `${r.email}-${millis(r.timestamp)}-${r.event_id ?? r.source ?? ""}`

// Event consents (read only) and site signups (can be switched off or deleted).
export function ConsentsTab() {
  const [consents, setConsents] = useState(null)
  const [signups, setSignups] = useState(null)
  const [titles, setTitles] = useState({})
  const [failed, setFailed] = useState(false)
  const [source, setSource] = useState("consents") // consents | signups
  const [state, setState] = useState("in") // in | out | all
  const [query, setQuery] = useState("")
  const [eventId, setEventId] = useState("")
  const [pageNo, setPageNo] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [busyId, setBusyId] = useState("")
  const [note, setNote] = useState("")
  const [confirm, setConfirm] = useState(null)

  const load = useCallback(async () => {
    setFailed(false)
    try {
      const [s, c, e] = await Promise.all([getNewsletterSignups(), getNewsletterConsents(), getAllEventsAdmin()])
      unwrap(s); unwrap(c)
      setSignups(Array.isArray(s?.signups) ? s.signups : [])
      setConsents(Array.isArray(c?.consents) ? c.consents : [])
      setTitles(Array.isArray(e) ? Object.fromEntries(e.filter((x) => x.id && x.title).map((x) => [x.id, x.title])) : {})
    } catch { setFailed(true) }
  }, [])
  useEffect(() => { load() }, [load])
  useEffect(() => { setPageNo(1) }, [source, state, query, eventId])

  const base = source === "consents" ? consents : signups
  const rows = useMemo(() => {
    if (!base) return []
    const list = source === "consents" ? filterConsents(base, { query, eventId }, titles) : filterSignups(base, query)
    return list.filter((r) => (state === "all" ? true : state === "in" ? isActiveRow(r) : !isActiveRow(r)))
  }, [base, source, state, query, eventId, titles])
  const events = useMemo(() => consentEventOptions(consents ?? [], titles), [consents, titles])
  const page = paginate(rows, pageNo, pageSize)
  const counts = { in: (base ?? []).filter(isActiveRow).length, out: (base ?? []).filter((r) => !isActiveRow(r)).length }

  async function toggle(r) {
    setBusyId(r.id); setNote("")
    try { unwrap(await updateNewsletterSignup(r.id, { active: !isActiveRow(r) })); await load() } catch (e) { setNote(e.message) } finally { setBusyId("") }
  }

  const columns = source === "consents" ? [
    { key: "email", label: "Email", primary: true, render: (r) => str(r.email) || "—" },
    { key: "name", label: "Nome", render: (r) => [str(r.name), str(r.surname)].filter(Boolean).join(" ") || "—" },
    { key: "event", label: "Evento", render: (r) => resolveEventTitle(r, titles) },
    { key: "date", label: "Data", render: when },
    { key: "state", label: "Stato", render: (r) => (isActiveRow(r) ? <StatusLabel tone="ok">Opt-in</StatusLabel> : <StatusLabel tone="off">Opt-out</StatusLabel>) },
  ] : [
    { key: "email", label: "Email", primary: true, render: (r) => str(r.email) || "—" },
    { key: "source", label: "Fonte", render: (r) => str(r.source) || "—" },
    { key: "date", label: "Data", render: when },
    { key: "state", label: "Stato", render: (r) => (isActiveRow(r) ? <StatusLabel tone="ok">Opt-in</StatusLabel> : <StatusLabel tone="off">Opt-out</StatusLabel>) },
    { key: "act", label: "", render: (r) => (
      <span className="an-actions">
        <button type="button" className="an-btn" disabled={busyId === r.id} onClick={() => toggle(r)}>{isActiveRow(r) ? "Metti in opt-out" : "Rimetti in opt-in"}</button>
        <button type="button" className="an-btn danger" onClick={() => setConfirm(r)}>Elimina</button>
      </span>
    ) },
  ]

  return (
    <div className="an-stack">
      <div className="an-toolbar">
        <label className="an-field"><span>Elenco</span><select value={source} onChange={(e) => setSource(e.target.value)}><option value="consents">Consensi agli eventi</option><option value="signups">Iscrizioni dal sito</option></select></label>
        <label className="an-field"><span>Stato</span><select value={state} onChange={(e) => setState(e.target.value)}><option value="in">Opt-in ({counts.in})</option><option value="out">Opt-out ({counts.out})</option><option value="all">Tutti</option></select></label>
        {source === "consents" && events.length ? <label className="an-field"><span>Evento</span><select value={eventId} onChange={(e) => setEventId(e.target.value)}><option value="">Tutti</option>{events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</select></label> : null}
        <label className="an-field grow"><span>Cerca</span><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={source === "consents" ? "Email, nome o evento" : "Email"} /></label>
      </div>
      {note ? <Notice tone="error">{note}</Notice> : null}
      {failed ? <ErrorState onRetry={load}>I dati non si sono caricati.</ErrorState> : !base ? <LoadingList />
        : page.total === 0 ? <EmptyState title="Nessun risultato">Cambia la ricerca o i filtri.</EmptyState>
        : (<><DataList caption={source === "consents" ? "Consensi agli eventi" : "Iscrizioni dal sito"} columns={columns} rows={page.rows} getKey={rowKey} /><Pager page={page} onPage={setPageNo} pageSize={pageSize} onPageSize={(s) => { setPageSize(s); setPageNo(1) }} /></>)}
      <ConfirmDialog open={Boolean(confirm)} onOpenChange={(o) => !o && setConfirm(null)} title="Eliminare l'iscrizione?" danger confirmLabel="Elimina" onConfirm={async () => { unwrap(await deleteNewsletterSignup(confirm.id)); await load() }}>
        L&apos;iscrizione di {confirm?.email} viene eliminata. Per sospendere gli invii basta metterla in opt-out.
      </ConfirmDialog>
    </div>
  )
}
