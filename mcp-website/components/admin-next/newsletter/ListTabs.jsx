"use client"

import { useCallback, useEffect, useState } from "react"
import { DataList } from "@/components/admin-next/DataList"
import { DetailPanel } from "@/components/admin-next/DetailPanel"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { EmptyState, ErrorState, LoadingList } from "@/components/admin-next/States"
import { Notice, useSenderList } from "@/components/admin-next/newsletter/shared"
import { createSenderField, createSenderGroup, deleteSenderField, deleteSenderGroup, deleteSenderSegment, listSenderFields, listSenderGroupSubscribers, listSenderGroups, listSenderSegmentSubscribers, listSenderSegments, renameSenderGroup } from "@/services/admin/sender"
import { unwrap } from "@/lib/admin-next/api"
import { FIELD_TYPES, hasMorePages, listOf, str, subscriberName } from "@/lib/admin-next/newsletter"

const title = (x) => x?.title ?? x?.name ?? ""

// Subscribers of a group or segment, read only.
function MembersPanel({ target, load, onClose }) {
  const [rows, setRows] = useState(null)
  const [page, setPage] = useState(1)
  const [more, setMore] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => { setRows(null); setPage(1) }, [target?.id])
  useEffect(() => {
    if (!target) return undefined
    let live = true
    setFailed(false)
    load(target.id, page).then((res) => { if (!live) return; if (res?.error) { setFailed(true); return } setRows(listOf(res)); setMore(hasMorePages(res, page, 25)) }).catch(() => live && setFailed(true))
    return () => { live = false }
  }, [target, page, load])
  return (
    <DetailPanel open={Boolean(target)} onOpenChange={(o) => !o && onClose()} title={target ? `Iscritti · ${title(target)}` : ""} description="Elenco degli iscritti">
      {failed ? <ErrorState>L&apos;elenco non si è caricato.</ErrorState> : !rows ? <LoadingList rows={4} /> : rows.length === 0 ? <p>Nessun iscritto.</p> : (
        <div className="an-stack">
          {rows.map((s, i) => <p key={s.id ?? i}><b>{s.email}</b> <small>{subscriberName(s)}</small></p>)}
          <div className="an-actions"><button type="button" className="an-btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Indietro</button><button type="button" className="an-btn" disabled={!more} onClick={() => setPage((p) => p + 1)}>Avanti</button></div>
        </div>
      )}
    </DetailPanel>
  )
}

function NameSheet({ open, onOpenChange, heading, initial, onSubmit, children }) {
  const [value, setValue] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setValue(initial ?? ""); setError("") } }, [open, initial])
  async function submit(e) {
    e.preventDefault()
    if (!value.trim()) { setError("Inserisci un nome"); return }
    setBusy(true); setError("")
    try { await onSubmit(value.trim()); onOpenChange(false) } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return (
    <DetailPanel open={open} onOpenChange={(o) => !busy && onOpenChange(o)} title={heading} description={heading}>
      <form className="an-stack" onSubmit={submit} noValidate>
        <label className="an-field"><span>Nome</span><input value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" /></label>
        {children}
        {error ? <Notice tone="error">{error}</Notice> : null}
        <div className="an-actions"><button type="submit" className="an-btn primary" disabled={busy}>{busy ? "Salvo…" : "Salva"}</button><button type="button" className="an-btn" disabled={busy} onClick={() => onOpenChange(false)}>Annulla</button></div>
      </form>
    </DetailPanel>
  )
}

export function GroupsTab() {
  const fetcher = useCallback(() => listSenderGroups(), [])
  const { rows, failed, load } = useSenderList(fetcher)
  const [view, setView] = useState(null)
  const [sheet, setSheet] = useState({ open: false, group: null })
  const [confirm, setConfirm] = useState(null)
  const members = useCallback((id, page) => listSenderGroupSubscribers(id, { limit: 25, page }), [])
  const columns = [
    { key: "t", label: "Gruppo", primary: true, render: (g) => title(g) },
    { key: "n", label: "Iscritti", render: (g) => str(g.recipients_count ?? g.subscribers_count ?? g.total ?? "") || "—" },
    { key: "a", label: "", render: (g) => (
      <span className="an-actions">
        <button type="button" className="an-btn" onClick={() => setView(g)}>Iscritti</button>
        <button type="button" className="an-btn" onClick={() => setSheet({ open: true, group: g })}>Rinomina</button>
        <button type="button" className="an-btn danger" onClick={() => setConfirm(g)}>Elimina</button>
      </span>
    ) },
  ]
  return (
    <div className="an-stack">
      <div className="an-actions"><button type="button" className="an-btn primary" onClick={() => setSheet({ open: true, group: null })}>Nuovo gruppo</button></div>
      {failed ? <ErrorState onRetry={load}>I gruppi non si sono caricati.</ErrorState> : !rows ? <LoadingList rows={3} /> : rows.length === 0 ? <EmptyState title="Nessun gruppo">Crea un gruppo per organizzare gli iscritti.</EmptyState> : <DataList caption="Gruppi" columns={columns} rows={rows} getKey={(g) => g.id} />}
      <NameSheet open={sheet.open} onOpenChange={(o) => setSheet((s) => ({ ...s, open: o }))} heading={sheet.group ? "Rinomina gruppo" : "Nuovo gruppo"} initial={title(sheet.group)} onSubmit={async (name) => { unwrap(sheet.group ? await renameSenderGroup(sheet.group.id, name) : await createSenderGroup(name)); await load() }} />
      <MembersPanel target={view} load={members} onClose={() => setView(null)} />
      <ConfirmDialog open={Boolean(confirm)} onOpenChange={(o) => !o && setConfirm(null)} title="Eliminare il gruppo?" danger confirmLabel="Elimina" onConfirm={async () => { unwrap(await deleteSenderGroup(confirm.id)); await load() }}>Stai per eliminare il gruppo «{title(confirm)}». Gli iscritti restano.</ConfirmDialog>
    </div>
  )
}

