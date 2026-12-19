"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import * as Dialog from "@radix-ui/react-dialog"
import { DataList } from "@/components/admin-next/DataList"
import { DetailPanel, Facts } from "@/components/admin-next/DetailPanel"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { StatusLabel } from "@/components/admin-next/StatusLabel"
import { EmptyState, ErrorState, LoadingList } from "@/components/admin-next/States"
import { createDiscountCode, disableDiscountCode, listDiscountCodes, updateDiscountCode } from "@/services/admin/discountCodes"
import { useAdminList } from "@/hooks/use-admin-list"
import { unwrap } from "@/lib/admin-next/api"
import { formatDateTime, formatEuro } from "@/lib/admin-next/format"
import { DISCOUNT_TYPES, EMPTY_DISCOUNT, RESTRICTIONS, buildDiscountPayload, codeLabel, codeTitle, describeDiscount, isActive, isMembersOnly, restrictedTo, toCsv, usage, usageLabel, validateDiscount } from "@/lib/admin-next/discount-codes"

function stateOf(code) {
  if (usage(code).exhausted) return { tone: "bad", text: "Esaurito" }
  if (!isActive(code)) return { tone: "off", text: "Disabilitato" }
  return { tone: "ok", text: "Attivo" }
}

function download(name, rows) {
  const blob = new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

function NewCodeDialog({ open, onOpenChange, onCreate }) {
  const [form, setForm] = useState(EMPTY_DISCOUNT)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState("")
  useEffect(() => { if (open) { setForm(EMPTY_DISCOUNT); setErrors({}); setSubmitError("") } }, [open])
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: key === "code" ? e.target.value.toUpperCase() : e.target.value }))

  async function submit(e) {
    e.preventDefault()
    const found = validateDiscount(form)
    setErrors(found)
    if (Object.keys(found).length) return
    setBusy(true)
    setSubmitError("")
    try { await onCreate(buildDiscountPayload(form)); onOpenChange(false) } catch (err) { setSubmitError(err.message) } finally { setBusy(false) }
  }

  const Err = ({ k }) => (errors[k] ? <span className="an-err" role="alert">{errors[k]}</span> : null)
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <Dialog.Portal>
        <Dialog.Overlay className="an-tokens an-overlay" />
        <Dialog.Content className="an-tokens an-modal" aria-describedby={undefined}>
          <div className="an-sheet-head"><Dialog.Title asChild><h2>Nuovo codice sconto</h2></Dialog.Title><Dialog.Close className="an-btn" disabled={busy}>Chiudi</Dialog.Close></div>
          <form className="an-sheet-body" onSubmit={submit} noValidate>
            <div className="an-form">
              {form.restriction !== "members_only" ? <div className="wide"><label className="an-field"><span>Codice</span><input value={form.code} onChange={set("code")} autoComplete="off" aria-invalid={Boolean(errors.code)} /><Err k="code" /></label></div> : null}
              <label className="an-field"><span>Tipo di sconto</span><select value={form.discountType} onChange={set("discountType")}>{DISCOUNT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></label>
              <label className="an-field"><span>Valore</span><input type="number" min="0.01" step="0.01" value={form.discountValue} onChange={set("discountValue")} aria-invalid={Boolean(errors.discountValue)} /><Err k="discountValue" /></label>
              <label className="an-field"><span>Utilizzi massimi</span><input type="number" min="1" step="1" value={form.maxUses} onChange={set("maxUses")} aria-invalid={Boolean(errors.maxUses)} /><Err k="maxUses" /></label>
              <label className="an-field"><span>Restrizione</span><select value={form.restriction} onChange={set("restriction")}>{RESTRICTIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select></label>
              {form.restriction === "members_only" ? <p className="an-note wide">Si applica automaticamente a chi risulta socio attivo al momento dell&apos;acquisto, finché non si raggiungono gli utilizzi massimi.</p> : null}
              {form.restriction === "membership" ? <div className="wide"><label className="an-field"><span>ID tessera</span><input value={form.restrictedMembershipId} onChange={set("restrictedMembershipId")} /><Err k="restrictedMembershipId" /></label></div> : null}
              {form.restriction === "email" ? <div className="wide"><label className="an-field"><span>Email</span><input type="email" value={form.restrictedEmail} onChange={set("restrictedEmail")} /><Err k="restrictedEmail" /></label></div> : null}
            </div>
            {submitError ? <p className="an-note" role="alert" style={{ border: "2px solid var(--an-red)", background: "var(--an-white)", fontWeight: 700 }}>{submitError}</p> : null}
            <div className="an-actions"><button type="submit" className="an-btn primary" disabled={busy}>{busy ? "Creo…" : "Crea codice"}</button><button type="button" className="an-btn" disabled={busy} onClick={() => onOpenChange(false)}>Annulla</button></div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function CodePanel({ code, eventId, onClose, onChanged }) {
  // Only this event's purchases and participants are requested, through the shared cache.
  const purchasesList = useAdminList("purchases", code ? eventId : "")
  const peopleList = useAdminList("participants", code ? eventId : "")
  const codeId = code?.id
  const purchases = useMemo(() => (purchasesList.data ? purchasesList.data.filter((x) => (x.discountCodeId ?? x.discount_code_id) === codeId) : null), [purchasesList.data, codeId])
  const participants = useMemo(() => (peopleList.data ? peopleList.data.filter((x) => (x.discountCodeId ?? x.discount_code_id) === codeId) : null), [peopleList.data, codeId])
  const usageFailed = (purchasesList.failed && !purchasesList.data) || (peopleList.failed && !peopleList.data)
  // null = untouched: the field follows the server value, and only a typed value can be saved.
  const [draft, setMaxUses] = useState(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [confirmOff, setConfirmOff] = useState(false)

  useEffect(() => {
    setMessage("")
    setMaxUses(null)
  }, [code?.id])

  const discountTotal = useMemo(() => (purchases ?? []).reduce((s, p) => s + Number(p.discountAmount ?? p.discount_amount ?? 0), 0), [purchases])
  const paidTotal = useMemo(() => (purchases ?? []).reduce((s, p) => s + Number(p.amount_total || 0), 0), [purchases])
  if (!code) return null
  const st = stateOf(code)
  const maxUses = draft ?? String(usage(code).max)

  async function save(patch, okText) {
    setBusy(true)
    setMessage("")
    try { unwrap(await updateDiscountCode(code.id, patch)); setMessage(okText); await onChanged(); if ("maxUses" in patch) setMaxUses(null) } catch (e) { setMessage(e.message) } finally { setBusy(false) }
  }

  const fileName = isMembersOnly(code) ? "sconto_socie" : code.code
  const exportPurchases = () => download(`acquisti_${fileName}.csv`, [
    ["Data", "Nome pagante", "Email", "Importo originale", "Sconto", "Importo pagato", "ID Acquisto"],
    ...(purchases ?? []).map((p) => {
      const d = Number(p.discountAmount ?? p.discount_amount ?? 0), paid = Number(p.amount_total || 0)
      return [formatDateTime(p.timestamp), `${p.payer_name || ""} ${p.payer_surname || ""}`.trim(), p.payer_email || "", (paid + d).toFixed(2), d.toFixed(2), paid.toFixed(2), p.id]
    }),
  ])
  const exportParticipants = () => download(`partecipanti_${fileName}.csv`, [
    ["Nome", "Cognome", "Email", "Prezzo originale", "Prezzo scontato", "Data acquisto"],
    ...(participants ?? []).map((p) => [p.name || "", p.surname || "", p.email || "", Number(p.priceOriginal ?? p.price_original ?? 0).toFixed(2), Number(p.price || 0).toFixed(2), formatDateTime(p.createdAt ?? p.created_at)]),
  ])

  return (
    <>
      <DetailPanel open onOpenChange={(o) => !o && onClose()} title={isMembersOnly(code) ? "Sconto socie/i (automatico)" : code.code} description={describeDiscount(code)}>
        <div className="an-stack">
          <Facts items={[
            ["Sconto", describeDiscount(code)],
            ["Stato", <StatusLabel key="s" tone={st.tone}>{st.text}</StatusLabel>],
            ["Usi", usageLabel(code)],
            ["Riservato a", restrictedTo(code)],
            ["Acquisti collegati", purchases ? String(purchases.length) : "…"],
            ["Sconto concesso", purchases ? formatEuro(discountTotal) : "…"],
            ["Incassato con il codice", purchases ? formatEuro(paidTotal) : "…"],
          ]} />
          <div className="an-box">
            <label className="an-field"><span>Utilizzi massimi</span><input type="number" min="1" step="1" value={maxUses} onChange={(e) => setMaxUses(e.target.value)} /></label>
            <div className="an-actions">
              <button type="button" className="an-btn primary" disabled={busy || draft === null || !(Number.parseInt(draft, 10) >= 1) || Number(draft) === usage(code).max} onClick={() => save({ maxUses: Number.parseInt(maxUses, 10) }, "Utilizzi aggiornati.")}>Salva utilizzi</button>
              {isActive(code)
                ? <button type="button" className="an-btn danger" disabled={busy} onClick={() => setConfirmOff(true)}>Disabilita</button>
                : <button type="button" className="an-btn" disabled={busy} onClick={() => save({ isActive: true }, "Codice riattivato.")}>Riattiva</button>}
            </div>
            {message ? <p role="status">{message}</p> : null}
          </div>
          <div className="an-actions">
            <button type="button" className="an-btn" disabled={!purchases?.length} onClick={exportPurchases}>Esporta acquisti (CSV)</button>
            <button type="button" className="an-btn" disabled={!participants?.length} onClick={exportParticipants}>Esporta partecipanti (CSV)</button>
          </div>
          {usageFailed ? <p className="an-note" role="alert">Utilizzo del codice: non disponibile. <button type="button" className="an-btn" onClick={() => { purchasesList.refresh(); peopleList.refresh() }}>Riprova</button></p>
            : purchasesList.failed || peopleList.failed ? <p className="an-note" role="alert">Dati non aggiornati: i numeri del codice possono essere vecchi. <button type="button" className="an-btn" onClick={() => { purchasesList.refresh(); peopleList.refresh() }}>Riprova</button></p>
            : purchases && !purchases.length ? <p className="an-note">Nessun acquisto ha usato questo codice.</p> : null}
        </div>
      </DetailPanel>
      <ConfirmDialog open={confirmOff} onOpenChange={setConfirmOff} title={`Disabilitare il codice ${codeTitle(code)}?`} danger confirmLabel="Disabilita" onConfirm={async () => { unwrap(await disableDiscountCode(code.id)); await onChanged() }}>
        Il codice non si potrà più usare. Gli acquisti già fatti restano. Puoi riattivarlo dopo.
      </ConfirmDialog>
    </>
  )
}

export function DiscountCodes({ eventId }) {
  const [codes, setCodes] = useState(null)
  const [failed, setFailed] = useState(false)
  const [creating, setCreating] = useState(false)
  const [selectedId, setSelectedId] = useState(null)

  const load = useCallback(async () => {
    setFailed(false)
    try { const res = unwrap(await listDiscountCodes(eventId)); setCodes(Array.isArray(res) ? res : []) } catch { setFailed(true) }
  }, [eventId])
  useEffect(() => { load() }, [load])

  const columns = [
    { key: "code", label: "Codice", primary: true, render: (c) => codeLabel(c) },
    { key: "discount", label: "Sconto", render: (c) => describeDiscount(c) },
    { key: "usage", label: "Usi", render: (c) => usageLabel(c) },
    { key: "restricted", label: "Riservato a", render: (c) => restrictedTo(c) },
    { key: "state", label: "Stato", render: (c) => { const s = stateOf(c); return <StatusLabel tone={s.tone}>{s.text}</StatusLabel> } },
  ]

  return (
    <div className="an-stack">
      <div className="an-actions"><button type="button" className="an-btn primary" onClick={() => setCreating(true)}>Nuovo codice</button></div>
      {failed ? <ErrorState onRetry={load}>I codici non si sono caricati.</ErrorState>
        : !codes ? <LoadingList rows={3} />
        : codes.length === 0 ? <EmptyState title="Nessun codice sconto">Crea un codice per questo evento.</EmptyState>
        : <DataList caption="Codici sconto" columns={columns} rows={codes} getKey={(c) => c.id} onRowClick={(c) => setSelectedId(c.id)} />}
      <NewCodeDialog open={creating} onOpenChange={setCreating} onCreate={async (payload) => { unwrap(await createDiscountCode(eventId, payload)); await load() }} />
      <CodePanel code={codes?.find((c) => c.id === selectedId) ?? null} eventId={eventId} onClose={() => setSelectedId(null)} onChanged={load} />
    </div>
  )
}
