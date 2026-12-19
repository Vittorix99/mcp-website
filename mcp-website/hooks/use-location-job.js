"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { doc, onSnapshot } from "firebase/firestore"
import { db } from "@/config/firebase"
import { startSendLocationJobService } from "@/services/admin/participants"
import { unwrap } from "@/lib/admin-next/api"

const IDLE = { status: "idle", percent: 0, sent: 0, failed: 0 }

// "Send the location to everyone" for /admin-next: starts the job and follows its progress.
// The progress belongs to one event: another event never shows it, and coming back to the event
// listens again. `onDone` runs when the job ends (many rows change at once, so the caller
// refreshes the whole list).
export function useLocationJob(eventId, onDone) {
  const [target, setTarget] = useState(null) // { eventId, collection, id } of the job not yet ended
  const [job, setJob] = useState({ eventId: null, ...IDLE })
  const doneRef = useRef(onDone)
  doneRef.current = onDone

  useEffect(() => {
    if (!target || target.eventId !== eventId) return undefined
    const unsubscribe = onSnapshot(doc(db, target.collection, target.id), (snap) => {
      const d = snap.data()
      if (!d) return
      setJob({ eventId, status: d.status || "running", percent: d.percent || 0, sent: d.sent || 0, failed: d.failed || 0 })
      if (d.status === "completed" || d.status === "failed") {
        unsubscribe()
        setTarget(null)
        doneRef.current?.()
      }
    })
    return () => unsubscribe()
  }, [target, eventId])

  // Throws when the server refuses, so the confirmation can show why.
  const send = useCallback(async ({ message } = {}) => {
    const res = unwrap(await startSendLocationJobService({ eventId, message }))
    setJob({ eventId, ...IDLE, status: res.status || "running" })
    setTarget({ eventId, collection: res.jobCollection || "location_jobs", id: res.jobId })
  }, [eventId])

  return { send, job: job.eventId === eventId ? job : IDLE }
}
