"use client"

import { useState, useEffect, useCallback } from "react"
import Link from "next/link"
import {
  getMemberProfile,
  getMemberEvents,
  getMemberPurchases,
  getMemberTicket,
  updateMemberPreferences,
} from "@/services/member/memberService"
import { safePublicFetch } from "@/lib/fetch"
import { endpoints } from "@/config/endpoints"
import { getImageUrl } from "@/config/firebaseStorage"

function fmt(dateStr) {
  if (!dateStr) return ""
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return dateStr
  return d.toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" })
}

function fmtCurrency(amount, currency) {
  const num = parseFloat(amount)
  if (isNaN(num)) return amount || ""
  const cur = (currency || "EUR").toUpperCase()
  return new Intl.NumberFormat("it-IT", { style: "currency", currency: cur }).format(num)
}

function SectionLabel({ children }) {
  return <h2 className="mb-label">{children}</h2>
}

function EventCard({ ev }) {
  const [imgUrl, setImgUrl] = useState(null)

  useEffect(() => {
    if (!ev.image) return
    getImageUrl("events", `${ev.image}.jpg`).then(url => {
      if (url) setImgUrl(url)
    })
  }, [ev.image])

  return (
    <div className="card mb-ev">
      <div className="ph">
        {imgUrl ? (
          <img src={imgUrl} alt="" />
        ) : (
          <div className="mb-ph"><span>MCP</span></div>
        )}
      </div>
      <h3 className="d">{ev.title}</h3>
      <small>
        <span>{fmt(ev.date)}</span>
        {ev.location_hint && <span>{ev.location_hint}</span>}
      </small>
    </div>
  )
}

