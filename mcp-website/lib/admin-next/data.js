// The shared in-memory cache of /admin-next and the calls that fill and update it.
// Keys are `<owner>|<list>|<id>`: owner = the signed-in user, so a different user can never
// read another user's entries; id = the event, the year or "all".
import { createListCache } from "@/lib/admin-next/list-cache"
import { prepareParticipants, normalizeParticipant, patchRow, reconcileMembership, removeRow, sortParticipants, upsertRow } from "@/lib/admin-next/rows"
import { unwrap } from "@/lib/admin-next/api"
import { getAllEventsAdmin } from "@/services/admin/events"
import { getParticipantById, getParticipantsByEvent } from "@/services/admin/participants"
import { getAllPurchases } from "@/services/admin/purchases"
import { getMembershipById, getMemberships } from "@/services/admin/memberships"

export const adminCache = createListCache()

export const LISTS = { events: "events", participants: "participants", purchases: "purchases", memberships: "memberships" }
export const keyOf = (owner, list, id = "all") => `${owner}|${list}|${id ?? "all"}`
const prefixOf = (owner, list) => `${owner}|${list}|`

const asList = (res, what) => {
  unwrap(res, `${what}: risposta non valida.`)
  if (!Array.isArray(res)) throw new Error(`${what}: risposta non valida.`)
  return res
}

export const fetchEvents = async () => asList(await getAllEventsAdmin(), "Eventi")
export const fetchParticipants = async (eventId) => prepareParticipants(asList(await getParticipantsByEvent(eventId), "Partecipanti"))
// `eventId` "all" asks for every event.
export const fetchPurchases = async (eventId) => asList(await getAllPurchases(eventId && eventId !== "all" ? eventId : undefined), "Acquisti")
export const fetchMemberships = async (year) => asList(await getMemberships(year && year !== "all" ? year : undefined), "Soci")

// Changes to the cache for one signed-in user. Every change is applied only after the
// server confirmed it: a refusal never leaves anything behind.
export function dataFor(owner) {
  const cache = adminCache
  const api = {
    // Reads one participant from the server and puts it in the event's list. If the read fails
    // the list is marked outdated, so it refreshes in the background instead of staying wrong.
    async syncParticipant(eventId, participantId) {
      const key = keyOf(owner, LISTS.participants, eventId)
      try {
        const row = normalizeParticipant(unwrap(await getParticipantById(participantId, eventId)))
        if (!row?.id) throw new Error("Risposta non valida")
        if (!cache.patch(key, (list) => upsertRow(list, row, sortParticipants))) cache.invalidate(key)
        return row
      } catch {
        cache.invalidate(key)
        return null
      }
    },
    dropParticipant(eventId, participantId) {
      cache.patch(keyOf(owner, LISTS.participants, eventId), (list) => removeRow(list, participantId))
    },
    patchParticipant(eventId, participantId, changes) {
      cache.patch(keyOf(owner, LISTS.participants, eventId), (list) => patchRow(list, participantId, changes))
    },
    // The cards' attended events depend on participants. (The events' participant counters are not
    // refetched here: the events list refreshes every time it opens.)
    participantsChanged() {
      cache.invalidate(prefixOf(owner, LISTS.memberships))
    },
    patchPurchaseStatus(purchaseId, status) {
      cache.patchPrefix(prefixOf(owner, LISTS.purchases), (list) => patchRow(list, purchaseId, { status }))
    },
    // A purchase was created or recovered: purchases, and for a recovered order participants and cards, change.
    purchasesChanged({ alsoPeople = false } = {}) {
      cache.invalidate(prefixOf(owner, LISTS.purchases))
      if (alsoPeople) {
        cache.invalidate(prefixOf(owner, LISTS.participants))
        cache.invalidate(prefixOf(owner, LISTS.memberships))
      }
    },
    // A confirmed card (already read from the server) goes into every cached list it belongs to
    // and leaves the ones it does not (the key suffix is the year, or "all").
    applyMembership(row) {
      if (!row?.id) return
      const prefix = prefixOf(owner, LISTS.memberships)
      cache.patchPrefix(prefix, (list, key) => reconcileMembership(list, row, key.slice(prefix.length)))
    },
    async syncMembership(membershipId) {
      try {
        const row = unwrap(await getMembershipById(membershipId))
        if (!row?.id) throw new Error("Risposta non valida")
        api.applyMembership(row)
        return row
      } catch {
        cache.invalidate(prefixOf(owner, LISTS.memberships))
        return null
      }
    },
    dropMembership(membershipId) {
      cache.patchPrefix(prefixOf(owner, LISTS.memberships), (list) => removeRow(list, membershipId))
    },
    eventsChanged() {
      cache.invalidate(prefixOf(owner, LISTS.events))
    },
  }

  return api
}
