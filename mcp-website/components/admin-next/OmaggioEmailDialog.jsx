"use client"

import { useEffect, useRef, useState } from "react"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { SendCheckNote } from "@/components/admin-next/SendCheckNote"
import { useSendCheck } from "@/hooks/use-send-check"
import { sendOmaggioEmailsService } from "@/services/admin/participants"
import { unwrap } from "@/lib/admin-next/api"
import { ambiguousSend, hasEmail, omaggioRecipients, omaggioSummary, sendAllowed, singleSendSkip } from "@/lib/admin-next/participants"

// Confirmation for the omaggio email: one person (`participant`) or every gift ticket of the event.
// Mounted only while open, so "skip already sent" is on again every time.
// `eventId` is the event at opening; `currentEventId` / `listEventId` are what the screen shows now.
export function OmaggioEmailDialog({ eventId, currentEventId, listEventId, participant, participants, entryTime, onEntryTime, refresh, reload, onClose, onSent }) {
  const [skipAlreadySent, setSkip] = useState(true)
  const [openedSent] = useState(() => Boolean(participant?.omaggio_email_sent))
  const [unsure, setUnsure] = useState(false)
  const { check, retry } = useSendCheck(true, refresh)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])

  const person = participant ? participants.find((p) => p.id === participant.id) ?? null : null
  const sentMeanwhile = Boolean(participant) && !openedSent && Boolean(person?.omaggio_email_sent)
  const count = omaggioRecipients(participants, { skipAlreadySent })
  const emails = `${count.send} email`
  const nobody = participant ? !person || !hasEmail(person) || sentMeanwhile : count.send === 0
  const allowed = !unsure && sendAllowed({ openedFor: eventId, eventId: currentEventId, listEventId, check })

  async function deliver() {
    const res = await sendOmaggioEmailsService(eventId, entryTime.trim() || null,
      participant ? { participantId: participant.id, skipAlreadySent: singleSendSkip(openedSent) } : { skipAlreadySent })
    const ambiguous = ambiguousSend(res)
    // No second attempt from this dialog: the operator has to close it and look at the list first.
    if (ambiguous) setUnsure(true)
    // Also after a failure: part of a long send may have gone out.
    await reload()
    if (ambiguous) throw new Error(`${res.error} L'email potrebbe essere già partita: chiudi, controlla lo stato e riapri prima di rimandare.`)
    unwrap(res)
    if (!participant) return { text: omaggioSummary(res), warn: res?.failed !== 0 }
    if (res?.skipped === 1) return { text: `${participant.email} l'aveva già ricevuta: non è stata rimandata.`, warn: true }
    // The server answers 200 even when the email did not leave.
    if (res?.sent !== 1) throw new Error("L'email non risulta inviata. Controlla l'indirizzo e riprova.")
    return { text: `Email omaggio inviata a ${participant.email}.`, warn: false }
  }

  async function send() {
    try {
      const done = await deliver()
      if (mounted.current) onSent(done)
    } catch (e) {
      // The dialog was closed by an event change while sending: the failure must still be seen.
      if (!mounted.current) window.dispatchEvent(new CustomEvent("errorToast", { detail: e.message }))
      throw e
    }
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={participant ? "Inviare l'email omaggio?" : "Inviare le email omaggio?"}
      confirmLabel={participant ? (openedSent ? "Rimanda 1 email" : "Invia 1 email") : `Invia ${emails}`}
      disabled={!allowed || nobody}
      onConfirm={send}
    >
      <div className="an-stack">
        <SendCheckNote check={check} onRetry={retry} />
        {participant ? (
          <p>Parte <b>1 email</b> di invito a {(person ?? participant).name} {(person ?? participant).surname} (<span style={{ overflowWrap: "anywhere" }}>{(person ?? participant).email}</span>).{openedSent ? " L'ha già ricevuta: la riceverà di nuovo." : ""}{sentMeanwhile ? " Ora risulta già inviata: per rimandarla chiudi e riapri." : ""}</p>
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
