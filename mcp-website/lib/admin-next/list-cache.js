// In-memory cache for the lists of /admin-next (participants per event, purchases,
// memberships per year, events). Memory only: never localStorage/sessionStorage, the
// lists hold personal data.
//
// - Every entry is keyed (the key carries the owner and the event/year), so a response
//   can only ever land in the entry it was requested for: a late answer for event A
//   cannot show up under event B.
// - Revisiting shows the previous data at once; the caller then refreshes it.
// - Identical requests in flight are shared.
// - A failed refresh keeps the old data and says so (`status: "failed"`).
// - `patch` / `invalidate` make an older request in flight unusable (it may predate the change).
//
// Status of an entry: "idle" (nothing yet) | "loading" (first fetch) | "fresh" |
// "refreshing" (old data shown, fetch running) | "stale" (old data, needs a fetch) | "failed".

const IDLE = Object.freeze({ data: null, status: "idle", error: null, updatedAt: 0 })

export function createListCache({ now = () => Date.now() } = {}) {
  const entries = new Map() // key -> { owner, data, status, error, updatedAt, gen, dirty, run }
  const listeners = new Set()
  const snapshots = new Map() // key -> frozen snapshot, replaced on every change

  const publish = (key) => {
    const e = entries.get(key)
    if (e) snapshots.set(key, Object.freeze({ data: e.data, status: e.status, error: e.error, updatedAt: e.updatedAt }))
    else snapshots.delete(key)
    for (const fn of [...listeners]) fn()
  }

  const ensure = (key, owner) => {
    let e = entries.get(key)
    if (!e) {
      e = { owner: owner ?? null, data: null, status: "idle", error: null, updatedAt: 0, gen: 0, dirty: false, run: null }
      entries.set(key, e)
    }
    return e
  }

  function get(key) {
    return snapshots.get(key) ?? IDLE
  }

  function subscribe(fn) {
    listeners.add(fn)
    return () => listeners.delete(fn)
  }

  // Fetches (or shares the fetch in flight). The promise resolves with the snapshot once
  // the entry settled; it never rejects: a failure is in `snapshot.status === "failed"`.
  function load(key, fetcher, { owner = null, force = false, maxAge = 0 } = {}) {
    const e = ensure(key, owner)
    if (e.run && e.run.gen === e.gen) {
      if (!force) return e.run.promise
      // A forced refresh asks for the state after "now": the request in flight may predate a change.
      e.gen += 1
    }
    if (!force && !e.dirty && e.status === "fresh" && maxAge > 0 && now() - e.updatedAt < maxAge) return Promise.resolve(get(key))

    const gen = e.gen
    const run = { gen, promise: null }
    e.run = run
    e.status = e.data == null ? "loading" : "refreshing"
    publish(key)

    let started
    try { started = Promise.resolve(fetcher()) } catch (err) { started = Promise.reject(err) }
    run.promise = started
      .then(
        (data) => ({ ok: true, data }),
        (err) => ({ ok: false, error: err instanceof Error ? err.message : String(err || "Errore") }),
      )
      .then((result) => {
        const current = entries.get(key)
        // The entry was removed (logout, user change) or a newer request took over: drop this answer.
        // Whoever waited on a replaced request gets the newer one's outcome.
        if (!current || current.run !== run) return current?.run ? current.run.promise : get(key)
        current.run = null
        if (current.gen !== gen) {
          // A change landed while this was in flight: the answer may predate it.
          current.status = current.data == null ? "idle" : "stale"
        } else if (result.ok) {
          current.data = result.data
          current.status = "fresh"
          current.error = null
          current.dirty = false
          current.updatedAt = now()
        } else {
          current.status = "failed"
          current.error = result.error
        }
        publish(key)
        return get(key)
      })
    return run.promise
  }

  // Applies a confirmed change to the data of one entry.
  function patch(key, updater) {
    const e = entries.get(key)
    if (!e || e.data == null) return false
    e.data = updater(e.data, key)
    e.gen += 1
    publish(key)
    return true
  }

  // Applies a confirmed change to every entry whose key starts with `prefix` (the updater also gets the key).
  function patchPrefix(prefix, updater) {
    let n = 0
    for (const key of [...entries.keys()]) if (key.startsWith(prefix) && patch(key, updater)) n += 1
    return n
  }

  function mark(key) {
    const e = entries.get(key)
    if (!e) return
    e.gen += 1
    e.dirty = true
    // A run in flight is now outdated: a mounted screen sees "stale"/"idle" and starts a new one.
    if (e.data == null && !e.run) { entries.delete(key); publish(key); return }
    e.status = e.data == null ? "idle" : "stale"
    publish(key)
  }

  // The data is known to be outdated: a mounted screen refetches, an unmounted one will on next visit.
  function invalidate(prefix) {
    for (const key of [...entries.keys()]) if (key.startsWith(prefix)) mark(key)
  }

  function remove(prefix) {
    for (const key of [...entries.keys()]) if (key.startsWith(prefix)) { entries.delete(key); publish(key) }
  }

  // Keeps only the entries of `owner`: logout (null) and user change empty the rest.
  function retainOwner(owner) {
    for (const [key, e] of [...entries]) if (e.owner !== owner) { entries.delete(key); publish(key) }
  }

  function clear() {
    for (const key of [...entries.keys()]) { entries.delete(key); publish(key) }
  }

  return { get, subscribe, load, patch, patchPrefix, invalidate, remove, retainOwner, clear, size: () => entries.size }
}

// The one instance of /admin-next (here, not in data.js, so the user provider can empty it
// without pulling in the admin services).
export const adminCache = createListCache()

// What a screen sees of an entry. Only the data of the key it asked for is passed in, so a screen
// never shows another event's list; with nothing cached the status is "loading", not an empty list.
//   status: "loading" (nothing to show yet) | "fresh" | "refreshing" (old data on screen) | "failed" (the data, if any, is outdated)
//   failed: the last fetch failed and nothing has succeeded since (`error` is cleared only on success).
export function listView(snapshot, active = true) {
  const snap = active && snapshot ? snapshot : IDLE
  const status = !active || snap.status === "idle" ? "loading" : snap.status === "stale" ? "refreshing" : snap.status
  return {
    data: active ? snap.data : null,
    status,
    fresh: status === "fresh",
    refreshing: status === "refreshing" || status === "loading",
    // Stays true while a retry runs: the old data on screen is still not confirmed.
    failed: status === "failed" || (snap.error != null && snap.data != null),
    error: snap.error,
    updatedAt: snap.updatedAt,
  }
}
