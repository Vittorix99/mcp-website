"use client"

import { useEffect, useState } from "react"
import { Facts } from "@/components/admin-next/DetailPanel"
import { StackedBars } from "@/components/admin-next/StackedBars"
import { ErrorState, LoadingList, StaleNotice } from "@/components/admin-next/States"
import { useNextParticipants } from "@/hooks/use-admin-list"
import { getImageUrl } from "@/config/firebaseStorage"
import { listDiscountCodes } from "@/services/admin/discountCodes"
import { getAllPurchases } from "@/services/admin/purchases"
import { getMembershipPrice } from "@/services/admin/memberships"
import { listOrFailed } from "@/lib/admin-next/api"
import { discountSummary, eventStats } from "@/lib/admin-next/event-stats"
import { formatEuro } from "@/lib/admin-next/format"

const GENDERS = [
  { key: "male", label: "Maschio", color: "#2a78d6" },
  { key: "female", label: "Femmina", color: "#ff5a14" },
  { key: "nd", label: "Non indicato", color: "#8a857a" },
]
const PEOPLE = [{ key: "n", label: "Persone", color: "#2a78d6" }]
const TAKINGS = [{ key: "euro", label: "Incasso", color: "#2a78d6", format: (v) => formatEuro(v) }]
const money = (v) => (v == null || v === "" ? "—" : formatEuro(v))
const share = (n, total) => (total > 0 ? `${((n / total) * 100).toFixed(1).replace(".", ",")}%` : "0%")

function Summary({ event }) {
  const [image, setImage] = useState(null)
  const [price, setPrice] = useState(undefined) // undefined: loading
  const [discounts, setDiscounts] = useState(undefined)
  const eventId = event.id

  useEffect(() => {
    let live = true
    setImage(null)
    if (event.image) getImageUrl("events", `${event.image}.jpg`).then((url) => { if (live) setImage(url) })
    return () => { live = false }
  }, [event.image])

  useEffect(() => {
    let live = true
    setPrice(undefined)
    setDiscounts(undefined)
    getMembershipPrice().then((res) => { if (live) setPrice(res?.error ? null : res) }).catch(() => { if (live) setPrice(null) })
    Promise.all([listDiscountCodes(eventId), getAllPurchases(eventId)]).then(([c, p]) => {
      if (!live) return
      const codes = listOrFailed(c)
      const purchases = listOrFailed(p)
      setDiscounts(codes.failed || purchases.failed ? null : discountSummary(codes.items, purchases.items, eventId))
    }).catch(() => { if (live) setDiscounts(null) })
    return () => { live = false }
  }, [eventId])

  return (
    <section className="an-box" aria-label="Riepilogo dell'evento">
      {image ? <img src={image} alt="" style={{ maxWidth: 240, width: "100%", height: "auto" }} /> : null}
      <Facts items={[
        ["Prezzo", money(event.price)],
        ["Fee", money(event.fee)],
        ["Tessera", price === undefined ? "…" : price === null ? "Non disponibile" : price.price == null ? "—" : `${formatEuro(price.price)}${price.year ? ` (${price.year})` : ""}`],
        ["Codici sconto", discounts === undefined ? "…" : discounts === null ? "Non disponibile" : `${discounts.active} attivi · ${discounts.used} utilizzi · ${formatEuro(discounts.given)} di sconti`],
      ]} />
    </section>
  )
}

// The "Statistiche" section of one event: header summary and figures from its participants.
export function EventStats({ event }) {
  const { participants, loading, failed, ready, refreshing, refresh } = useNextParticipants(event.id)
  const s = eventStats(participants)
  return (
    <div className="an-stack">
      <Summary event={event} />
      {!ready || (loading && !participants.length) ? (failed ? <ErrorState onRetry={refresh}>I partecipanti non si sono caricati.</ErrorState> : <LoadingList rows={3} />) : (
        <>
          {failed ? <StaleNotice onRetry={refresh} busy={refreshing} /> : null}
          <dl className="an-figures" aria-label="Statistiche dell'evento">
            {[
              ["Partecipanti totali", s.total],
              ["Ultime 24 ore", s.last24h],
              ["Totale incassato", formatEuro(s.collected)],
              ["Non PayPal", formatEuro(s.nonPaypal)],
              ["Totale omaggi", s.omaggi],
              ["Scontati", s.discounted],
              ["Pagato dagli scontati", formatEuro(s.discountedAmount)],
            ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          <section className="an-box" aria-label="Incasso per canale">
            <b>Incasso</b>
            <StackedBars label="Incasso per canale" series={TAKINGS} rows={[["PayPal", s.collected - s.nonPaypal], ["Altro", s.nonPaypal]].map(([label, euro]) => (
              { label, values: { euro }, note: `${formatEuro(euro)} · ${share(euro, s.collected)}` }
            ))} />
          </section>
          <section className="an-box" aria-label="Distribuzione per genere">
            <b>Genere</b>
            <StackedBars label="Partecipanti per genere" series={PEOPLE} rows={GENDERS.map(({ key, label, color }) => (
              { label, color, values: { n: s.gender[key] }, note: `${s.gender[key]} · ${share(s.gender[key], s.total)}` }
            ))} />
          </section>
          <section className="an-box" aria-label="Distribuzione per età e genere">
            <b>Età</b>
            {s.aged ? <StackedBars label="Partecipanti per fascia d'età e genere" series={GENDERS} rows={s.ages.map((a) => (
              { label: a.label, values: { male: a.male, female: a.female, nd: a.nd }, note: `${a.total} · ${share(a.total, s.aged)}` }
            ))} /> : <p>Nessuna età disponibile.</p>}
            <p><small>Persone con età nota, dai 18 anni: {s.aged} su {s.total}.</small></p>
          </section>
          <div className="an-actions"><button type="button" className="an-btn" disabled={refreshing} onClick={refresh}>Aggiorna</button></div>
        </>
      )}
    </div>
  )
}
