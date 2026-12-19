"use client"

import { useState, useEffect, useMemo } from "react"
import Link from "next/link"
import { getAllEvents } from "@/services/events"
import { routes, getRoute } from "@/config/routes"
import { useReveal } from "@/hooks/useReveal"
import { EVENT_STATUSES, PURCHASE_MODES } from "@/config/events-utils"
import { getImageUrl } from "@/config/firebaseStorage"
import "./events.css"

const FALLBACK_POSTER = "/videos/oneshot-home-poster.jpg"

function parseEventDate(dateString) {
  try {
    const [day, month, year] = (dateString || "").split("-").map(Number)
    return new Date(year, month - 1, day)
  } catch {
    return new Date(0)
  }
}

function formatEventDate(dateString) {
  try {
    const [day, month, year] = (dateString || "").split("-").map(Number)
    return `${day.toString().padStart(2, "0")}.${month.toString().padStart(2, "0")}.${year}`
  } catch {
    return dateString || ""
  }
}

function formatLongDate(dateStr) {
  const [day, month, year] = String(dateStr || "").split("-").map(Number)
  if (!day || !month || !year) return dateStr || ""
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-GB", {
    weekday: "long", day: "numeric", month: "long", timeZone: "UTC",
  })
}

function formatMonth(dateStr) {
  const [, month, year] = String(dateStr || "").split("-").map(Number)
  if (!month || !year) return "MCP"
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-GB", {
    month: "short", year: "numeric", timeZone: "UTC",
  })
}

// Labels that must stay visible: availability and who can buy.
function eventLabels(ev) {
  const labels = []
  if (ev.status === EVENT_STATUSES.COMING_SOON) labels.push("Coming soon")
  if (ev.status === EVENT_STATUSES.SOLD_OUT) labels.push("Sold out")
  if (ev.status === EVENT_STATUSES.ENDED) labels.push("Ended")
  const mode = ev.purchase_mode || ev.purchaseMode
  if (mode === PURCHASE_MODES.ONLY_MEMBERS || mode === PURCHASE_MODES.ONLY_ALREADY_REGISTERED_MEMBERS) {
    labels.push("Members only")
  } else if (mode === PURCHASE_MODES.ON_REQUEST) {
    labels.push("On request")
  }
  return labels
}

function Labels({ ev }) {
  const labels = eventLabels(ev)
  if (labels.length === 0) return null
  return (
    <span className="ev-tags">
      {labels.map((label) => (
        <span key={label} className="tag">{label}</span>
      ))}
    </span>
  )
}

function EventImage({ image, alt, priority = false }) {
  const [src, setSrc] = useState(null)
  useEffect(() => {
    let alive = true
    if (!image) return undefined
    getImageUrl("events", `${image}.jpg`)
      .then((url) => { if (alive && url) setSrc(url) })
      .catch(() => {})
    return () => { alive = false }
  }, [image])
  return <img src={src || FALLBACK_POSTER} alt={src ? alt : ""} loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : undefined} />
}

function UpcomingEvent({ ev, first = false }) {
  const href = getRoute(routes.events.details, ev.slug)
  const lineup = (ev.lineup || []).filter((a) => a && a.trim() !== "")
  const doors = ev.startTime && ev.endTime ? `${ev.startTime} – ${ev.endTime}` : ev.startTime || ""
  const facts = [
    ["Date", formatLongDate(ev.date)],
    ["Doors", doors],
    ["Line-up", lineup.join(" · ")],
    ["Location", ev.locationHint || ev.location || "Sent after purchase"],
  ].filter(([, value]) => value)
  const isActive = ev.status === EVENT_STATUSES.ACTIVE

  return (
    <article className="next ev-next">
      <Link className="poster" href={href} tabIndex={-1} aria-hidden="true">
        <EventImage image={ev.image} alt="" priority={first} />
      </Link>
      <div>
        <Labels ev={ev} />
        <h2 className="d title">{ev.title}</h2>
        <div className="facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <span>{label}</span>
              <b>{value}</b>
            </div>
          ))}
        </div>
        {isActive ? (
          <Link className="btn fill" href={href}>
            {ev.price != null && ev.price !== "" && Number(ev.price) === 0
              ? "Get your free ticket"
              : `Get your ticket${Number(ev.price) > 0 ? ` · from €${Number(ev.price)}` : ""}`}
          </Link>
        ) : (
          <Link className="btn" href={href}>
            More info →
          </Link>
        )}
      </div>
    </article>
  )
}

function PastEvent({ ev }) {
  const href = getRoute(routes.events.details, ev.slug)
  return (
    <Link className="card" href={href}>
      <div className="ph">
        <EventImage image={ev.image} alt={ev.title || "MCP event"} />
        <Labels ev={ev} />
      </div>
      <h3 className="d">{ev.title}</h3>
      <small>
        <span>{formatMonth(ev.date)}</span>
        <span>DETAILS →</span>
      </small>
    </Link>
  )
}

const FILTERS = ["upcoming", "past", "all"]

export default function EventsClient({ initialEvents, initialError }) {
  useReveal()
  const [events, setEvents] = useState(() => initialEvents || [])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(initialError)
  const [activeFilter, setActiveFilter] = useState("upcoming")

  useEffect(() => {
    if (Array.isArray(initialEvents) && initialEvents.length > 0) return
    let cancelled = false
    setLoading(true)
    ;(async () => {
      try {
        const { success, events: fetched, error: fetchError } = await getAllEvents({ view: "card" })
        if (cancelled) return
        if (!success || !Array.isArray(fetched)) { setError(fetchError || "Unable to load events."); setEvents([]); return }
        setEvents(fetched)
        setError(null)
      } catch {
        if (!cancelled) setError("An error occurred.")
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [initialEvents])

  const sorted = useMemo(() =>
    [...events].sort((a, b) => parseEventDate(b.date) - parseEventDate(a.date)),
    [events]
  )

  const filtered = useMemo(() => {
    const today = new Date()
    if (activeFilter === "upcoming") return sorted.filter(e => parseEventDate(e.date) >= today)
    if (activeFilter === "past") return sorted.filter(e => parseEventDate(e.date) < today)
    return sorted
  }, [sorted, activeFilter])

  const today = new Date()
  const upcoming = filtered.filter((e) => parseEventDate(e.date) >= today).reverse()
  const past = filtered.filter((e) => parseEventDate(e.date) < today)
  const empty = !loading && !error && filtered.length === 0

  return (
    <div data-ws9-reset className="ev-page">
      <section className="c-paper ev-top">
        <div className="head">
          <h1 className="d pg-title">Events</h1>
          <div className="actions" role="group" aria-label="Filter events">
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                className={`btn ev-filter${activeFilter === f ? " fill" : ""}`}
                aria-pressed={activeFilter === f}
                onClick={() => setActiveFilter(f)}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
        {loading && <p className="ev-msg" role="status">Loading…</p>}
        {error && <p className="ev-msg ev-error" role="alert">{error}</p>}
        {empty && <p className="ev-msg">No events found.</p>}
        {upcoming.map((ev, i) => (
          <UpcomingEvent key={ev.id || ev.slug || i} ev={ev} first={i === 0} />
        ))}
      </section>
      {past.length > 0 && (
        <section className="c-green ev-past">
          <div className="head">
            <h2 className="d">Past events</h2>
          </div>
          <div className="posters">
            {past.map((ev, i) => (
              <PastEvent key={ev.id || ev.slug || i} ev={ev} />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
