// "Send to everyone" jobs (ticket, omaggio): what the job document means on screen.
import { hasEmail, ticketState } from "./participants"

export const JOB_TYPES = { ticket: "send_ticket", omaggio: "send_omaggio" }
// Same rule as the server: a job queued or running with no update for 2 minutes is interrupted.
export const STALE_AFTER_MS = 2 * 60 * 1000
const SHOW_ENDED_FOR_MS = 24 * 60 * 60 * 1000
export const MAX_JOB_RECIPIENTS = 2000

// Firestore Timestamp, { seconds } or ISO string.
export function millis(value) {
  if (typeof value?.toMillis === "function") return value.toMillis()
  if (Number.isFinite(value?.seconds)) return value.seconds * 1000
  const t = Date.parse(value)
  return Number.isFinite(t) ? t : 0
}

export function latestJob(jobs, type) {
  return (jobs || []).filter((j) => j.type === type).sort((a, b) => millis(b.created_at) - millis(a.created_at))[0] ?? null
}

// state: "idle" | "running" | "interrupted" | "completed". `old`: ended more than a day ago.
// `seen`: what this browser observed (see observe), which does not depend on its clock being right.
export function jobView(job, now = Date.now(), seen) {
  if (!job) return { state: "idle" }
  const touched = millis(job.updated_at) || millis(job.created_at)
  const active = job.status === "queued" || job.status === "running"
  const old = Boolean(touched) && now - touched > STALE_AFTER_MS
  const unchanged = Boolean(seen) && now - seen.since > STALE_AFTER_MS
  // Once an update was seen arriving, only the time since the last one counts (a clock ahead).
  const silent = seen?.advanced ? unchanged : old || unchanged
  const state = job.status === "completed" ? "completed" : active && !silent ? "running" : "interrupted"
  const n = (v) => (Number.isFinite(v) ? v : 0)
  return {
    state,
    id: job.id,
    old: state !== "running" && now - touched > SHOW_ENDED_FOR_MS,
    total: n(job.total), sent: n(job.sent), failed: n(job.failed), uncertain: n(job.uncertain), skipped: n(job.skipped),
    done: Math.min(n(job.total), n(job.cursor)),
    percent: n(job.percent),
    inProgress: n(job.in_progress),
    inProgressIds: job.in_progress_ids || [],
    failedIds: job.failed_ids || [],
    uncertainIds: job.uncertain_ids || [],
    participantIds: job.participant_ids || [],
    entryTime: job.entry_time || "",
    error: job.error || "",
  }
}

function observe(observations, job, now) {
  const at = millis(job.updated_at)
  const before = observations.get(job.id)
  if (before && before.at === at) return before
  const next = { at, since: now, advanced: Boolean(before) && at > before.at }
  observations.set(job.id, next)
  return next
}

// The job the screen follows: the one just asked for until its document is seen, then the event's latest.
export function currentJob({ jobs, type, eventId, started, observations = new Map(), now = Date.now() }) {
  if (started && started.eventId === eventId && !jobs.some((j) => j.id === started.id)) {
    return jobView({ id: started.id, status: "queued", total: started.total, updated_at: new Date(started.at).toISOString() }, now)
  }
  const job = latestJob(jobs, type)
  return jobView(job, now, job ? observe(observations, job, now) : undefined)
}

// True when the job seen running (`before`, null on the first render) is now over.
export function jobEnded(before, view, eventId) {
  return Boolean(before) && before.eventId === eventId && before.state === "running" && before.id === view.id && view.state !== "running"
}

export function namesFor(ids, participants) {
  const byId = new Map((participants || []).map((p) => [p.id, `${p.name ?? ""} ${p.surname ?? ""}`.trim() || p.email]))
  return (ids || []).map((id) => byId.get(id) || "persona non più in elenco")
}

// The tickets one "Invia a tutti" covers. An uncertain or running delivery is never sent in bulk.
export function ticketRecipients(list) {
  const out = { ids: [], uncertain: 0, noEmail: 0 }
  for (const p of list || []) {
    if (ticketState(p) !== "pending") continue
    const status = p.ticket_delivery_status
    if (status === "uncertain" || status === "sending") out.uncertain += 1
    else if (status === "sent") continue
    else {
      // Without an address the server reports the person as not sent.
      if (!hasEmail(p)) out.noEmail += 1
      out.ids.push(p.id)
    }
  }
  return out
}

// The server answers 202 with a job id; anything else means no background job to follow.
export function startedJobId(res) {
  if (res?.error) {
    const maybe = res.status === 0 || res.status >= 500
    throw new Error(maybe ? `${res.error} L'invio potrebbe essere partito lo stesso: chiudi e guarda l'avanzamento prima di rimandare.` : res.error)
  }
  if (!res?.jobId) throw new Error("Il server non ha avviato l'invio in sottofondo: controlla lo stato di ogni persona prima di rimandare.")
  return res.jobId
}
