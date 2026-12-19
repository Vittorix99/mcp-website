"use client"

import { useState } from "react"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { SendCheckNote } from "@/components/admin-next/SendCheckNote"
import { useSendCheck } from "@/hooks/use-send-check"
import { sendOmaggioEmailsService } from "@/services/admin/participants"
import { hasEmail, sendAllowed, singleSendSkip } from "@/lib/admin-next/participants"

export function EntryTimeField({ value, onChange }) {
  return (
    <label className="an-field">
      <span>Orario di entrata (facoltativo)</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder="es. 22:00" autoComplete="off" />
      <small>Nell&apos;email compare come «Entro le …».</small>
    </label>
  )
}

// Confirmation for one omaggio email. Confirming closes at once: the row shows the progress.
// `eventId` is the event at opening; `currentEventId` / `listEventId` are what the screen shows now.
export function OmaggioEmailDialog({ eventId, currentEventId, listEventId, participant, participants, lastUncertain, entryTime, onEntryTime, refresh, onClose, onSendOne }) {
  const [openedSent] = useState(() => Boolean(participant.omaggio_email_sent))
  const { check, retry } = useSendCheck(true, refresh)
  const person = participants.find((p) => p.id === participant.id) ?? null
  const sentMeanwhile = !openedSent && Boolean(person?.omaggio_email_sent)
  const uncertain = lastUncertain || person?.omaggio_delivery_status === "uncertain"
  const nobody = !person || !hasEmail(person) || sentMeanwhile || person.omaggio_delivery_status === "sending"
  const allowed = sendAllowed({ openedFor: eventId, eventId: currentEventId, listEventId, check })

  async function send() {
    // Read before the request: what the dialog showed is what was confirmed.
    const options = { participantId: participant.id, skipAlreadySent: singleSendSkip(openedSent, uncertain) }
    onSendOne(person, openedSent, () => sendOmaggioEmailsService(eventId, entryTime.trim() || null, options), openedSent || uncertain)
  }

  return (
    <ConfirmDialog open onOpenChange={(open) => !open && onClose()} title="Inviare l'email omaggio?" confirmLabel={openedSent || uncertain ? "Rimanda 1 email" : "Invia 1 email"} disabled={!allowed || nobody} onConfirm={send}>
      <div className="an-stack">
        <SendCheckNote check={check} onRetry={retry} />
        <p>Parte <b>1 email</b> di invito a {(person ?? participant).name} {(person ?? participant).surname} (<span style={{ overflowWrap: "anywhere" }}>{(person ?? participant).email}</span>).{openedSent ? " L'ha già ricevuta: la riceverà di nuovo." : ""}{uncertain ? " L'esito dell'invio precedente è incerto: potrebbe riceverla due volte." : ""}{sentMeanwhile ? " Ora risulta già inviata: per rimandarla chiudi e riapri." : ""}</p>
        <EntryTimeField value={entryTime} onChange={onEntryTime} />
      </div>
    </ConfirmDialog>
  )
}
