"use client"

import { useState } from "react"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { sendOmaggioEmailsService } from "@/services/admin/participants"
import { unwrap } from "@/lib/admin-next/api"
import { omaggioRecipients, omaggioSummary } from "@/lib/admin-next/participants"

// Confirmation for the omaggio email: one person (`participant`) or every gift ticket of the event.
// Mounted only while open, so "skip already sent" is on again every time.
export function OmaggioEmailDialog({ eventId, participant, participants, entryTime, onEntryTime, reload, onClose, onSent }) {
  const [skipAlreadySent, setSkip] = useState(true)
  const count = omaggioRecipients(participants, { skipAlreadySent })
  const emails = `${count.send} email`

  async function send() {
    let res
    try {
      res = unwrap(await sendOmaggioEmailsService(eventId, entryTime.trim() || null,
        participant ? { participantId: participant.id, skipAlreadySent: false } : { skipAlreadySent }))
    } finally {
      // Also after a failure: part of a long send may have gone out.
      await reload()
    }
    if (!participant) return onSent(omaggioSummary(res))
    // The server answers 200 even when the email did not leave.
    if (res?.sent !== 1) throw new Error("L'email non risulta inviata. Controlla l'indirizzo e riprova.")
    onSent(`Email omaggio inviata a ${participant.email}.`)
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={participant ? "Inviare l'email omaggio?" : "Inviare le email omaggio?"}
      confirmLabel={participant ? "Invia 1 email" : `Invia ${emails}`}
      disabled={!participant && count.send === 0}
      onConfirm={send}
    >
      <div className="an-stack">
        {participant ? (
          <p>Parte <b>1 email</b> di invito a {participant.name} {participant.surname} (<span style={{ overflowWrap: "anywhere" }}>{participant.email}</span>).{participant.omaggio_email_sent ? " L'ha già ricevuta: la riceverà di nuovo." : ""}</p>
        ) : (
          <p>{count.send === 1 ? "Parte" : "Partono"} <b>{emails}</b> di invito. Vale per tutti gli omaggi dell&apos;evento, anche quelli nascosti da ricerca e filtri.
            {count.skipped ? ` Saltati perché l'hanno già ricevuta: ${count.skipped}.` : ""}
            {count.noEmail ? ` Senza indirizzo email, risulteranno non riusciti: ${count.noEmail}.` : ""}
          </p>
        )}
        <label className="an-field">
          <span>Orario di entrata (facoltativo)</span>
          <input value={entryTime} onChange={(e) => onEntryTime(e.target.value)} placeholder="es. 22:00" autoComplete="off" />
          <small>Nell&apos;email compare come «Entro le …».</small>
        </label>
        {participant ? null : (
          <label className="an-check"><input type="checkbox" checked={skipAlreadySent} onChange={(e) => setSkip(e.target.checked)} /> Salta chi l&apos;ha già ricevuta</label>
        )}
      </div>
    </ConfirmDialog>
  )
}
