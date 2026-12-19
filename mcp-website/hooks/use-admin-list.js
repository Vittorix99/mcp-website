"use client"

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react"
import { useUser } from "@/contexts/userContext"
import { listView } from "@/lib/admin-next/list-cache"
import { adminCache, dataFor, fetchEvents, fetchMemberships, fetchParticipants, fetchPurchases, keyOf, LISTS } from "@/lib/admin-next/data"

const NONE = Object.freeze([])
const FETCHERS = {
  [LISTS.events]: () => fetchEvents(),
  [LISTS.participants]: (id) => fetchParticipants(id),
  [LISTS.purchases]: (id) => fetchPurchases(id),
  [LISTS.memberships]: (id) => fetchMemberships(id),
}

// Data helpers bound to the signed-in user (row updates, invalidation).
export function useAdminData() {
  const { user } = useUser()
  const owner = user?.uid ?? null
  return useMemo(() => (owner ? dataFor(owner) : null), [owner])
}

// One cached list, for one `id` (event, year or "all"). While `id` is empty or `enabled` is false nothing is
// requested. Returns the data of THAT id only: after the id changes it is that entry's data or `null`, never
// the previous id's list.
//   status: "loading" (nothing to show yet) | "fresh" | "refreshing" (shows old data) | "failed" (old data, if any, is outdated)
//   refresh(): refetches now and resolves with `{ status, data }` when done.
//   auto: false = no fetch on opening; the screen calls refresh() itself and uses that answer.
export function useAdminList(list, id = "all", { enabled = true, maxAge = 0, auto = true } = {}) {
  const { user } = useUser()
  const owner = user?.uid ?? null
  const active = Boolean(enabled && owner && id)
  const key = active ? keyOf(owner, list, id) : null
  const fetcher = FETCHERS[list]

  const snap = useSyncExternalStore(
    adminCache.subscribe,
    useCallback(() => (key ? adminCache.get(key) : adminCache.get("")), [key]),
    () => adminCache.get(""),
  )

  const run = useCallback((force) => (key ? adminCache.load(key, () => fetcher(id), { owner, force, maxAge }) : Promise.resolve(adminCache.get(""))), [key, fetcher, id, owner, maxAge])

  // Opening a screen always refreshes in the background; the old data is shown meanwhile.
  useEffect(() => { if (key && auto) run(false) }, [key, run, auto])
  // An entry marked outdated (a row changed elsewhere) refetches while it is on screen.
  useEffect(() => { if (key && (snap.status === "stale" || (auto && snap.status === "idle"))) run(false) }, [key, snap.status, run, auto])

  const refresh = useCallback(async () => {
    const res = await run(true)
    return { status: res.status, data: res.data }
  }, [run])

  const view = listView(snap, Boolean(key))
  return { ...view, id: key ? id : null, refresh } // `id`: the event/year this data belongs to
}

const EVENTS_MAX_AGE = 20000

// Replacement of useAdminEvents for /admin-next: same `events` / `loading`, from the shared cache.
export function useNextEvents() {
  const res = useAdminList(LISTS.events, "all", { maxAge: EVENTS_MAX_AGE })
  useEffect(() => {
    if (res.failed && res.data == null) window.dispatchEvent(new CustomEvent("errorToast", { detail: "Impossibile caricare gli eventi." }))
  }, [res.failed, res.data])
  return { events: res.data ?? NONE, loading: res.data == null && !res.failed, failed: res.failed, status: res.status, refresh: res.refresh }
}

// Participants of one event. `participants` is the list of `eventId` or empty while it loads: never another event's.
export function useNextParticipants(eventId) {
  const res = useAdminList(LISTS.participants, eventId || "")
  return {
    participants: res.data ?? NONE,
    eventId: res.id, // the event the list belongs to (null while there is none)
    ready: res.data != null,
    loading: res.data == null && !res.failed,
    ...res,
  }
}
