"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { SendCheckNote } from "@/components/admin-next/SendCheckNote"
import { useSendCheck } from "@/hooks/use-send-check"
import { sendLocationToParticipant } from "@/services/admin/participants"
import { endpoints } from "@/config/endpoints"
import { safeFetch } from "@/lib/fetch"
import { canSendLocation, locationMessageOverride, normalizeLocation } from "@/lib/admin-next/entrance"
import { hasEmail, sendAllowed } from "@/lib/admin-next/participants"

// The saved location, read again every time a send dialog opens, and the text typed for this send only.
export function useSendMessage(open, eventId) {
  const [state, setState] = useState({ status: "loading", saved: null })
  const [draft, setDraft] = useState(null) // null = untouched, the saved message is shown
  const request = useRef(0)
  const load = useCallback(async () => {
    const mine = ++request.current
    setState({ status: "loading", saved: null })
    let res
    try { res = await safeFetch(`${endpoints.admin.events.getLocation}?event_id=${encodeURIComponent(eventId)}`, "GET") } catch { res = { error: true } }
    if (mine !== request.current) return
    setState(res?.error ? { status: "failed", saved: null } : { status: "ready", saved: normalizeLocation(res) })
  }, [eventId])
  useEffect(() => {
    setDraft(null)
    if (open) load()
    return () => { request.current += 1 }
  }, [open, load])
  return {
    ...state,
    draft,
    setDraft,
    retry: load,
    ready: state.status === "ready" && canSendLocation(state.saved),
    override: locationMessageOverride(draft, state.saved?.message),
  }
}

export function SendMessageField({ message }) {
  if (message.status === "loading") return <p role="status">Leggo il messaggio salvato…</p>
  if (message.status === "failed") return <p className="an-err" role="alert">La posizione salvata non si è caricata. <button type="button" className="an-btn" onClick={message.retry}>Riprova</button></p>
  return (
    <>
      {canSendLocation(message.saved) ? <p>Indirizzo salvato: <b>{message.saved.address}</b></p> : <p className="an-err" role="alert">Salva prima l&apos;indirizzo preciso per poter inviare.</p>}
      <label className="an-field">
        <span>Messaggio per questo invio</span>
        <textarea className="an-input" rows={3} value={message.draft ?? message.saved.message} onChange={(e) => message.setDraft(e.target.value)} />
        <small>Vale solo per questo invio. Se lo lasci vuoto parte quello salvato.</small>
      </label>
    </>
  )
}

// Confirmation for one location email. Confirming closes at once: the row shows the progress.
export function LocationSendDialog({ eventId, currentEventId, listEventId, participant, participants, lastUncertain, refresh, onClose, onSendOne }) {
  const [openedSent] = useState(() => Boolean(participant.location_sent))
  const { check, retry } = useSendCheck(true, refresh)
  const message = useSendMessage(true, eventId)
  const person = participants.find((p) => p.id === participant.id) ?? null
  const sentMeanwhile = !openedSent && Boolean(person?.location_sent)
  const nobody = !person || !hasEmail(person) || sentMeanwhile
  const allowed = sendAllowed({ openedFor: eventId, eventId: currentEventId, listEventId, check })
  const again = openedSent || lastUncertain

  async function send() {
    const text = message.override
    onSendOne(person, openedSent, () => sendLocationToParticipant({ eventId, participantId: participant.id, message: text }), again)
  }

  return (
    <ConfirmDialog open onOpenChange={(open) => !open && onClose()} title="Inviare la posizione?" confirmLabel={again ? "Rimanda 1 email" : "Invia 1 email"} disabled={!allowed || nobody || !message.ready} onConfirm={send}>
      <div className="an-stack">
        <SendCheckNote check={check} onRetry={retry} />
        <p>Parte <b>1 email</b> con la posizione a {(person ?? participant).name} {(person ?? participant).surname} (<span style={{ overflowWrap: "anywhere" }}>{(person ?? participant).email}</span>).{openedSent ? " L'ha già ricevuta: la riceverà di nuovo." : ""}{lastUncertain ? " L'esito dell'invio precedente è incerto: potrebbe riceverla due volte." : ""}{sentMeanwhile ? " Ora risulta già inviata: per rimandarla chiudi e riapri." : ""}</p>
        <SendMessageField message={message} />
      </div>
    </ConfirmDialog>
  )
}
