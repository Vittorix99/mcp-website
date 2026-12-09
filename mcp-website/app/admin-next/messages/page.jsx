"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { DataList } from "@/components/admin-next/DataList"
import { Pager } from "@/components/admin-next/Pager"
import { StatusLabel } from "@/components/admin-next/StatusLabel"
import { EmptyState, ErrorState, LoadingList } from "@/components/admin-next/States"
import { DetailPanel, Facts } from "@/components/admin-next/DetailPanel"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { useAdminFilters } from "@/hooks/use-admin-filters"
import { deleteMessage, getAllMessages, replyToMessage } from "@/services/admin/messages"
import { unwrap } from "@/lib/admin-next/api"
import { formatDateTime } from "@/lib/admin-next/format"
import { paginate } from "@/lib/admin-next/list"
import { MESSAGE_FILTER_DEFAULTS, filterMessages, fullName, messageStats, millis } from "@/lib/admin-next/messages"

const DEFAULT_SUBJECT = "Risposta al tuo messaggio"
const toast = (detail) => window.dispatchEvent(new CustomEvent("errorToast", { detail }))

export default function MessagesPage() {
  const { filters, update, reset, ready } = useAdminFilters("messages", MESSAGE_FILTER_DEFAULTS)
  const [messages, setMessages] = useState(null)
  const [failed, setFailed] = useState(false)
  const [selectedId, setSelectedId] = useState(null)
  const [checked, setChecked] = useState(() => new Set())
  const [confirm, setConfirm] = useState(null) // { ids: [...] }
  const [subject, setSubject] = useState(DEFAULT_SUBJECT)
  const [body, setBody] = useState("")
  const [replying, setReplying] = useState(false)
  const [replyNote, setReplyNote] = useState("")

  const load = useCallback(async () => {
    setFailed(false)
    try {
      const res = unwrap(await getAllMessages())
      setMessages(Array.isArray(res) ? res : [])
    } catch {
      setFailed(true)
    }
  }, [])
  useEffect(() => { load() }, [load])

  const filtered = useMemo(() => (messages ? filterMessages(messages, filters) : []), [messages, filters])
  const stats = useMemo(() => messageStats(messages), [messages])
  const page = paginate(filtered, filters.page, filters.pageSize)
  const current = messages?.find((m) => m.id === selectedId) ?? null
  const pageIds = page.rows.map((m) => m.id)
  const allChecked = pageIds.length > 0 && pageIds.every((id) => checked.has(id))
  const active = filters.answered !== "all" || filters.query.trim() !== ""

  useEffect(() => { setSubject(DEFAULT_SUBJECT); setBody(""); setReplyNote("") }, [selectedId])

  const toggle = (id) => setChecked((prev) => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next })
  const togglePage = () => setChecked((prev) => { const next = new Set(prev); pageIds.forEach((id) => (allChecked ? next.delete(id) : next.add(id))); return next })

  async function remove({ ids }) {
    const failedIds = []
    for (const id of ids) {
      try { unwrap(await deleteMessage(id)) } catch { failedIds.push(id) }
    }
    await load()
    setChecked((prev) => { const next = new Set(prev); ids.forEach((id) => next.delete(id)); return next })
    if (ids.includes(selectedId)) setSelectedId(null)
    if (failedIds.length) throw new Error(`${failedIds.length} messaggi su ${ids.length} non sono stati eliminati. Riprova.`)
  }

  async function sendReply(e) {
    e.preventDefault()
    if (!current || !body.trim()) return
    setReplying(true)
    setReplyNote("")
    try {
      unwrap(await replyToMessage({ email: current.email, subject, body, message_id: current.id }))
      setBody("")
      setReplyNote("Risposta inviata.")
      await load()
    } catch (err) {
      setReplyNote(err.message)
    } finally {
      setReplying(false)
    }
  }

  const columns = [
    { key: "sel", label: <input type="checkbox" aria-label="Seleziona i messaggi di questa pagina" checked={allChecked} onChange={togglePage} />, desktopOnly: true,
      render: (m) => <input type="checkbox" aria-label={`Seleziona il messaggio di ${fullName(m)}`} checked={checked.has(m.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(m.id)} /> },
    { key: "from", label: "Da", primary: true, render: (m) => fullName(m) },
    { key: "message", label: "Messaggio", render: (m) => <span title={m.message}>{(m.message ?? "").length > 90 ? `${m.message.slice(0, 90)}…` : m.message}</span> },
    { key: "date", label: "Data", render: (m) => (millis(m.timestamp) ? formatDateTime(new Date(millis(m.timestamp))) : "—") },
    { key: "state", label: "Stato", render: (m) => (m.answered ? <StatusLabel tone="ok">Risposto</StatusLabel> : <StatusLabel tone="todo">Da rispondere</StatusLabel>) },
  ]

  return (
    <>
      <PageHeader title="Messaggi" description="Richieste arrivate dal modulo contatti." actions={<button type="button" className="an-btn" onClick={load}>Aggiorna</button>} />
      <dl className="an-figures" aria-label="Riepilogo messaggi">
        <div><dt>Totale</dt><dd>{stats.total}</dd></div>
        <div><dt>Ultime 24 ore</dt><dd>{stats.last24h}</dd></div>
        <div><dt>Da rispondere</dt><dd>{stats.unanswered}</dd></div>
      </dl>
      <div className="an-toolbar">
        <label className="an-field grow"><span>Cerca</span><input type="search" value={filters.query} onChange={(e) => update({ query: e.target.value, page: 1 })} placeholder="Nome, cognome, email o testo" /></label>
        <label className="an-field"><span>Stato</span>
          <select value={filters.answered} onChange={(e) => update({ answered: e.target.value, page: 1 })}>
            <option value="all">Tutti</option><option value="unanswered">Da rispondere</option><option value="answered">Risposti</option>
          </select>
        </label>
        {active ? <button type="button" className="an-btn" onClick={reset}>Azzera filtri</button> : null}
      </div>
      {checked.size ? (
        <div className="an-note an-toolbar" role="status" style={{ alignItems: "center" }}>
          <b>{checked.size} selezionati</b>
          <button type="button" className="an-btn danger" onClick={() => setConfirm({ ids: [...checked] })}>Elimina selezionati</button>
          <button type="button" className="an-btn" onClick={() => setChecked(new Set())}>Deseleziona</button>
        </div>
      ) : null}

      {failed ? <ErrorState onRetry={load}>I messaggi non si sono caricati.</ErrorState>
        : !messages || !ready ? <LoadingList />
        : page.total === 0 ? <EmptyState title={messages.length ? "Nessun messaggio trovato" : "Nessun messaggio"} action={active ? <button type="button" className="an-btn" onClick={reset}>Azzera filtri</button> : null}>{messages.length ? "Cambia la ricerca o i filtri." : "I messaggi del modulo contatti compariranno qui."}</EmptyState>
        : (
          <>
            <DataList caption="Messaggi" columns={columns} rows={page.rows} getKey={(m) => m.id} secondary={(m) => m.email} onRowClick={(m) => setSelectedId(m.id)} />
            <Pager page={page} onPage={(n) => update({ page: n })} pageSize={filters.pageSize} onPageSize={(n) => update({ pageSize: n, page: 1 })} />
          </>
        )}

      <DetailPanel open={Boolean(current)} onOpenChange={(o) => !o && setSelectedId(null)} title={current ? fullName(current) : ""} description="Dettaglio del messaggio">
        {current ? (
          <div className="an-stack">
            <Facts items={[
              ["Email", current.email],
              ["Ricevuto", millis(current.timestamp) ? formatDateTime(new Date(millis(current.timestamp))) : "—"],
              ["Stato", current.answered ? <StatusLabel key="s" tone="ok">Risposto</StatusLabel> : <StatusLabel key="s" tone="todo">Da rispondere</StatusLabel>],
            ]} />
            <p className="an-box" style={{ whiteSpace: "pre-wrap" }}>{current.message}</p>
            <form className="an-box" onSubmit={sendReply}>
              <h3 style={{ fontSize: "1rem" }}>Rispondi</h3>
              <label className="an-field"><span>Oggetto</span><input value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
              <label className="an-field"><span>Testo della risposta</span><textarea rows={6} value={body} onChange={(e) => setBody(e.target.value)} /></label>
              <div className="an-actions">
                <button type="submit" className="an-btn primary" disabled={replying || !body.trim() || !current.email}>{replying ? "Invio…" : "Invia risposta"}</button>
                <button type="button" className="an-btn danger" onClick={() => setConfirm({ ids: [current.id] })}>Elimina messaggio</button>
              </div>
              {replyNote ? <p role="status">{replyNote}</p> : null}
            </form>
          </div>
        ) : null}
      </DetailPanel>

      <ConfirmDialog open={Boolean(confirm)} onOpenChange={(o) => !o && setConfirm(null)} title={confirm?.ids.length > 1 ? `Eliminare ${confirm.ids.length} messaggi?` : "Eliminare il messaggio?"} danger confirmLabel="Elimina" onConfirm={() => remove(confirm)}>
        {confirm?.ids.length > 1 ? "I messaggi selezionati vengono eliminati per sempre." : "Il messaggio viene eliminato per sempre."}
      </ConfirmDialog>
    </>
  )
}
