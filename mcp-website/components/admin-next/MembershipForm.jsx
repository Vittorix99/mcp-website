"use client"

import { useEffect, useState } from "react"
import * as Dialog from "@radix-ui/react-dialog"
import { detectEmailTypo } from "@/lib/emailValidation"
import { maskBirthdate } from "@/lib/admin-next/participants"
import { EMPTY_MEMBERSHIP, membershipPayload, membershipToForm, validateMembership } from "@/lib/admin-next/memberships"
import { MERGE_FIELDS, defaultMergeChoices, mergeChoicesPayload } from "@/lib/membership-merge.cjs"

// Una riga per dato: si sceglie quale dei due profili vince (mai un valore nuovo).
function MergeChoices({ preview, choices, onChange }) {
  return (
    <table className="an-table">
      <thead>
        <tr><th>Dato</th><th>Profilo trovato</th><th>Profilo che stai modificando</th></tr>
      </thead>
      <tbody>
        {MERGE_FIELDS.map(([field, label]) => {
          const lockedSide = field === "email" ? preview.email_locked : null
          return (
            <tr key={field}>
              <td><b>{label}</b></td>
              {["source", "target"].map((side) => (
                <td key={side}>
                  <label className="an-check">
                    <input
                      type="radio"
                      name={`merge-${field}`}
                      checked={choices[field] === side}
                      disabled={Boolean(lockedSide) && lockedSide !== side}
                      onChange={() => onChange(field, side)}
                    />{" "}
                    {preview[side]?.[field] || "—"}
                  </label>
                </td>
              ))}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function Field({ label, error, hint, children }) {
  return (
    <label className="an-field">
      <span>{label}</span>
      {children}
      {hint ? <small>{hint}</small> : null}
      {error ? <span className="an-err" role="alert">{error}</span> : null}
    </label>
  )
}

// Create or edit a membership card. `member` set = edit.
// `onSubmit(payload)` throws to keep the dialog open. When the server says the new
// email already belongs to another member, the error carries `conflict` and the
// dialog offers the merge (`onMerge(conflict)`).
export function MembershipForm({ open, onOpenChange, member, onSubmit, onMerge }) {
  const editing = Boolean(member)
  const [form, setForm] = useState(EMPTY_MEMBERSHIP)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState("")
  const [conflict, setConflict] = useState(null)
  const [choices, setChoices] = useState({})
  const preview = conflict?.preview || null

  useEffect(() => {
    setChoices(preview ? defaultMergeChoices(preview) : {})
  }, [preview])

  useEffect(() => {
    if (!open) return
    setForm(member ? membershipToForm(member) : EMPTY_MEMBERSHIP)
    setErrors({})
    setSubmitError("")
    setConflict(null)
  }, [open, member])

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value }))
  const typo = detectEmailTypo(form.email || "")

  async function submit(e) {
    e.preventDefault()
    const found = validateMembership(form)
    setErrors(found)
    if (Object.keys(found).length) return
    setBusy(true)
    setSubmitError("")
    try {
      const original = member ? membershipToForm(member) : null
      const payload = membershipPayload(form, original)
      if (original && Object.keys(payload).length === 0) { onOpenChange(false); return }
      await onSubmit(payload)
      onOpenChange(false)
    } catch (err) {
      if (err?.conflict) setConflict(err.conflict)
      else setSubmitError(err?.message || "Salvataggio non riuscito.")
    } finally {
      setBusy(false)
    }
  }

  async function merge() {
    setBusy(true)
    setSubmitError("")
    try { await onMerge(conflict, preview ? mergeChoicesPayload(preview, choices) : {}); onOpenChange(false) } catch (err) { setSubmitError(err?.message || "Unione non riuscita.") } finally { setBusy(false) }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <Dialog.Portal>
        <Dialog.Overlay className="an-tokens an-overlay" />
        <Dialog.Content className="an-tokens an-panel" aria-describedby={undefined}>
          <div className="an-sheet-head">
            <Dialog.Title asChild><h2>{editing ? "Modifica socio" : "Nuovo socio"}</h2></Dialog.Title>
            <Dialog.Close className="an-btn" disabled={busy}>Chiudi</Dialog.Close>
          </div>
          <form className="an-sheet-body" onSubmit={submit} noValidate>
            <div className="an-form">
              <Field label="Nome" error={errors.name}><input value={form.name} onChange={set("name")} aria-invalid={Boolean(errors.name)} autoComplete="off" /></Field>
              <Field label="Cognome" error={errors.surname}><input value={form.surname} onChange={set("surname")} aria-invalid={Boolean(errors.surname)} autoComplete="off" /></Field>
              <div className="wide">
                <Field label="Email" error={errors.email} hint={typo ? `Hai scritto «${typo.typedDomain}». Intendevi «${typo.suggestedDomain}»?` : undefined}>
                  <input type="email" value={form.email} onChange={set("email")} aria-invalid={Boolean(errors.email)} autoComplete="off" />
                </Field>
              </div>
              <Field label="Telefono"><input type="tel" value={form.phone} onChange={set("phone")} autoComplete="off" /></Field>
              <Field label="Data di nascita" error={errors.birthdate}><input inputMode="numeric" placeholder="GG-MM-AAAA" value={form.birthdate} onChange={(e) => setForm((f) => ({ ...f, birthdate: maskBirthdate(e.target.value) }))} aria-invalid={Boolean(errors.birthdate)} /></Field>
              {editing ? (
                <>
                  <Field label="Data iscrizione"><input type="date" value={form.start_date} onChange={set("start_date")} /></Field>
                  <label className="an-check"><input type="checkbox" checked={Boolean(form.subscription_valid)} onChange={set("subscription_valid")} /> Tessera valida</label>
                </>
              ) : (
                <label className="an-check wide"><input type="checkbox" checked={Boolean(form.send_card_on_create)} onChange={set("send_card_on_create")} /> Invia la tessera al salvataggio</label>
              )}
            </div>
            {conflict ? (
              <div className="an-note" role="alert" style={{ border: "2px solid var(--an-ink)", background: "var(--an-white)" }}>
                <b>Questa email è già di un altro socio{conflict.name ? ` (${conflict.name})` : ""}.</b>
                <p>Unendo i due profili, acquisti ed eventi partecipati vengono riuniti in un solo socio. Non si può annullare. Scegli quali dati restano.</p>
                {preview ? <MergeChoices preview={preview} choices={choices} onChange={(field, side) => setChoices((c) => ({ ...c, [field]: side }))} /> : null}
                {preview?.email_locked ? <p><small>L&apos;email resta quella del profilo con l&apos;account: serve per il login.</small></p> : null}
                {preview?.blocked ? <p role="alert"><b>Tutti e due i profili hanno un account diverso: serve una verifica manuale.</b></p> : null}
                <div className="an-actions">
                  <button type="button" className="an-btn primary" disabled={busy || Boolean(preview?.blocked)} onClick={merge}>{busy ? "Unisco…" : "Unisci i profili"}</button>
                  <button type="button" className="an-btn" disabled={busy} onClick={() => setConflict(null)}>Annulla</button>
                </div>
              </div>
            ) : null}
            {submitError ? <p className="an-note" role="alert" style={{ border: "2px solid var(--an-red)", background: "var(--an-white)", fontWeight: 700 }}>{submitError}</p> : null}
            <div className="an-actions">
              <button type="submit" className="an-btn primary" disabled={busy}>{busy ? "Salvo…" : editing ? "Aggiorna" : "Crea socio"}</button>
              <button type="button" className="an-btn" disabled={busy} onClick={() => onOpenChange(false)}>Annulla</button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
