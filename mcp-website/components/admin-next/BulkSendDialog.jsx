"use client"

import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { SendCheckNote } from "@/components/admin-next/SendCheckNote"
import { useSendCheck } from "@/hooks/use-send-check"
import { sendAllowed } from "@/lib/admin-next/participants"

// Confirmation for a "send to everyone": the list is read again first; the count and the event are
// the ones shown. Confirming starts a background job and closes. Mounted only while open.
export function BulkSendDialog({ title, eventTitle, eventId, currentEventId, listEventId, refresh, count, blocked = false, onConfirm, onClose, children }) {
  const { check, retry } = useSendCheck(true, refresh)
  const allowed = !blocked && count > 0 && sendAllowed({ openedFor: eventId, eventId: currentEventId, listEventId, check })
  const emails = `${count} email`
  return (
    <ConfirmDialog open onOpenChange={(o) => !o && onClose()} title={title} confirmLabel={`Invia ${emails}`} disabled={!allowed} onConfirm={onConfirm}>
      <div className="an-stack">
        <SendCheckNote check={check} onRetry={retry} />
        {check === "fresh" ? <p>{count === 1 ? "Parte" : "Partono"} <b>{emails}</b> per l&apos;evento <b>«{eventTitle}»</b>. L&apos;invio continua in sottofondo. Non si può annullare.</p> : null}
        {children}
      </div>
    </ConfirmDialog>
  )
}
