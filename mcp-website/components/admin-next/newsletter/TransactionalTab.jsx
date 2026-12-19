"use client"

import { useCallback, useEffect, useState } from "react"
import { DataList } from "@/components/admin-next/DataList"
import { DetailPanel } from "@/components/admin-next/DetailPanel"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { EmptyState, ErrorState, LoadingList } from "@/components/admin-next/States"
import { HtmlPreview, Notice, useSenderList } from "@/components/admin-next/newsletter/shared"
import { createSenderTransactionalCampaign, deleteSenderTransactionalCampaign, listSenderTransactionalCampaigns, sendSenderTransactionalCampaign } from "@/services/admin/sender"
import { unwrap } from "@/lib/admin-next/api"
import { parseVariables, validateTransactional } from "@/lib/admin-next/newsletter"

const EMPTY = { title: "", subject: "", from_name: "", from_email: "", content_html: "" }
const LABELS = { title: "Titolo", subject: "Oggetto", from_name: "Nome mittente", from_email: "Email mittente" }

function CreateSheet({ open, onOpenChange, onCreated }) {
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setForm(EMPTY); setErrors({}); setError("") } }, [open])
  async function submit(e) {
    e.preventDefault()
    const found = validateTransactional(form)
    setErrors(found)
    if (Object.keys(found).length) return
    setBusy(true); setError("")
    try { unwrap(await createSenderTransactionalCampaign(form)); await onCreated(); onOpenChange(false) } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return (
    <DetailPanel open={open} onOpenChange={(o) => !busy && onOpenChange(o)} title="Nuova email automatica" description="Crea un'email transazionale">
      <form className="an-stack" onSubmit={submit} noValidate>
        <div className="an-form">
          {Object.entries(LABELS).map(([k, label]) => (
            <label className="an-field" key={k}><span>{label}</span><input type={k === "from_email" ? "email" : "text"} value={form[k]} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} aria-invalid={Boolean(errors[k])} />{errors[k] ? <span className="an-err" role="alert">{errors[k]}</span> : null}</label>
          ))}
        </div>
        <label className="an-field"><span>Contenuto HTML</span><textarea rows={10} value={form.content_html} onChange={(e) => setForm((f) => ({ ...f, content_html: e.target.value }))} spellCheck={false} style={{ fontFamily: "monospace" }} aria-invalid={Boolean(errors.content_html)} />{errors.content_html ? <span className="an-err" role="alert">{errors.content_html}</span> : null}</label>
        <HtmlPreview html={form.content_html} height={260} />
        {error ? <Notice tone="error">{error}</Notice> : null}
        <div className="an-actions"><button type="submit" className="an-btn primary" disabled={busy}>{busy ? "Creo…" : "Crea"}</button><button type="button" className="an-btn" disabled={busy} onClick={() => onOpenChange(false)}>Annulla</button></div>
      </form>
    </DetailPanel>
  )
}

// Sends one real email. The recipient is typed by the admin each time.
function TestSheet({ campaign, onClose }) {
  const [form, setForm] = useState({ to_email: "", to_name: "", variables: "" })
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  useEffect(() => { setForm({ to_email: "", to_name: "", variables: "" }); setNote("") }, [campaign?.id])
  const vars = parseVariables(form.variables)
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.to_email.trim())

  return (
    <>
      <DetailPanel open={Boolean(campaign)} onOpenChange={(o) => !busy && !o && onClose()} title={campaign ? `Invia prova · ${campaign.title}` : ""} description="Invia un'email di prova">
        <form className="an-stack" onSubmit={(e) => { e.preventDefault(); if (vars.error) { setNote(vars.error); return } if (!validEmail) { setNote("Email del destinatario non valida"); return } setConfirm(true) }} noValidate>
          <label className="an-field"><span>Email destinatario</span><input type="email" value={form.to_email} onChange={(e) => setForm((f) => ({ ...f, to_email: e.target.value }))} autoComplete="off" /></label>
          <label className="an-field"><span>Nome destinatario (facoltativo)</span><input value={form.to_name} onChange={(e) => setForm((f) => ({ ...f, to_name: e.target.value }))} /></label>
          <label className="an-field"><span>Variabili (JSON, facoltativo)</span><textarea rows={4} value={form.variables} onChange={(e) => setForm((f) => ({ ...f, variables: e.target.value }))} spellCheck={false} style={{ fontFamily: "monospace" }} placeholder='{"nome": "Giulia"}' /></label>
          {note ? <Notice tone={note.startsWith("Email inviata") ? undefined : "error"}>{note}</Notice> : null}
          <div className="an-actions"><button type="submit" className="an-btn primary" disabled={busy}>Invia prova</button></div>
        </form>
      </DetailPanel>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Inviare l'email di prova?" confirmLabel="Invia" onConfirm={async () => {
        setBusy(true)
        try { unwrap(await sendSenderTransactionalCampaign(campaign.id, { to_email: form.to_email.trim(), to_name: form.to_name || undefined, variables: vars.value })); setNote(`Email inviata a ${form.to_email.trim()}.`) } finally { setBusy(false) }
      }}>Parte una vera email a {form.to_email.trim()}.</ConfirmDialog>
    </>
  )
}

export function TransactionalTab() {
  const fetcher = useCallback(() => listSenderTransactionalCampaigns(), [])
  const { rows, failed, load } = useSenderList(fetcher)
  const [creating, setCreating] = useState(false)
  const [test, setTest] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const columns = [
    { key: "t", label: "Titolo", primary: true, render: (c) => c.title },
    { key: "s", label: "Oggetto", render: (c) => c.subject },
    { key: "a", label: "", render: (c) => (<span className="an-actions"><button type="button" className="an-btn" onClick={() => setTest(c)}>Invia prova</button><button type="button" className="an-btn danger" onClick={() => setConfirm(c)}>Elimina</button></span>) },
  ]
  return (
    <div className="an-stack">
      <div className="an-actions"><button type="button" className="an-btn primary" onClick={() => setCreating(true)}>Nuova email automatica</button></div>
      {failed ? <ErrorState onRetry={load}>Le email automatiche non si sono caricate.</ErrorState> : !rows ? <LoadingList rows={3} /> : rows.length === 0 ? <EmptyState title="Nessuna email automatica">Crea un modello da usare nei messaggi automatici.</EmptyState> : <DataList caption="Email automatiche" columns={columns} rows={rows} getKey={(c) => c.id} />}
      <CreateSheet open={creating} onOpenChange={setCreating} onCreated={load} />
      <TestSheet campaign={test} onClose={() => setTest(null)} />
      <ConfirmDialog open={Boolean(confirm)} onOpenChange={(o) => !o && setConfirm(null)} title="Eliminare l'email automatica?" danger confirmLabel="Elimina" onConfirm={async () => { unwrap(await deleteSenderTransactionalCampaign(confirm.id)); await load() }}>Stai per eliminare «{confirm?.title}».</ConfirmDialog>
    </div>
  )
}
