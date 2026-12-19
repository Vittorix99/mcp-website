"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { EmptyState } from "@/components/admin-next/States"
import { useAdminList, useNextEvents } from "@/hooks/use-admin-list"
import { useUser } from "@/contexts/userContext"
import { adminCache, fetchParticipants, keyOf, LISTS } from "@/lib/admin-next/data"
import { recentEvents, searchPeople } from "@/lib/admin-next/people"
import { formatEventDate } from "@/lib/admin-next/events"
import { formatDateTime, formatEuro } from "@/lib/admin-next/format"
import { purchaseStatus } from "@/lib/admin-next/purchase-status"

const PARALLEL = 3

// The participants of several events, read a few at a time and kept in the shared cache.
function useEventsPeople(events) {
  const { user } = useUser()
  const owner = user?.uid ?? null
  const [version, setVersion] = useState(0)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => adminCache.subscribe(() => setVersion((v) => v + 1)), [])
  const ids = events.map((e) => e.id).join(",")

  useEffect(() => {
    if (!owner || !ids) return undefined
    let live = true
    const queue = ids.split(",")
    const next = async () => {
      while (live && queue.length) {
        const id = queue.shift()
        await adminCache.load(keyOf(owner, LISTS.participants, id), () => fetchParticipants(id), { owner, maxAge: 5 * 60 * 1000 })
      }
    }
    for (let i = 0; i < PARALLEL; i += 1) next()
    return () => { live = false }
  }, [owner, ids, attempt])

  const state = useMemo(() => {
    const snaps = ids && owner ? ids.split(",").map((id) => ({ eventId: id, snap: adminCache.get(keyOf(owner, LISTS.participants, id)) })) : []
    return {
      tickets: snaps.filter((s) => s.snap.data).map((s) => ({ eventId: s.eventId, rows: s.snap.data })),
      failed: snaps.filter((s) => s.snap.status === "failed").length,
    }
  }, [ids, owner, version]) // eslint-disable-line react-hooks/exhaustive-deps -- `version` changes with the cache
  return { ...state, retry: () => setAttempt((n) => n + 1) }
}

export default function SearchPage() {
  const [query, setQuery] = useState("")
  const [allEvents, setAllEvents] = useState(false)
  const { events, loading: eventsLoading, failed: eventsFailed, refresh: refreshEvents } = useNextEvents()
  const covered = useMemo(() => (allEvents ? events : recentEvents(events)), [allEvents, events])
  const tickets = useEventsPeople(covered)
  const cards = useAdminList("memberships", "all", { maxAge: 5 * 60 * 1000 })
  const purchases = useAdminList("purchases", "all", { maxAge: 5 * 60 * 1000 })

  const result = useMemo(() => searchPeople(query, { tickets: tickets.tickets, cards: cards.data, purchases: purchases.data }), [query, tickets.tickets, cards.data, purchases.data])
  const titles = useMemo(() => Object.fromEntries(events.map((e) => [e.id, e])), [events])
  const eventName = (id) => (titles[id] ? `${titles[id].title} · ${formatEventDate(titles[id])}` : "Evento")

  const pending = eventsLoading || tickets.tickets.length + tickets.failed < covered.length || (!cards.data && !cards.failed) || (!purchases.data && !purchases.failed)
  const problems = [
    eventsFailed && "gli eventi",
    tickets.failed && `i biglietti di ${tickets.failed} ${tickets.failed === 1 ? "evento" : "eventi"}`,
    cards.failed && "le tessere",
    purchases.failed && "gli acquisti",
  ].filter(Boolean)

  return (
    <>
      <PageHeader title="Cerca una persona" description="Biglietti, tessera e acquisti insieme." />
      <label className="an-field"><span>Nome, email o telefono</span>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" autoFocus />
      </label>
      <div className="an-note" style={{ marginTop: 12 }}>
        <p>Tessere: tutti gli anni. Acquisti: tutti. Biglietti: {allEvents ? "tutti gli eventi" : "solo gli eventi in programma e gli ultimi 3"} ({tickets.tickets.length} di {covered.length} caricati{allEvents ? "" : `, su ${events.length} in tutto`}).</p>
        {!allEvents && events.length > covered.length ? <button type="button" className="an-btn" onClick={() => setAllEvents(true)}>Cerca nei biglietti di tutti gli eventi</button> : null}
      </div>
      {problems.length ? <p className="an-note" role="alert">Risultati parziali: non si sono caricati {problems.join(", ")}. <button type="button" className="an-btn" onClick={() => { tickets.retry(); cards.refresh(); purchases.refresh(); refreshEvents() }}>Riprova</button></p> : null}

      {query.trim().length < 2 ? <p>Scrivi almeno 2 caratteri.</p> : (
        <>
          <p role="status">{pending ? "Sto ancora caricando: i risultati possono essere incompleti." : `${result.total} ${result.total === 1 ? "persona trovata" : "persone trovate"}.`}{result.total > result.people.length ? ` Mostro le prime ${result.people.length}: restringi la ricerca.` : ""}</p>
          {!pending && !result.total ? <EmptyState title="Nessuno trovato">Controlla come è scritto, oppure estendi la ricerca a tutti gli eventi.</EmptyState> : null}
          <ul className="an-stack">
            {result.people.map((person) => (
              <li key={person.key} className="an-box">
                <h2 style={{ overflowWrap: "anywhere" }}>{person.name || person.email || "Senza nome"}</h2>
                <p style={{ overflowWrap: "anywhere" }}>{[person.email, person.phone].filter(Boolean).join(" · ")}</p>
                <div className="an-link-row">
                  {person.tickets.map((t) => <Link key={`${t.eventId}:${t.row.id}`} href={`/admin-next/participants?event=${encodeURIComponent(t.eventId)}&open=${encodeURIComponent(t.row.id)}`}>Biglietto: {eventName(t.eventId)}</Link>)}
                  {person.cards.map((c) => <Link key={c.row.id} href={`/admin-next/memberships?id=${encodeURIComponent(c.row.id)}`}>Tessera{(c.row.membership_years || []).length ? ` ${c.row.membership_years.join(", ")}` : ""}</Link>)}
                  {person.purchases.map((p) => <Link key={p.row.id} href={`/admin-next/purchases?q=${encodeURIComponent(p.row.id)}`}>Acquisto: {formatDateTime(p.row.timestamp)} · {Number.isFinite(parseFloat(p.row.amount_total)) ? formatEuro(parseFloat(p.row.amount_total)) : "—"} · {purchaseStatus(p.row.status).label}</Link>)}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}
