"use client"

import { useEffect, useState } from "react"
import { EVENT_STATUS_OPTIONS, PURCHASE_MODE_OPTIONS, formState, formToPayload, validateEvent } from "@/lib/admin-next/event-form"
import { uploadEventImage } from "@/lib/admin-next/event-image"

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

// Create or edit an event. `event` set = edit (only changed fields are sent).
// `onSubmit(payload)` must throw to keep the form open with the server's message.
// `event` must be data just read from the server: the form is rebuilt whenever that object changes.
// `disabled`: the current data could not be read, nothing can be saved.
export function EventForm({ event, onSubmit, onCancel, submitLabel = "Salva", disabled = false }) {
  const [{ original, form }, setState] = useState(() => formState(event))
  const setForm = (update) => setState((s) => ({ ...s, form: update(s.form) }))
  const [file, setFile] = useState(null)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState("")

  useEffect(() => {
    setState(formState(event))
    setFile(null)
    setErrors({})
    setSubmitError("")
  }, [event])

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value }))
  const unchanged = original && !file && Object.keys(formToPayload(form, original)).length === 0

  async function submit(e) {
    e.preventDefault()
    if (disabled) return
    const found = validateEvent(form)
    setErrors(found)
    if (Object.keys(found).length) return
    setBusy(true)
    setSubmitError("")
    try {
      const payload = formToPayload(form, original)
      delete payload.image
      if (file) payload.image = await uploadEventImage(file)
      await onSubmit(payload)
    } catch (err) {
      setSubmitError(err?.message || "Salvataggio non riuscito.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="an-stack" onSubmit={submit} noValidate>
      <div className="an-form">
        <div className="wide"><Field label="Titolo" error={errors.title}><input value={form.title} onChange={set("title")} aria-invalid={Boolean(errors.title)} autoComplete="off" /></Field></div>
        <div className="wide"><Field label="Luogo (indicazione pubblica)" error={errors.locationHint}><input aria-invalid={Boolean(errors.locationHint)} value={form.locationHint} onChange={set("locationHint")} autoComplete="off" /></Field></div>
        <Field label="Data" error={errors.date}><input type="date" value={form.date} onChange={set("date")} aria-invalid={Boolean(errors.date)} /></Field>
        <Field label="Inizio" error={errors.startTime}><input type="time" value={form.startTime} onChange={set("startTime")} aria-invalid={Boolean(errors.startTime)} /></Field>
        <Field label="Fine"><input type="time" value={form.endTime} onChange={set("endTime")} /></Field>
        <Field label="Posti massimi" error={errors.maxParticipants} hint="Vuoto = nessun limite."><input inputMode="numeric" value={form.maxParticipants} onChange={set("maxParticipants")} aria-invalid={Boolean(errors.maxParticipants)} /></Field>
        <Field label="Prezzo (€)" error={errors.price}><input type="number" min="0" step="0.01" value={form.price} onChange={set("price")} aria-invalid={Boolean(errors.price)} /></Field>
        <Field label="Commissione (€)" error={errors.fee}><input type="number" min="0" step="0.01" value={form.fee} onChange={set("fee")} aria-invalid={Boolean(errors.fee)} /></Field>
        <Field label="Stato">
          <select value={form.status} onChange={set("status")}>{EVENT_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
        </Field>
        <Field label="Chi può acquistare">
          <select value={form.purchaseMode} onChange={set("purchaseMode")}>{PURCHASE_MODE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
        </Field>
        <div className="wide"><Field label="Link esterno" error={errors.external_link} hint="Se presente, l'acquisto avviene su un altro sito."><input type="url" value={form.external_link} onChange={set("external_link")} aria-invalid={Boolean(errors.external_link)} placeholder="https://" /></Field></div>
        <div className="wide"><Field label="Lineup" hint="Un nome per riga."><textarea rows={4} value={form.lineup} onChange={set("lineup")} /></Field></div>
        <div className="wide"><Field label="Note"><textarea rows={3} value={form.note} onChange={set("note")} /></Field></div>
        <div className="wide">
          <Field label="Immagine" hint={event?.image ? `Attuale: ${event.image}` : "Facoltativa."}>
            <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
        </div>
        <label className="an-check"><input type="checkbox" checked={Boolean(form.onlyFemales)} onChange={set("onlyFemales")} /> Solo donne</label>
        <label className="an-check"><input type="checkbox" checked={Boolean(form.over21Only)} onChange={set("over21Only")} /> Solo maggiori di 21 anni</label>
      </div>
      {submitError ? <p className="an-note" role="alert" style={{ border: "2px solid var(--an-red)", background: "var(--an-white)", fontWeight: 700 }}>{submitError}</p> : null}
      <div className="an-actions">
        <button type="submit" className="an-btn primary" disabled={busy || unchanged || disabled}>{busy ? "Salvo…" : submitLabel}</button>
        {onCancel ? <button type="button" className="an-btn" disabled={busy} onClick={onCancel}>Annulla</button> : null}
      </div>
    </form>
  )
}
