"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import * as Dialog from "@radix-ui/react-dialog"
import { useAdminList } from "@/hooks/use-admin-list"
import { matchesQuery } from "@/lib/admin-next/list"
import { LINKED_LOCKED, PAYMENT_OPTIONS, applyPaymentMethod, cardOutcome, createMembershipFields, isLinked, isOmaggio, maskBirthdate, sameOutcome, ticketOnCreate, validateParticipant } from "@/lib/admin-next/participants"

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

const cardName = (c) => `${c.name ?? ""} ${c.surname ?? ""}`.trim() || c.id

// What saving with "Includi tesseramento" will do to the membership records.
function CardPlan({ outcome }) {
  const year = new Date().getUTCFullYear()
  if (!outcome) return <p className="an-note" role="status">Controllo le tessere…</p>
  const { kind, card, by } = outcome
  const who = card ? `${cardName(card)} (${card.email || card.phone}, ID ${card.id}), trovata per ${by}` : ""
  return (
    <p className="an-note" role={kind === "active" ? "alert" : "status"}>
      {kind === "incomplete" ? "Scrivi email o telefono per sapere che cosa succede alla tessera."
        : kind === "new" ? `Salvando verrà creata una NUOVA tessera valida fino al 31/12/${year}, con pass wallet e accesso socio. La tessera non viene inviata per email.`
        : kind === "renew" ? `Salvando verrà RINNOVATA fino al 31/12/${year} la tessera di ${who}. Il pass wallet attuale viene annullato (non ne viene creato uno nuovo). La tessera non viene inviata per email.`
        : `Socio già attivo: ${who}. Il tesseramento non si può includere: togli la spunta (il partecipante viene collegato a questa tessera).`}
    </p>
  )
}

