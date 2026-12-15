"use client"

import { useEffect, useState, Suspense } from "react"
import Link from "next/link"
import { EVENT_CONTENT_COMPONENT, EVENT_STATUSES, PURCHASE_MODES, resolvePurchaseMode } from "@/config/events-utils"
import { analytics } from "@/config/firebase"
import { getImageUrl } from "@/config/firebaseStorage"
import { logEvent } from "firebase/analytics"
import PaymentWarningModal from "@/components/popups/PaymentWarningModal"
import "./event.css"

const FALLBACK_POSTER = "/videos/oneshot-home-poster.jpg"

const HOW_TO_JOIN = [
  ["01", "Buy participation", "Complete the purchase on this page."],
  ["02", "Check your email", "Your membership card arrives as a Wallet pass."],
  ["03", "Get directions", "The exact location is revealed in your confirmation."],
  ["04", "Show up", "Scan your card at the door. That's it."],
]

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

function formatDateDisplay(dateString) {
  try {
    const [day, month, year] = (dateString || "").split("-").map(Number)
    const d = new Date(year, month - 1, day)
    return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
  } catch {
    return dateString || ""
  }
}

// Availability and who can buy: the same labels as the events list.
function eventLabels(event) {
  const labels = []
  if (event?.status === EVENT_STATUSES.COMING_SOON) labels.push("Coming soon")
  if (event?.status === EVENT_STATUSES.SOLD_OUT) labels.push("Sold out")
  if (event?.status === EVENT_STATUSES.ENDED) labels.push("Ended")
  const mode = resolvePurchaseMode(event)
  if (mode === PURCHASE_MODES.ONLY_MEMBERS || mode === PURCHASE_MODES.ONLY_ALREADY_REGISTERED_MEMBERS) {
    labels.push("Members only")
  } else if (mode === PURCHASE_MODES.ON_REQUEST) {
    labels.push("On request")
  }
  return labels
}

function Labels({ event }) {
  const labels = eventLabels(event)
  if (labels.length === 0) return null
  return (
    <span className="evd-tags">
      {labels.map((label) => (
        <span key={label} className="tag">{label}</span>
      ))}
    </span>
  )
}

function EventTop({ event, imageUrl, imageResolved }) {
  const lineup = (event?.lineup || []).filter((a) => a?.trim?.())
  const location = event?.locationHint || event?.location
  const timeStr = event?.startTime ? `${event.startTime}${event.endTime ? ` — ${event.endTime}` : ""}` : null
  const facts = [
    ["Date", formatDateDisplay(event?.date)],
    timeStr ? ["Doors", timeStr] : null,
    lineup.length ? ["Line-up", lineup.join(" · ")] : null,
    location ? ["Area", location] : null,
    ["Location", "Exact address revealed after purchase"],
  ].filter((row) => row && row[1])
  const canBuy = (event?.status || EVENT_STATUSES.ACTIVE) === EVENT_STATUSES.ACTIVE
  // Generic poster only when the event has no image (or it failed to load); while the URL
  // resolves the 4:5 box is reserved and left empty, so there is no wrong-art flash or shift.
  const showFallback = !event?.image || (imageResolved && !imageUrl)

  return (
    <section className="c-paper evd-top">
      <Link href="/events" className="evd-back">← All Events</Link>
      <div className="next evd-next">
        <div className={`poster${showFallback ? " is-fallback" : ""}`}>
          {showFallback ? (
            <img src={FALLBACK_POSTER} alt="" loading="eager" fetchPriority="high" />
          ) : (
            imageUrl && <img src={imageUrl} alt={event?.title || "Event poster"} loading="eager" fetchPriority="high" />
          )}
        </div>
        <div className="evd-main">
          <Labels event={event} />
          <h1 className="d title">{event?.title}</h1>
          <div className="facts">
            {facts.map(([label, value]) => (
              <div key={label}>
                <span>{label}</span>
                <b>{value}</b>
              </div>
            ))}
          </div>
          {canBuy && (
            <a className="btn fill" href="#tickets">
              {event?.price != null && event.price !== "" && Number(event.price) === 0
                ? "Get your free ticket ↓"
                : `Get your ticket${Number(event?.price) > 0 ? ` · from €${Number(event.price)}` : ""} ↓`}
            </a>
          )}
        </div>
      </div>
    </section>
  )
}

