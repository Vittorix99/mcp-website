"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { collection, onSnapshot, query, where } from "firebase/firestore"
import { db } from "@/config/firebase"
import { JOB_TYPES, jobView, latestJob, startedJobId } from "@/lib/admin-next/email-job"

const NONE = []
const dismissed = new Set() // ended jobs closed by the admin, until the page is reloaded

// Follows the "send to everyone" job of one kind for one event, also when the screen is opened
// again (or reloaded) while it runs: the job is found by its event, not remembered here.
// `onDone` runs when a job seen running ends.
export function useEmailJob(eventId, kind, onDone) {
  const [watched, setWatched] = useState({ eventId: null, jobs: NONE, failed: false })
  const [started, setStarted] = useState(null) // { eventId, id }: asked for, document not seen yet
  const [, tick] = useState(0)
  const doneRef = useRef(onDone)
  doneRef.current = onDone

  useEffect(() => {
    if (!eventId) return undefined
    return onSnapshot(
      query(collection(db, "location_jobs"), where("event_id", "==", eventId)),
      (snap) => setWatched({ eventId, jobs: snap.docs.map((d) => ({ ...d.data(), id: d.id })), failed: false }),
      () => setWatched({ eventId, jobs: NONE, failed: true }),
    )
  }, [eventId])

  const mine = watched.eventId === eventId
  const jobs = mine ? watched.jobs : NONE
  let view = jobView(latestJob(jobs, JOB_TYPES[kind]))
  if (started?.eventId === eventId && !jobs.some((j) => j.id === started.id)) {
    view = { ...jobView({ id: started.id, status: "queued", updated_at: new Date().toISOString() }), total: started.total }
  }
  const running = view.state === "running"

  // Time alone can turn a running job into an interrupted one.
  useEffect(() => {
    if (!running) return undefined
    const timer = setInterval(() => tick((n) => n + 1), 10000)
    return () => clearInterval(timer)
  }, [running])

  const last = useRef(null)
  useEffect(() => {
    const before = last.current
    last.current = { id: view.id, state: view.state, eventId }
    if (before?.eventId === eventId && before.state === "running" && before.id === view.id && !running) doneRef.current?.()
  }, [view.id, view.state, eventId, running])

  // `request` posts the job; throws with the reason when there is nothing to follow.
  const start = useCallback(async (request, total) => {
    const id = startedJobId(await request())
    dismissed.delete(id)
    setStarted({ eventId, id, total })
  }, [eventId])

  const dismiss = useCallback(() => { dismissed.add(view.id); tick((n) => n + 1) }, [view.id])

  const hidden = view.state !== "running" && (view.old || dismissed.has(view.id))
  return { view: hidden ? { state: "idle" } : view, start, dismiss, unreadable: mine && watched.failed }
}
