"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import "./photos.css"

const EAGER_COVER_COUNT = 8

function parseAlbumDate(dateString) {
  const [day, month, year] = String(dateString || "").split("-").map(Number)
  if (!day || !month || !year) return 0
  return Date.UTC(year, month - 1, day)
}

function formatMonth(dateString) {
  const [, month, year] = String(dateString || "").split("-").map(Number)
  if (!month || !year) return "MCP"
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-GB", {
    month: "short", year: "numeric", timeZone: "UTC",
  })
}

function preloadImage(src) {
  return new Promise((resolve) => {
    if (!src || typeof window === "undefined") {
      resolve()
      return
    }

    const img = new window.Image()
    img.decoding = "async"
    img.onload = () => {
      if (typeof img.decode === "function") {
        img.decode().catch(() => {}).finally(resolve)
        return
      }
      resolve()
    }
    img.onerror = resolve
    img.src = src
  })
}

function EventCoverCard({ ev, index }) {
  const isEager = index < EAGER_COVER_COUNT

  return (
    <Link
      className="card"
      href={`/events-foto/${ev.slug}`}
      prefetch={false}
      style={isEager ? undefined : { contentVisibility: "auto", containIntrinsicSize: "auto 520px" }}
    >
      <div className="ph">
        {ev.coverPhoto ? (
          <img
            src={ev.coverPhoto}
            alt={ev.title || "MCP event"}
            loading={isEager ? "eager" : "lazy"}
            fetchPriority={isEager ? "high" : "low"}
            decoding="async"
          />
        ) : (
          <span className="ph-none">Cover photo</span>
        )}
      </div>
      <h3 className="d">{ev.title}</h3>
      <small>
        <span>{formatMonth(ev.date)}</span>
        <span>PHOTOS →</span>
      </small>
    </Link>
  )
}

function CoverGridSkeleton({ count = EAGER_COVER_COUNT }) {
  const items = Array.from({ length: Math.max(1, count) })

  return (
    <div className="posters" aria-hidden="true">
      {items.map((_, index) => (
        <div key={index} className="card ph-skel">
          <div className="ph" />
          <h3 className="d" />
          <small><span /></small>
        </div>
      ))}
    </div>
  )
}

export default function EventPhotosClient({ initialEvents, initialError }) {
  const [events, setEvents] = useState(() => Array.isArray(initialEvents) ? initialEvents : [])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(initialError || null)
  const [coversReady, setCoversReady] = useState(false)
  const fetchedRef = useRef(false)
  const hasServerPayloadRef = useRef(Array.isArray(initialEvents) && !initialError)

  useEffect(() => {
    if (events.length > 0 || fetchedRef.current || hasServerPayloadRef.current) return

    fetchedRef.current = true
    let cancelled = false
    setLoading(true)
    setError(null)

    ;(async () => {
      try {
        const response = await fetch("/api/event-photo-albums", { cache: "force-cache" })
        const data = await response.json().catch(() => ({}))
        if (cancelled) return

        if (!response.ok || !Array.isArray(data.events)) {
          setError(data.error || "Unable to load event photos.")
          setEvents([])
          return
        }

        setEvents(data.events)
      } catch {
        if (!cancelled) setError("Unable to load event photos.")
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    return () => { cancelled = true }
  }, [events.length])

  useEffect(() => {
    if (!events.length) {
      setCoversReady(true)
      return
    }

    let cancelled = false
    setCoversReady(false)

    const coverUrls = events
      .slice(0, EAGER_COVER_COUNT)
      .map((event) => event.coverPhoto)
      .filter(Boolean)

    if (!coverUrls.length) {
      setCoversReady(true)
      return
    }

    Promise.allSettled(coverUrls.map(preloadImage)).then(() => {
      if (!cancelled) setCoversReady(true)
    })

    return () => { cancelled = true }
  }, [events])

  const sorted = useMemo(
    () => [...events].sort((x, y) => parseAlbumDate(y.date) - parseAlbumDate(x.date)),
    [events]
  )

  const showCoverSkeleton = loading || (!error && events.length > 0 && !coversReady)
  const showAlbums = !loading && !error && coversReady && sorted.length > 0
  const showEmpty = !loading && !error && coversReady && events.length === 0

  return (
    <div data-ws9-reset className="ph-page">
      <section className="c-paper ph-top">
        <Link href="/" className="back">← Home</Link>
        <div className="head">
          <h1 className="d pg-title">Photos</h1>
          <p className="ph-sub">Every event, documented.</p>
        </div>
        {showCoverSkeleton && <p className="ph-msg" role="status">Loading…</p>}
        {!loading && error && <p className="ph-msg ph-error" role="alert">{error}</p>}
        {showEmpty && <p className="ph-msg">No event photos available yet.</p>}
      </section>

      {(showCoverSkeleton || showAlbums) && (
        <section className="c-green ph-albums">
          {showCoverSkeleton && (
            <CoverGridSkeleton count={Math.min(events.length || EAGER_COVER_COUNT, EAGER_COVER_COUNT)} />
          )}
          {showAlbums && (
            <div className="posters">
              {sorted.map((ev, i) => (
                <EventCoverCard key={ev.id || ev.slug || i} ev={ev} index={i} />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
