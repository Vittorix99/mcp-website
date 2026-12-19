"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { DetailPanel } from "@/components/admin-next/DetailPanel"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { createPurchase, recoverOrderEvent } from "@/services/admin/purchases"
import { unwrap } from "@/lib/admin-next/api"
import { EMPTY_MANUAL_PURCHASE, manualPurchasePayload, parseAmount, validateManualPurchase, validateOrderId } from "@/lib/admin-next/manual-purchase"
import { formatEuro } from "@/lib/admin-next/format"

const randomToken = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}${Math.random().toString(16).slice(2)}`).replaceAll("-", "").slice(0, 16).toUpperCase()

function Err({ text }) {
  return text ? <span className="an-err" role="alert">{text}</span> : null
}

// Records a purchase by hand. Only the record: no participants, no seat, no PayPal.
export function ManualPurchaseSheet({ open, onOpenChange, events, onCreated }) {
  const [form, setForm] = useState(EMPTY_MANUAL_PURCHASE)
  const [errors, setErrors] = useState({})
  const [error, setError] = useState("")
  const [confirm, setConfirm] = useState(false)
  // Generated once per opened sheet, not per confirm click: if the write succeeds but the
  // response is lost, clicking "Riprova" must reuse the same order id instead of creating
  // a second MANUAL-… record.
  const [token, setToken] = useState(randomToken)
  useEffect(() => { if (open) { setForm(EMPTY_MANUAL_PURCHASE); setErrors({}); setError(""); setConfirm(false); setToken(randomToken()) } }, [open])
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const eventTitle = events.find((e) => e.id === form.event_id)?.title ?? ""

  function review(e) {
    e.preventDefault()
    const found = validateManualPurchase(form)
    setErrors(found)
    setError("")
    if (!Object.keys(found).length) setConfirm(true)
  }

  return (
    <>
      <DetailPanel open={open} onOpenChange={onOpenChange} title="Nuovo acquisto a mano" description="Registra un acquisto fuori dal sito">
        <form className="an-stack" onSubmit={review} noValidate>
          <p className="an-note">Crea solo la riga nell&apos;elenco acquisti. Non crea partecipanti, non occupa posti e non muove soldi su PayPal. Per aggiungere una persona all&apos;evento usa Partecipanti.</p>
          <div className="an-form">
            <label className="an-field"><span>Nome</span><input value={form.payer_name} onChange={set("payer_name")} aria-invalid={Boolean(errors.payer_name)} /><Err text={errors.payer_name} /></label>
            <label className="an-field"><span>Cognome</span><input value={form.payer_surname} onChange={set("payer_surname")} aria-invalid={Boolean(errors.payer_surname)} /><Err text={errors.payer_surname} /></label>
            <label className="an-field"><span>Email</span><input type="email" value={form.payer_email} onChange={set("payer_email")} autoComplete="off" aria-invalid={Boolean(errors.payer_email)} /><Err text={errors.payer_email} /></label>
            <label className="an-field"><span>Importo in euro</span><input inputMode="decimal" value={form.amount} onChange={set("amount")} placeholder="12,50" aria-invalid={Boolean(errors.amount)} /><Err text={errors.amount} /></label>
            <label className="an-field"><span>Evento</span>
              <select value={form.event_id} onChange={set("event_id")} aria-invalid={Boolean(errors.event_id)}>
                <option value="">Scegli…</option>
                {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
              </select><Err text={errors.event_id} />
            </label>
            <label className="an-field"><span>Data e ora (vuoto = adesso)</span><input type="datetime-local" value={form.when} onChange={set("when")} aria-invalid={Boolean(errors.when)} /><Err text={errors.when} /></label>
          </div>
          {error ? <p className="an-err" role="alert">{error}</p> : null}
          <div className="an-actions"><button type="submit" className="an-btn primary">Controlla e registra</button><button type="button" className="an-btn" onClick={() => onOpenChange(false)}>Annulla</button></div>
        </form>
      </DetailPanel>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Registrare questo acquisto?" confirmLabel="Registra acquisto" onConfirm={async () => {
        unwrap(await createPurchase(manualPurchasePayload(form, token)))
        await onCreated()
        onOpenChange(false)
      }}>
        <p>{form.payer_name.trim()} {form.payer_surname.trim()} · {parseAmount(form.amount) ? formatEuro(Number(parseAmount(form.amount))) : "—"} · {eventTitle}. L&apos;acquisto resta nell&apos;elenco come «A mano» e non conta come incassato online.</p>
      </ConfirmDialog>
    </>
  )
}

// Saves an order that PayPal already captured but the site did not record.
// The server checks the capture with PayPal. It never charges or refunds.
export function RecoverOrderSheet({ open, onOpenChange, onRecovered }) {
  const [orderId, setOrderId] = useState("")
  const [error, setError] = useState("")
  const [result, setResult] = useState(null)
  const [confirm, setConfirm] = useState(false)
  useEffect(() => { if (open) { setOrderId(""); setError(""); setResult(null); setConfirm(false) } }, [open])

  function review(e) {
    e.preventDefault()
    const problem = validateOrderId(orderId)
    setError(problem)
    if (!problem) setConfirm(true)
  }

  return (
    <>
      <DetailPanel open={open} onOpenChange={onOpenChange} title="Recupera un ordine" description="Registra un ordine PayPal già pagato">
        {result ? (
          <div className="an-stack">
            <p className="an-note" role="status">{result.message ?? "Ordine recuperato."}</p>
            <div className="an-actions">
              {result.purchase_id ? <Link className="an-btn primary" href={`/admin-next/purchases?q=${encodeURIComponent(result.purchase_id)}`} onClick={() => onOpenChange(false)}>Apri l&apos;acquisto</Link> : null}
              <button type="button" className="an-btn" onClick={() => onOpenChange(false)}>Chiudi</button>
            </div>
          </div>
        ) : (
          <form className="an-stack" onSubmit={review} noValidate>
            <p className="an-note">Per un cliente che ha pagato su PayPal ma non risulta nell&apos;elenco. Il sistema controlla il pagamento con PayPal e salva acquisto e partecipanti. Non incassa e non rimborsa nulla. Se il pagamento non è completo o non corrisponde, rifiuta e non salva niente.</p>
            <label className="an-field"><span>ID ordine PayPal</span><input value={orderId} onChange={(e) => setOrderId(e.target.value)} autoComplete="off" spellCheck={false} aria-invalid={Boolean(error)} /><Err text={error} /></label>
            <div className="an-actions"><button type="submit" className="an-btn primary">Controlla e recupera</button><button type="button" className="an-btn" onClick={() => onOpenChange(false)}>Annulla</button></div>
          </form>
        )}
      </DetailPanel>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Recuperare l'ordine?" confirmLabel="Recupera ordine" onConfirm={async () => {
        const res = unwrap(await recoverOrderEvent(orderId.trim()))
        setResult(res ?? {})
        await onRecovered()
      }}>
        <p>Ordine {orderId.trim()}. Il sistema lo verifica su PayPal e, se è un pagamento completo e coerente, registra acquisto e partecipanti.</p>
      </ConfirmDialog>
    </>
  )
}