function EventInfo({ event }) {
  const lineup = event?.lineup?.filter((a) => a?.trim?.()) || []
  const photoCount = Number(event?.photosCount || 0)
  const hasPhotos = Boolean(event?.photosReady || photoCount > 0)
  const galleryHref = `/events-foto/${event?.slug}`

  return (
    <section className="c-paper evd-info">
      <div className="evd-cols">
        <div className="evd-col">
          {event?.note && (
            <div className="evd-block">
              <h2 className="evd-label">About this event</h2>
              <p className="evd-note">{event.note}</p>
            </div>
          )}

          <div className="evd-block">
            <h2 className="evd-label">Artists</h2>
            {lineup.length === 0 ? (
              <p className="evd-empty">Lineup to be announced.</p>
            ) : (
              <ol className="evd-lineup">
                {lineup.map((artist, i) => {
                  const name = typeof artist === "string" ? artist : artist?.name || ""
                  const role = typeof artist === "object" ? artist?.role : null
                  return (
                    <li key={i}>
                      <span className="n">{String(i + 1).padStart(2, "0")}</span>
                      <span className="name">{name}</span>
                      {role && <span className="role">{role}</span>}
                    </li>
                  )
                })}
              </ol>
            )}
          </div>

          <div className="evd-block">
            <div className="evd-label-row">
              <h2 className="evd-label">From the Night</h2>
              {hasPhotos && <Link href={galleryHref} className="btn evd-gallery-link">View Full Gallery →</Link>}
            </div>
            {hasPhotos ? (
              <>
                <p className="evd-note">
                  {photoCount > 0 ? `${photoCount} photos from this event are available in the gallery.` : "Photos from this event are available in the gallery."}
                </p>
                <Link href={galleryHref} className="btn fill">Open Gallery →</Link>
              </>
            ) : (
              <p className="evd-empty">Photos will be available after the event.</p>
            )}
          </div>
        </div>

        <div className="evd-col">
          <h2 className="evd-label">How to join</h2>
          <ol className="evd-steps">
            {HOW_TO_JOIN.map(([n, t, b]) => (
              <li key={n}>
                <span className="n">{n}</span>
                <div>
                  <h3>{t}</h3>
                  <p>{b}</p>
                </div>
              </li>
            ))}
          </ol>
          <img className="evd-card" src="/tessera-mockup.png" alt="Tessera MCP" width={180} height={113} />
        </div>
      </div>
    </section>
  )
}

function LoadingSpinner() {
  return (
    <section className="c-orange evd-loading">
      <p role="status">Loading…</p>
    </section>
  )
}

function ErrorBanner({ msg }) {
  return (
    <div data-ws9-reset className="evd-page">
      <section className="c-paper evd-error">
        <p role="alert">{msg}</p>
        <Link href="/events" className="btn">← All Events</Link>
      </section>
    </div>
  )
}

export function EventContent({ id, event, settings, error }) {
  const [showInfo, setShowInfo] = useState(Boolean(settings?.payment_blocked))
  const [eventImageUrl, setEventImageUrl] = useState(null)
  const [imageResolved, setImageResolved] = useState(false)

  useEffect(() => {
    if (event && analytics) {
      try {
        logEvent(analytics, "page_event_view", {
          event_id: id,
          event_title: event.title ?? "Untitled",
          purchase_mode: resolvePurchaseMode(event),
        })
      } catch {}
    }
  }, [id, event])

  useEffect(() => {
    setShowInfo(Boolean(settings?.payment_blocked))
  }, [settings?.payment_blocked])

  useEffect(() => {
    let mounted = true

    if (!event?.image) {
      setEventImageUrl(null)
      setImageResolved(true)
      return () => {
        mounted = false
      }
    }

    setImageResolved(false)
    getImageUrl("events", `${event.image}.jpg`)
      .then((url) => {
        if (mounted) {
          setEventImageUrl(url)
          setImageResolved(true)
        }
      })
      .catch(() => {
        if (mounted) {
          setEventImageUrl(null)
          setImageResolved(true)
        }
      })

    return () => {
      mounted = false
    }
  }, [event?.image])

  if (error) return <ErrorBanner msg={error} />
  if (!event || !settings) return <ErrorBanner msg="Evento non disponibile" />

  const Content = EVENT_CONTENT_COMPONENT

  return (
    <div data-ws9-reset className="evd-page">
      <PaymentWarningModal
        open={showInfo}
        onClose={() => setShowInfo(false)}
        price={event.price ?? 18}
        iban={settings.company_iban}
        intestatario={settings.company_intestatario}
      />

      <EventTop event={event} imageUrl={eventImageUrl} imageResolved={imageResolved} />

      {/* Purchase section */}
      <Suspense fallback={<LoadingSpinner />}>
        <Content id={id} event={event} settings={settings} membershipPrice={settings?.membership_price_per_year ?? null} />
      </Suspense>

      <EventInfo event={event} />
    </div>
  )
}
