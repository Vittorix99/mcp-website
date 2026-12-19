"use client"

import { useCallback, useSyncExternalStore } from "react"
import { rowSend, sendKey, sendStore } from "@/lib/admin-next/send-state"

// The single sends of one event: `of(kind, person)` for the row, `start(...)` to send without waiting.
export function useRowSends(eventId, data) {
  const states = useSyncExternalStore(sendStore.subscribe, sendStore.snapshot, sendStore.snapshot)
  const of = useCallback((kind, p) => (p ? rowSend(kind, p, states.get(sendKey(kind, eventId, p.id))) : null), [states, eventId])
  const start = useCallback(async (kind, p, wasSent, request, confirmed) => {
    const outcome = await sendStore.send({
      key: sendKey(kind, eventId, p.id), kind, wasSent, request, confirmed,
      reread: () => data.syncParticipant(eventId, p.id), // only this row
    })
    // The panel may be closed by now: a problem must still be seen.
    if (outcome && outcome.phase !== "sent") {
      window.dispatchEvent(new CustomEvent("errorToast", { detail: `${p.name ?? ""} ${p.surname ?? ""}: ${outcome.text}` }))
    }
  }, [eventId, data])
  return { of, start }
}