export function SegmentsTab() {
  const fetcher = useCallback(() => listSenderSegments(), [])
  const { rows, failed, load } = useSenderList(fetcher)
  const [view, setView] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const members = useCallback((id) => listSenderSegmentSubscribers(id), [])
  const columns = [
    { key: "t", label: "Segmento", primary: true, render: (s) => title(s) },
    { key: "n", label: "Iscritti", render: (s) => str(s.recipients_count ?? s.subscribers_count ?? s.total ?? "") || "—" },
    { key: "a", label: "", render: (s) => (<span className="an-actions"><button type="button" className="an-btn" onClick={() => setView(s)}>Iscritti</button><button type="button" className="an-btn danger" onClick={() => setConfirm(s)}>Elimina</button></span>) },
  ]
  return (
    <div className="an-stack">
      <p className="an-note">I segmenti si creano dalla dashboard di Sender. Qui si vedono e si eliminano.</p>
      {failed ? <ErrorState onRetry={load}>I segmenti non si sono caricati.</ErrorState> : !rows ? <LoadingList rows={3} /> : rows.length === 0 ? <EmptyState title="Nessun segmento" /> : <DataList caption="Segmenti" columns={columns} rows={rows} getKey={(s) => s.id} />}
      <MembersPanel target={view} load={members} onClose={() => setView(null)} />
      <ConfirmDialog open={Boolean(confirm)} onOpenChange={(o) => !o && setConfirm(null)} title="Eliminare il segmento?" danger confirmLabel="Elimina" onConfirm={async () => { unwrap(await deleteSenderSegment(confirm.id)); await load() }}>Stai per eliminare il segmento «{title(confirm)}».</ConfirmDialog>
    </div>
  )
}

export function FieldsTab() {
  const fetcher = useCallback(() => listSenderFields(), [])
  const { rows, failed, load } = useSenderList(fetcher)
  const [creating, setCreating] = useState(false)
  const [type, setType] = useState("string")
  const [confirm, setConfirm] = useState(null)
  const columns = [
    { key: "t", label: "Campo", primary: true, render: (f) => f.title },
    { key: "ty", label: "Tipo", render: (f) => f.type ?? "string" },
    { key: "a", label: "", render: (f) => <button type="button" className="an-btn danger" onClick={() => setConfirm(f)}>Elimina</button> },
  ]
  return (
    <div className="an-stack">
      <div className="an-actions"><button type="button" className="an-btn primary" onClick={() => { setType("string"); setCreating(true) }}>Nuovo campo</button></div>
      {failed ? <ErrorState onRetry={load}>I campi non si sono caricati.</ErrorState> : !rows ? <LoadingList rows={3} /> : rows.length === 0 ? <EmptyState title="Nessun campo personalizzato" /> : <DataList caption="Campi" columns={columns} rows={rows} getKey={(f) => f.id} />}
      <NameSheet open={creating} onOpenChange={setCreating} heading="Nuovo campo" initial="" onSubmit={async (name) => { unwrap(await createSenderField({ title: name, type })); await load() }}>
        <label className="an-field"><span>Tipo</span><select value={type} onChange={(e) => setType(e.target.value)}>{FIELD_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
      </NameSheet>
      <ConfirmDialog open={Boolean(confirm)} onOpenChange={(o) => !o && setConfirm(null)} title="Eliminare il campo?" danger confirmLabel="Elimina" onConfirm={async () => { unwrap(await deleteSenderField(confirm.id)); await load() }}>Il campo «{confirm?.title}» viene rimosso da tutti gli iscritti in Sender.</ConfirmDialog>
    </div>
  )
}
