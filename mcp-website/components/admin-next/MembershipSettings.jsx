"use client"

import { useEffect, useState } from "react"
import { DetailPanel } from "@/components/admin-next/DetailPanel"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { endpoints } from "@/config/endpoints"
import { safeFetch } from "@/lib/fetch"
import { getMembershipPrice, getWalletModel, setMembershipFee, setWalletModel } from "@/services/admin/memberships"
import { unwrap } from "@/lib/admin-next/api"
import { formatEuro } from "@/lib/admin-next/format"

// Same rule as the current admin: a price in the environment wins and is read-only.
const envPrice = Number.parseFloat(process.env.NEXT_PUBLIC_MEMBESHIP_PRICE ?? process.env.NEXT_MEMBESHIP_PRICE ?? "")
const ENV_LOCKED = Number.isFinite(envPrice)

function Row({ title, children }) {
  return <section className="an-box"><h3 style={{ fontSize: "1rem" }}>{title}</h3>{children}</section>
}

export function MembershipSettings({ open, onOpenChange, year, onPriceChange }) {
  const [price, setPrice] = useState(null)
  const [priceFailed, setPriceFailed] = useState(false)
  const [priceDraft, setPriceDraft] = useState("")
  const [model, setModel] = useState(null)
  const [modelFailed, setModelFailed] = useState(false)
  const [modelDraft, setModelDraft] = useState("")
  const [notes, setNotes] = useState({})
  const [busy, setBusy] = useState("")
  const [singleId, setSingleId] = useState("")
  const [allResult, setAllResult] = useState(null)
  const [confirmAll, setConfirmAll] = useState(false)

  const note = (key, text) => setNotes((n) => ({ ...n, [key]: text }))

  useEffect(() => {
    if (!open) return
    setPriceFailed(false)
    setModelFailed(false)
    if (ENV_LOCKED) {
      const value = String(year) === String(new Date().getFullYear()) ? envPrice : null
      setPrice(value); setPriceDraft(value ?? "")
    } else {
      getMembershipPrice(year).then((res) => {
        if (res?.error) { setPriceFailed(true); setPrice(null); setPriceDraft(""); return }
        const v = res?.price ?? null
        setPrice(v); setPriceDraft(v ?? "")
      }).catch(() => setPriceFailed(true))
    }
    getWalletModel().then((res) => {
      if (res?.error) { setModelFailed(true); setModel(null); setModelDraft(""); return }
      const v = typeof res?.model_id === "string" ? res.model_id.trim() : ""
      setModel(v || null); setModelDraft(v)
    }).catch(() => setModelFailed(true))
  }, [open, year])

  async function savePrice() {
    const value = Number.parseFloat(priceDraft)
    if (!Number.isFinite(value) || value < 0) { note("price", "Prezzo non valido."); return }
    setBusy("price")
    try { unwrap(await setMembershipFee(value, year)); setPrice(value); onPriceChange?.(value); note("price", "Prezzo salvato.") } catch (e) { note("price", e.message) } finally { setBusy("") }
  }

  async function saveModel() {
    if (!modelDraft.trim()) { note("model", "Inserisci l'ID del modello."); return }
    setBusy("model")
    try { unwrap(await setWalletModel(modelDraft.trim())); setModel(modelDraft.trim()); note("model", "Modello salvato.") } catch (e) { note("model", e.message) } finally { setBusy("") }
  }

  async function provisionSingle() {
    setBusy("single")
    note("single", "")
    try {
      const res = unwrap(await safeFetch(endpoints.admin.members.provisionSingle, "POST", { membership_id: singleId.trim() }))
      note("single", `Account pronto${res?.uid ? ` (UID ${res.uid})` : ""}${res?.message ? `: ${res.message}` : ""}.`)
    } catch (e) { note("single", e.message) } finally { setBusy("") }
  }

  return (
    <>
      <DetailPanel open={open} onOpenChange={onOpenChange} title="Impostazioni tessere" description="Prezzo, wallet e account dei soci">
        <div className="an-stack">
          <Row title={`Prezzo della tessera ${year}`}>
            {ENV_LOCKED ? <p className="an-note">Il prezzo è fissato nella configurazione del sito e non si cambia da qui.</p> : null}
            <p><b>{priceFailed ? "Non disponibile (errore di lettura)" : price != null ? formatEuro(price) : "Non impostato"}</b></p>
            {priceFailed ? <p className="an-err" role="alert">Il prezzo non si è caricato. Il valore mostrato non è attendibile: riapri il pannello per riprovare prima di salvare.</p> : null}
            <label className="an-field"><span>Nuovo prezzo (€)</span><input type="number" min="0" step="0.01" value={priceDraft} disabled={ENV_LOCKED} onChange={(e) => setPriceDraft(e.target.value)} /></label>
            <div className="an-actions"><button type="button" className="an-btn primary" disabled={ENV_LOCKED || busy === "price"} onClick={savePrice}>{busy === "price" ? "Salvo…" : "Salva prezzo"}</button></div>
            {notes.price ? <p role="status">{notes.price}</p> : null}
          </Row>
          <Row title="Modello wallet (Pass2U)">
            {modelFailed ? <p className="an-err" role="alert">Il modello non si è caricato. Il valore mostrato non è attendibile: riapri il pannello per riprovare prima di salvare.</p>
              : model ? <p><code>{model}</code></p> : <p className="an-note"><b>Modello non configurato.</b> Senza, le tessere non possono avere il wallet.</p>}
            <label className="an-field"><span>ID del modello</span><input value={modelDraft} onChange={(e) => setModelDraft(e.target.value)} autoComplete="off" /></label>
            <div className="an-actions"><button type="button" className="an-btn primary" disabled={busy === "model"} onClick={saveModel}>{busy === "model" ? "Salvo…" : "Salva modello"}</button></div>
            {notes.model ? <p role="status">{notes.model}</p> : null}
          </Row>
          <Row title="Account dei soci">
            <p>Crea l&apos;accesso al sito per i soci che non ce l&apos;hanno ancora.</p>
            <div className="an-actions"><button type="button" className="an-btn" disabled={busy === "all"} onClick={() => setConfirmAll(true)}>Crea account per tutti i soci</button></div>
            {allResult ? <p role="status">Creati: <b>{allResult.provisioned}</b> · Già esistenti: <b>{allResult.already_existing}</b> · Senza email: <b>{allResult.skipped_no_email}</b> · Errori: <b>{allResult.errors}</b></p> : null}
            <label className="an-field"><span>Oppure un solo socio (ID tessera)</span><input value={singleId} onChange={(e) => setSingleId(e.target.value)} autoComplete="off" /></label>
            <div className="an-actions"><button type="button" className="an-btn" disabled={busy === "single" || !singleId.trim()} onClick={provisionSingle}>{busy === "single" ? "Creo…" : "Crea account"}</button></div>
            {notes.single ? <p role="status">{notes.single}</p> : null}
          </Row>
        </div>
      </DetailPanel>
      <ConfirmDialog open={confirmAll} onOpenChange={setConfirmAll} title="Creare gli account per tutti i soci?" confirmLabel="Crea account"
        onConfirm={async () => { setBusy("all"); try { setAllResult(unwrap(await safeFetch(endpoints.admin.members.provisionAll, "POST"))) } finally { setBusy("") } }}>
        Viene creato un account per ogni socio che ne è privo. I soci senza email vengono saltati.
      </ConfirmDialog>
    </>
  )
}