// Add or edit one participant. `initial` set = edit; `preset` pre-fills a new one (omaggio).
// Adding can start from a membership card; editing can link one to a participant without it.
export function ParticipantForm({ open, onOpenChange, initial, preset, defaultPrice, onSubmit, check, onRetry }) {
  const editing = Boolean(initial)
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState("")
  const [cardQuery, setCardQuery] = useState("")
  const [link, setLink] = useState(null) // edit only: the card chosen to be linked
  const [linkConfirmed, setLinkConfirmed] = useState(false)
  const locked = editing && isLinked(initial)
  const includeCard = !editing && !form.membership_id && Boolean(form.membership_included)
  // The cards (a long list) are requested only once they are needed, through the shared cache.
  // Linking offers this year's cards, as the old admin does; a renewal must look at all of them.
  const wantCards = open && !locked && (includeCard || cardQuery.trim().length > 0)
  const cardsList = useAdminList("memberships", editing ? String(new Date().getFullYear()) : "all", { enabled: wantCards })
  const cards = cardsList.data ?? NO_CARDS
  const cardsFailed = wantCards && cardsList.failed && (!cardsList.data || includeCard)
  const cardsLoading = wantCards && !cardsList.data && !cardsList.failed
  // Only a list read just now may say "new" or "renewal".
  const outcome = includeCard && cardsList.status === "fresh" ? cardOutcome(form, cards) : null

  // A price that arrives later must not reset what was already typed.
  const priceRef = useRef(defaultPrice)
  priceRef.current = defaultPrice

  useEffect(() => {
    if (!open) return
    setErrors({})
    setSubmitError("")
    setCardQuery("")
    setLink(null)
    setLinkConfirmed(false)
    setForm(editing ? { ...EMPTY, ...initial, price: initial.price ?? "", send_ticket_on_create: false } : { ...EMPTY, price: priceRef.current ?? "", ...preset })
  }, [open, editing, initial, preset])

  const matches = useMemo(
    () => (cardQuery.trim() ? cards.filter((c) => matchesQuery({ ...c, full: `${c.name ?? ""} ${c.surname ?? ""}` }, cardQuery, ["full", "email"])).slice(0, 6) : []),
    [cards, cardQuery],
  )

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value }))
  const lock = (key) => (locked || Boolean(link)) && LINKED_LOCKED.includes(key)
  const shown = (key) => (link ? link[key] ?? "" : form[key])
  const setMethod = (e) => setForm((f) => applyPaymentMethod(f, e.target.value, editing ? (Number(initial.price) > 0 ? initial.price : "") : defaultPrice))

  function pickCard(card) {
    if (editing) {
      setLink(card)
      setLinkConfirmed(false)
    } else setForm((f) => ({ ...f, name: card.name ?? "", surname: card.surname ?? "", email: card.email ?? "", phone: card.phone ?? "", birthdate: card.birthdate ?? "", membership_id: card.id, membership_included: false }))
    setCardQuery("")
  }

  async function submit(e) {
    e.preventDefault()
    if (check) return
    const found = validateParticipant(form, { creating: !editing, leavingGift: editing && isOmaggio(initial) })
    // A linked card replaces the identity fields, so what they hold now does not matter.
    if (link) for (const key of LINKED_LOCKED) delete found[key]
    setErrors(found)
    if (Object.keys(found).length) return
    if (link && !linkConfirmed) return setSubmitError("Conferma il collegamento della tessera, oppure annullalo.")
    if (includeCard && (!outcome || outcome.kind === "active")) return
    setBusy(true)
    setSubmitError("")
    try {
      if (includeCard) {
        const res = await cardsList.refresh()
        if (res.status !== "fresh") throw new Error("Le tessere non si sono caricate: non salvo. Riprova.")
        if (!sameOutcome(outcome, cardOutcome(form, res.data))) throw new Error("La situazione della tessera è cambiata: ricontrolla e salva di nuovo.")
      }
      await onSubmit(editing ? (link ? { ...form, membership_id: link.id } : form)
        : { ...form, ...createMembershipFields(form), send_ticket_on_create: ticketOnCreate(form) })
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
            {!locked ? (
              <div className="an-field">
                <span>{editing ? `Collega a una tessera ${new Date().getFullYear()} (facoltativo)` : "Parti da una tessera (facoltativo)"}</span>
                {editing && initial.entered ? <small>Ingresso già registrato senza tessera: il collegamento non è possibile da qui.</small> : (
                  <input type="search" aria-label="Cerca una tessera" value={cardQuery} onChange={(e) => setCardQuery(e.target.value)} placeholder="Nome o email del socio" />
                )}
                {cardsLoading ? <small role="status">Cerco tra i soci…</small> : null}
                {cardsFailed ? <span className="an-err" role="alert">Le tessere non si sono caricate. <button type="button" className="an-btn" onClick={() => cardsList.refresh()}>Riprova</button></span> : null}
                {matches.length ? (
                  <ul className="an-list" aria-label="Soci trovati">
                    {matches.map((c) => (
                      <li key={c.id}><button type="button" className="an-card" onClick={() => pickCard(c)}><b>{c.name} {c.surname}</b><small>{c.email}</small></button></li>
                    ))}
                  </ul>
                ) : null}
                {cardQuery.trim() && !cardsLoading && !cardsFailed && !matches.length ? <small>Nessuna tessera trovata.</small> : null}
                {!editing && form.membership_id ? (
                  <small>Collegato alla tessera di {form.name} {form.surname}. <button type="button" className="an-btn" onClick={() => setForm((f) => ({ ...f, membership_id: null }))}>Togli la tessera</button></small>
                ) : null}
                {link ? (
                  <div className="an-note">
                    <p style={{ overflowWrap: "anywhere" }}>Tessera scelta: <b>{cardName(link)}</b> · {link.email || "senza email"} · {link.phone || "senza telefono"} · {link.birthdate || "senza data di nascita"} · ID {link.id}</p>
                    <label className="an-check"><input type="checkbox" checked={linkConfirmed} onChange={(e) => { setLinkConfirmed(e.target.checked); setSubmitError("") }} /> Collega questa tessera: nome, contatti e data di nascita del partecipante vengono sostituiti dai suoi. Non si può scollegare da qui.</label>
                    <button type="button" className="an-btn" onClick={() => { setLink(null); setSubmitError("") }}>Annulla il collegamento</button>
                  </div>
                ) : null}
              </div>
            ) : null}
            {locked ? <p className="an-note">Nome, contatti e data di nascita vengono dalla tessera e non si modificano qui.</p> : null}
            {check === "loading" ? <p className="an-note" role="status">Aggiorno i dati prima di modificare…</p> : null}
            {check === "failed" ? <p className="an-note" role="alert">Non riesco a leggere i dati aggiornati: non si può salvare. <button type="button" className="an-btn" onClick={onRetry}>Riprova</button></p> : null}
            <fieldset disabled={Boolean(check)} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
            <div className="an-form">
              <Field label="Nome" error={errors.name}><input value={shown("name")} onChange={set("name")} disabled={lock("name")} aria-invalid={Boolean(errors.name)} autoComplete="off" /></Field>
              <Field label="Cognome" error={errors.surname}><input value={shown("surname")} onChange={set("surname")} disabled={lock("surname")} aria-invalid={Boolean(errors.surname)} autoComplete="off" /></Field>
              <div className="wide"><Field label="Email" error={errors.email}><input type="email" value={shown("email")} onChange={set("email")} disabled={lock("email")} aria-invalid={Boolean(errors.email)} autoComplete="off" /></Field></div>
              <Field label="Telefono"><input type="tel" value={shown("phone")} onChange={set("phone")} disabled={lock("phone")} autoComplete="off" /></Field>
              <Field label="Data di nascita" error={errors.birthdate}><input inputMode="numeric" placeholder="GG-MM-AAAA" value={shown("birthdate")} onChange={(e) => setForm((f) => ({ ...f, birthdate: maskBirthdate(e.target.value) }))} disabled={lock("birthdate")} aria-invalid={Boolean(errors.birthdate)} /></Field>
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
              {!editing && !form.membership_id ? <label className="an-check wide"><input type="checkbox" checked={Boolean(form.membership_included)} onChange={set("membership_included")} /> Includi tesseramento</label> : null}
              {includeCard && !cardsFailed ? <div className="wide"><CardPlan outcome={outcome} /></div> : null}
              <label className="an-check wide"><input type="checkbox" checked={Boolean(form.riduzione)} onChange={set("riduzione")} /> Riduzione</label>
              {!editing && form.payment_method !== "omaggio" ? <label className="an-check wide"><input type="checkbox" checked={Boolean(form.send_ticket_on_create)} onChange={set("send_ticket_on_create")} /> Invia il biglietto al salvataggio</label> : null}
            </div>
            </fieldset>
            {submitError ? <p className="an-note" role="alert" style={{ border: "2px solid var(--an-red)", background: "var(--an-white)", fontWeight: 700 }}>{submitError}</p> : null}
            <div className="an-actions">
              <button type="submit" className="an-btn primary" disabled={busy || Boolean(check) || (includeCard && (!outcome || outcome.kind === "active"))}>{busy ? "Salvo…" : outcome?.kind === "new" ? "Salva e crea la tessera" : outcome?.kind === "renew" ? "Salva e rinnova la tessera" : "Salva"}</button>
              <button type="button" className="an-btn" disabled={busy} onClick={() => onOpenChange(false)}>Annulla</button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