export default function DashboardPage() {
  const [member, setMember] = useState(null)
  const [nextEvent, setNextEvent] = useState(null)
  const [ticket, setTicket] = useState(null)
  const [memberEvents, setMemberEvents] = useState(null)
  const [purchases, setPurchases] = useState(null)
  const [loadingMain, setLoadingMain] = useState(true)
  const [loadingEvents, setLoadingEvents] = useState(false)
  const [loadingPurchases, setLoadingPurchases] = useState(false)
  const [preferenceSaving, setPreferenceSaving] = useState(false)
  const [preferenceMsg, setPreferenceMsg] = useState("")
  const [newsletterConsent, setNewsletterConsent] = useState(true)
  const [error, setError] = useState("")

  useEffect(() => { loadInitialData() }, [])

  async function loadInitialData() {
    setLoadingMain(true)
    const [profileResult, eventResult] = await Promise.all([
      getMemberProfile(),
      safePublicFetch(endpoints.getNextEvent),
    ])
    if (profileResult.error) {
      setError(profileResult.error)
      setLoadingMain(false)
      return
    }
    setMember(profileResult)
    setNewsletterConsent(profileResult.newsletter_consent ?? true)
    const events = eventResult?.data
    const ev = Array.isArray(events) ? events[0] : null
    setNextEvent(ev || null)
    if (ev?.id) {
      const ticketResult = await getMemberTicket(ev.id)
      if (!ticketResult.error) setTicket(ticketResult)
    }
    setLoadingMain(false)
  }

  const loadMemberEvents = useCallback(async () => {
    if (memberEvents !== null) return
    setLoadingEvents(true)
    const result = await getMemberEvents()
    setMemberEvents(Array.isArray(result) ? result : [])
    setLoadingEvents(false)
  }, [memberEvents])

  const loadPurchases = useCallback(async () => {
    if (purchases !== null) return
    setLoadingPurchases(true)
    const result = await getMemberPurchases()
    setPurchases(Array.isArray(result) ? result : [])
    setLoadingPurchases(false)
  }, [purchases])

  async function savePreferences() {
    setPreferenceSaving(true)
    setPreferenceMsg("")
    const result = await updateMemberPreferences(newsletterConsent)
    setPreferenceSaving(false)
    if (result.error) {
      setPreferenceMsg("Errore nel salvataggio.")
    } else {
      setPreferenceMsg("Preferenze aggiornate.")
    }
  }

  if (loadingMain) {
    return (
      <section className="c-ink mb-state">
        <div className="mb-spin" role="status" aria-label="Caricamento…" />
      </section>
    )
  }

  if (error) {
    return (
      <section className="c-ink mb-state">
        <p className="mb-error" role="alert">{error}</p>
      </section>
    )
  }

  const currentYear = new Date().getFullYear()

  return (
    <>
      {/* ── Membership card ── */}
      <section className="c-ink mb-member">
        <div className="mb-member-grid">
          <div>
            <p className={`tag mb-status${member?.subscription_valid ? " is-on" : ""}`}>
              {member?.subscription_valid ? "Tessera attiva" : "Tessera scaduta"}
            </p>
            <h1 className="d mb-name">
              {[member?.name, member?.surname].filter(Boolean).join(" ") || ""}
            </h1>
          </div>

          <div className="mb-card c-paper">
            <span className="logo mb-logo" aria-hidden="true" />
            {member?.end_date && (
              <p className="mb-valid">Valida fino al {fmt(member.end_date)}</p>
            )}
            {member?.wallet_url ? (
              <a href={member.wallet_url} target="_blank" rel="noreferrer" className="btn fill">
                Aggiungi al Wallet →
              </a>
            ) : (
              <p className="tag">Tessera non disponibile</p>
            )}
          </div>
        </div>
      </section>

      {/* ── Next event ── */}
      {nextEvent && (
        <section className="c-orange mb-next">
          <SectionLabel>Prossimo evento</SectionLabel>
          <div className="mb-next-grid">
            <div>
              <h3 className="d mb-next-title">{nextEvent.title}</h3>
              <p className="mb-next-date">
                {fmt(nextEvent.date)}{nextEvent.startTime ? ` · ${nextEvent.startTime}` : ""}
              </p>
            </div>
            <div>
              {ticket?.is_participant ? (
                <Link href={`/events/${nextEvent.slug}/guide`} className="btn fill">
                  Get ready → {nextEvent.title}
                </Link>
              ) : (
                <Link href={`/events/${nextEvent.slug}`} className="btn fill">
                  Compra partecipazione →
                </Link>
              )}
            </div>
          </div>
        </section>
      )}

      {/* ── Events attended ── */}
      <section className="c-ink mb-block">
        <SectionLabel>Eventi a cui hai partecipato</SectionLabel>
        {memberEvents === null ? (
          <button onClick={loadMemberEvents} className="btn" disabled={loadingEvents}>
            {loadingEvents ? "Caricamento…" : "Mostra"}
          </button>
        ) : memberEvents.length === 0 ? (
          <p className="tag mb-empty">Nessun evento registrato</p>
        ) : (
          <div className="posters mb-posters">
            {memberEvents.map((ev) => (
              <EventCard key={ev.id} ev={ev} />
            ))}
          </div>
        )}
      </section>

      {/* ── Purchases ── */}
      <section className="c-paper mb-block">
        <SectionLabel>I tuoi acquisti</SectionLabel>
        {purchases === null ? (
          <button onClick={loadPurchases} className="btn" disabled={loadingPurchases}>
            {loadingPurchases ? "Caricamento…" : "Mostra"}
          </button>
        ) : purchases.length === 0 ? (
          <p className="tag mb-empty">Nessun acquisto registrato</p>
        ) : (
          <div className="facts mb-facts">
            {purchases.map((p) => (
              <div key={p.id}>
                <span>{p.event_title || (p.type === "membership" ? "Tessera" : p.type)}</span>
                <b>{fmtCurrency(p.amount_total, p.currency)} · {fmt(p.timestamp)}</b>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── Renewals ── */}
      <section className="c-green mb-block">
        <SectionLabel>Storico rinnovi</SectionLabel>
        {(member?.renewals?.length > 0) ? (
          <div className="facts mb-facts">
            {[...(member.renewals)].sort((a, b) => (a.year || 0) - (b.year || 0)).map((r) => (
              <div key={r.year} className={r.year === currentYear ? "is-now" : undefined}>
                <span>
                  {r.year}
                  {r.year === currentYear && <span className="tag mb-now">Attivo</span>}
                </span>
                {r.fee != null && <b>{r.fee}€</b>}
              </div>
            ))}
          </div>
        ) : (member?.membership_years?.length > 0) ? (
          <div className="facts mb-facts">
            {member.membership_years.map((y) => (
              <div key={y} className={y === currentYear ? "is-now" : undefined}>
                <span>{y}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="tag mb-empty">Nessun rinnovo registrato</p>
        )}
      </section>

      {/* ── Preferences ── */}
      <section className="c-paper mb-block mb-prefs">
        <SectionLabel>Preferenze comunicazioni</SectionLabel>
        <label className="mb-check">
          <input
            type="checkbox"
            checked={newsletterConsent}
            onChange={(e) => setNewsletterConsent(e.target.checked)}
          />
          <span>Newsletter MCP</span>
        </label>
        <button
          onClick={savePreferences}
          disabled={preferenceSaving}
          className="btn fill"
        >
          {preferenceSaving ? "Salvataggio…" : "Salva preferenze"}
        </button>
        <p className="feedback" aria-live="polite">{preferenceMsg}</p>
      </section>
    </>
  )
}
