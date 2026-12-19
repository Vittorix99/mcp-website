"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import * as Dialog from "@radix-ui/react-dialog"
import { useAdminList } from "@/hooks/use-admin-list"
import { matchesQuery } from "@/lib/admin-next/list"
import { LINKED_LOCKED, PAYMENT_OPTIONS, applyPaymentMethod, isLinked, isOmaggio, maskBirthdate, ticketOnCreate, validateParticipant } from "@/lib/admin-next/participants"

const NO_CARDS = []
const EMPTY = { name: "", surname: "", email: "", phone: "", birthdate: "", gender: "", price: "", payment_method: "", riduzione: false, send_ticket_on_create: false }

function Field({ label, error, children }) {
  return (
    <label className="an-field">
      <span>{label}</span>
      {children}
      {error ? <span className="an-err" role="alert">{error}</span> : null}
    </label>
  )
}

// Add or edit one participant. `initial` set = edit; `preset` pre-fills a new one (omaggio).
// Adding can start from a membership card.
export function ParticipantForm({ open, onOpenChange, initial, preset, defaultPrice, onSubmit, check, onRetry }) {
  const editing = Boolean(initial)
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState("")
  const [cardQuery, setCardQuery] = useState("")
  // The cards (a long list) are requested only once the user starts searching for one, through the shared cache.
  const wantCards = open && !editing && cardQuery.trim().length > 0
  const cardsList = useAdminList("memberships", "all", { enabled: wantCards })
  const cards = cardsList.data ?? NO_CARDS
  const cardsFailed = wantCards && cardsList.failed && !cardsList.data
  const cardsLoading = wantCards && !cardsList.data && !cardsList.failed
  const locked = editing && isLinked(initial)

  // A price that arrives later must not reset what was already typed.
  const priceRef = useRef(defaultPrice)
  priceRef.current = defaultPrice

  useEffect(() => {
    if (!open) return
    setErrors({})
    setSubmitError("")
    setCardQuery("")
    setForm(editing ? { ...EMPTY, ...initial, price: initial.price ?? "", send_ticket_on_create: false } : { ...EMPTY, price: priceRef.current ?? "", ...preset })
  }, [open, editing, initial, preset])

  const matches = useMemo(
    () => (cardQuery.trim() ? cards.filter((c) => matchesQuery({ ...c, full: `${c.name ?? ""} ${c.surname ?? ""}` }, cardQuery, ["full", "email"])).slice(0, 6) : []),
    [cards, cardQuery],
  )

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value }))
  const lock = (key) => locked && LINKED_LOCKED.includes(key)
  const setMethod = (e) => setForm((f) => applyPaymentMethod(f, e.target.value, editing ? (Number(initial.price) > 0 ? initial.price : "") : defaultPrice))

  function pickCard(card) {
    setForm((f) => ({ ...f, name: card.name ?? "", surname: card.surname ?? "", email: card.email ?? "", phone: card.phone ?? "", birthdate: card.birthdate ?? "", membership_id: card.id }))
    setCardQuery("")
  }

  async function submit(e) {
    e.preventDefault()
    if (check) return
    const found = validateParticipant(form, { creating: !editing, leavingGift: editing && isOmaggio(initial) })
    setErrors(found)
    if (Object.keys(found).length) return
    setBusy(true)
    setSubmitError("")
    try {
      await onSubmit(editing ? form : { ...form, send_ticket_on_create: ticketOnCreate(form) })
      onOpenChange(false)
    } catch (err) {
      setSubmitError(err?.message || "Salvataggio non riuscito.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <Dialog.Portal>
        <Dialog.Overlay className="an-tokens an-overlay" />
        <Dialog.Content className="an-tokens an-panel" aria-describedby={undefined}>
          <div className="an-sheet-head">
            <Dialog.Title asChild><h2>{editing ? "Modifica partecipante" : preset?.payment_method === "omaggio" ? "Aggiungi omaggio" : "Aggiungi partecipante"}</h2></Dialog.Title>
            <Dialog.Close className="an-btn" disabled={busy}>Chiudi</Dialog.Close>
          </div>
          <form className="an-sheet-body" onSubmit={submit} noValidate>
            {!editing ? (
              <div className="an-field">
                <span>Parti da una tessera (facoltativo)</span>
                <input type="search" value={cardQuery} onChange={(e) => setCardQuery(e.target.value)} placeholder="Nome o email del socio" />
                {cardsLoading ? <small role="status">Cerco tra i soci…</small> : null}
                {cardsFailed ? <span className="an-err" role="alert">Le tessere non si sono caricate. <button type="button" className="an-btn" onClick={() => cardsList.refresh()}>Riprova</button></span> : null}
                {matches.length ? (
                  <ul className="an-list" aria-label="Soci trovati">
                    {matches.map((c) => (
                      <li key={c.id}><button type="button" className="an-card" onClick={() => pickCard(c)}><b>{c.name} {c.surname}</b><small>{c.email}</small></button></li>
                    ))}
                  </ul>
                ) : null}
                {form.membership_id ? <small>Collegato alla tessera di {form.name} {form.surname}.</small> : null}
              </div>
            ) : null}
            {locked ? <p className="an-note">Nome, contatti e data di nascita vengono dalla tessera e non si modificano qui.</p> : null}
            {check === "loading" ? <p className="an-note" role="status">Aggiorno i dati prima di modificare…</p> : null}
            {check === "failed" ? <p className="an-note" role="alert">Non riesco a leggere i dati aggiornati: non si può salvare. <button type="button" className="an-btn" onClick={onRetry}>Riprova</button></p> : null}
            <fieldset disabled={Boolean(check)} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
            <div className="an-form">
              <Field label="Nome" error={errors.name}><input value={form.name} onChange={set("name")} disabled={lock("name")} aria-invalid={Boolean(errors.name)} autoComplete="off" /></Field>
              <Field label="Cognome" error={errors.surname}><input value={form.surname} onChange={set("surname")} disabled={lock("surname")} aria-invalid={Boolean(errors.surname)} autoComplete="off" /></Field>
              <div className="wide"><Field label="Email" error={errors.email}><input type="email" value={form.email} onChange={set("email")} disabled={lock("email")} aria-invalid={Boolean(errors.email)} autoComplete="off" /></Field></div>
              <Field label="Telefono"><input type="tel" value={form.phone} onChange={set("phone")} disabled={lock("phone")} autoComplete="off" /></Field>
              <Field label="Data di nascita" error={errors.birthdate}><input inputMode="numeric" placeholder="GG-MM-AAAA" value={form.birthdate} onChange={(e) => setForm((f) => ({ ...f, birthdate: maskBirthdate(e.target.value) }))} disabled={lock("birthdate")} aria-invalid={Boolean(errors.birthdate)} /></Field>
              <Field label="Genere">
                <select value={form.gender} onChange={set("gender")}><option value="">Non indicato</option><option value="male">Maschio</option><option value="female">Femmina</option></select>
              </Field>
              <Field label="Importo (€)" error={errors.price}><input type="number" min="0" step="0.01" value={form.price} onChange={set("price")} aria-invalid={Boolean(errors.price)} /></Field>
              <div className="wide"><Field label="Metodo di pagamento" error={errors.payment_method}>
                <select value={form.payment_method} onChange={setMethod} aria-invalid={Boolean(errors.payment_method)}>
                  <option value="">Scegli…</option>
                  {PAYMENT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field></div>
              <label className="an-check wide"><input type="checkbox" checked={Boolean(form.riduzione)} onChange={set("riduzione")} /> Riduzione</label>
              {!editing && form.payment_method !== "omaggio" ? <label className="an-check wide"><input type="checkbox" checked={Boolean(form.send_ticket_on_create)} onChange={set("send_ticket_on_create")} /> Invia il biglietto al salvataggio</label> : null}
            </div>
            </fieldset>
            {submitError ? <p className="an-note" role="alert" style={{ border: "2px solid var(--an-red)", background: "var(--an-white)", fontWeight: 700 }}>{submitError}</p> : null}
            <div className="an-actions">
              <button type="submit" className="an-btn primary" disabled={busy || Boolean(check)}>{busy ? "Salvo…" : "Salva"}</button>
              <button type="button" className="an-btn" disabled={busy} onClick={() => onOpenChange(false)}>Annulla</button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
