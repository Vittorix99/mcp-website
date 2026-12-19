// State of the single sends (ticket, omaggio, location), one per person and kind. It lives outside
// the screen: a send keeps going, and its outcome stays on the row, after leaving and coming back.
// Only ids and outcomes are kept here.
const FIELDS = {
  ticket: { sent: "ticket_sent", status: "ticket_delivery_status" },
  omaggio: { sent: "omaggio_email_sent", status: "omaggio_delivery_status" },
  location: { sent: "location_sent", status: null },
}

export const sendKey = (kind, eventId, participantId) => `${kind}|${eventId}|${participantId}`

export const BUSY_TEXT = "Invio già in corso."
export const UNCERTAIN_TEXT = "Esito incerto: l'email potrebbe essere arrivata. Controlla prima di rimandare."
export const UNREAD_TEXT = "Non riesco a rileggere la persona: non ho inviato nulla. Riprova."
const ALREADY_TEXT = "L'aveva già ricevuta: non è stata rimandata."

// What one answer means, given the row read again right after it (`row` is null if that read failed).
export function classifySend({ kind, res, row, wasSent }) {
  const fields = FIELDS[kind]
  const status = fields.status ? row?.[fields.status] : undefined
  const sentNow = !wasSent && Boolean(row?.[fields.sent])
  const sent = { phase: "sent", text: "Email inviata." }
  const uncertain = { phase: "uncertain", text: UNCERTAIN_TEXT }
  if (res?.error) {
    if (res.status === 409) return { phase: "busy", text: BUSY_TEXT }
    // A network or server failure does not say whether the email left.
    if (res.status === 0 || res.status >= 500) {
      if (sentNow) return sent
      if (res.status !== 0 && status === "failed") return { phase: "failed", text: res.error }
      return uncertain
    }
    return { phase: "failed", text: res.error }
  }
  // The omaggio endpoint answers 200 even when the email did not leave.
  if (kind === "omaggio") {
    // The server also counts as skipped a delivery that another run is still making.
    if (res?.skipped === 1) {
      if (row?.omaggio_email_sent || status === "sent") return { phase: "skipped", text: ALREADY_TEXT }
      if (status === "uncertain") return uncertain
      if (row) return { phase: "busy", text: BUSY_TEXT }
      return { phase: "skipped", text: "Non rimandata: già ricevuta o in invio altrove. Controlla la riga." }
    }
    if (res?.sent !== 1) {
      if (status === "sending") return { phase: "busy", text: BUSY_TEXT }
      if (status === "uncertain") return uncertain
      return { phase: "failed", text: "L'email non risulta inviata. Controlla l'indirizzo e riprova." }
    }
  }
  return sent
}

// Why the row read just before sending stops the send. `confirmed`: the admin accepted a possible double.
function stopBefore(kind, row, { wasSent, confirmed }) {
  if (!row) return { phase: "failed", text: UNREAD_TEXT }
  const fields = FIELDS[kind]
  const status = fields.status ? row[fields.status] : undefined
  if (status === "sending") return { phase: "busy", text: BUSY_TEXT }
  if (confirmed) return null
  if (status === "uncertain") return { phase: "uncertain", text: UNCERTAIN_TEXT }
  if (row[fields.sent] && !wasSent) return { phase: "skipped", text: "Nel frattempo risulta già inviata: non è stata rimandata." }
  return null
}

// The delivery fields an outcome was decided on: once they change, the server knows better.
const signature = (kind, row) => {
  const { sent, status } = FIELDS[kind]
  return JSON.stringify([Boolean(row[sent]), status ? row[status] ?? null : null, row[`${kind}_delivery_at`] ?? null])
}

function stillTrue(kind, participant, local) {
  if (local.phase === "sending" || !participant) return true
  const fields = FIELDS[kind]
  if (local.phase === "busy" && fields.status && participant[fields.status] !== "sending") return false
  if (local.seen !== undefined) return local.seen === signature(kind, participant)
  return !(participant[fields.sent] && !local.wasSent)
}

// What a row shows: the send of this browser first, then what the server says about the person.
export function rowSend(kind, participant, local) {
  const status = FIELDS[kind].status ? participant?.[FIELDS[kind].status] : undefined
  if (local?.phase === "sending" || status === "sending") return { phase: "sending", text: "in invio…" }
  // An unknown outcome on the server wins over an older one of this browser: resending needs a confirm.
  if (status === "uncertain") return { phase: "uncertain", text: UNCERTAIN_TEXT }
  if (local && stillTrue(kind, participant, local)) return local
  if (status === "failed") return { phase: "failed", text: "L'ultimo invio non è riuscito." }
  return null
}

export function createSendStore() {
  let states = new Map()
  const listeners = new Set()
  const set = (key, value) => {
    states = new Map(states).set(key, value)
    for (const fn of [...listeners]) fn()
  }

  // `request` sends; `reread` reads that one person again, before and after. Refuses a second send of
  // the same thing while the first is running. Never retries.
  async function send({ key, kind, wasSent, confirmed = false, request, reread }) {
    const previous = states.get(key)
    if (previous?.phase === "sending") return null
    set(key, { phase: "sending" })
    const read = async () => { try { return await reread() } catch { return null } }
    const keep = (outcome, row) => set(key, { ...outcome, wasSent, ...(row ? { seen: signature(kind, row) } : {}) })
    const before = await read()
    const stop = stopBefore(kind, before, { wasSent, confirmed })
    if (stop) {
      // A failed read says nothing new: an unknown outcome stays unknown.
      if (!before && previous?.phase === "uncertain") set(key, previous)
      else keep(stop, before)
      return stop
    }
    let res
    try { res = await request() } catch (e) { res = { error: e?.message || "Errore di rete.", status: 0 } }
    const row = await read()
    const outcome = classifySend({ kind, res, row, wasSent })
    keep(outcome, row)
    return outcome
  }

  return {
    send,
    get: (key) => states.get(key),
    snapshot: () => states,
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn) },
  }
}

export const sendStore = createSendStore()
