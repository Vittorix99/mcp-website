"use client"

import { useState } from "react"
import Link from "next/link"
import { routes, getRoute } from "@/config/routes"
import { sendNewsLetterRequest } from "@/services/newsLetter"

function formatEventDate(dateStr) {
  if (!dateStr) return ""
  try {
    const [day, month, year] = dateStr.split("-").map(Number)
    return `${day.toString().padStart(2, "0")}.${month.toString().padStart(2, "0")}.${year}`
  } catch {
    return dateStr
  }
}

function EventFacts({ event }) {
  const formattedDate = formatEventDate(event.date)
  const filteredLineup = (event.lineup || []).filter(a => a.trim() !== "")
  const publicLocation = event.locationHint || event.location || ""
  const timeStr = event.startTime && event.endTime ? `${event.startTime} — ${event.endTime}` : ""
  const eventHref = getRoute(routes.events.details, event.slug)
  const isActive = event.status === "active"

  return (
    <div>
      {formattedDate && (
        <p style={{ margin: "0 0 16px", fontStyle: "italic", color: "var(--ink)", opacity: 0.6 }}>
          {formattedDate}
        </p>
      )}

      <h3
        className="h-d"
        style={{
          margin: "0 0 28px",
          fontSize: "clamp(32px, 4.5vw, 64px)",
          textTransform: "uppercase",
          color: "var(--ink)",
        }}
      >
        {event.title}
      </h3>

      <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginBottom: "32px" }}>
        {[
          ["Location", publicLocation],
          ["Time", timeStr],
          event.price != null ? ["Price", `from €${event.price}`] : null,
        ]
          .filter(Boolean)
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} style={{ display: "flex", gap: "20px", alignItems: "baseline" }}>
              <p
                style={{
                  margin: 0,
                  fontSize: "11px",
                  fontWeight: 700,
                  letterSpacing: "0.3em",
                  textTransform: "uppercase",
                  color: "var(--ink)",
                  opacity: 0.6,
                  minWidth: "72px",
                }}
              >
                {k}
              </p>
              <p style={{ margin: 0, color: "var(--ink)" }}>{v}</p>
            </div>
          ))}
      </div>

      {filteredLineup.length > 0 && (
        <div style={{ marginBottom: "36px" }}>
          <p
            style={{
              margin: "0 0 12px",
              fontSize: "11px",
              fontWeight: 700,
              letterSpacing: "0.3em",
              textTransform: "uppercase",
              color: "var(--ink)",
              opacity: 0.6,
            }}
          >
            Lineup
          </p>
          {filteredLineup.map((artist, i) => (
            <p
              key={i}
              style={{
                margin: 0,
                padding: "6px 0",
                fontWeight: i === 0 ? 700 : 400,
                textTransform: "uppercase",
                color: "var(--ink)",
                opacity: i === 0 ? 1 : 0.7,
                borderBottom: i < filteredLineup.length - 1 ? "1px solid rgba(17,16,14,0.1)" : "none",
              }}
            >
              {artist}
            </p>
          ))}
        </div>
      )}

      {isActive ? (
        <Link
          href={eventHref}
          style={{
            display: "inline-block",
            padding: "14px 36px",
            background: "var(--ink)",
            color: "var(--paper)",
            fontWeight: 700,
            letterSpacing: "0.1em",
            textTransform: "uppercase",
            textDecoration: "none",
          }}
        >
          Tickets &amp; Info →
        </Link>
      ) : (
        <Link
          href={eventHref}
          style={{
            display: "inline-block",
            padding: "14px 36px",
            border: "1px solid var(--ink)",
            color: "var(--ink)",
            fontWeight: 700,
            letterSpacing: "0.1em",
            textTransform: "uppercase",
            textDecoration: "none",
          }}
        >
          More Info →
        </Link>
      )}
    </div>
  )
}

function NewsletterForm() {
  const [email, setEmail] = useState("")
  const [status, setStatus] = useState("idle")
  const [feedback, setFeedback] = useState("")

  async function handleSubmit(e) {
    e.preventDefault()
    if (!email) return
    setStatus("pending")
    setFeedback("")
    const result = await sendNewsLetterRequest({ email })
    if (result.success) {
      setStatus("success")
      setFeedback(result.message || "You're on the list.")
      setEmail("")
    } else {
      setStatus("error")
      setFeedback(result.error || result.message || "Something went wrong.")
    }
  }

  return (
    <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "12px", maxWidth: "420px" }}>
      <div style={{ display: "flex", gap: "8px" }}>
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@email.com"
          aria-label="Email address"
          style={{
            flex: 1,
            padding: "12px 14px",
            background: "transparent",
            border: "1px solid var(--ink)",
            color: "var(--ink)",
          }}
        />
        <button
          type="submit"
          disabled={status === "pending"}
          style={{
            padding: "12px 24px",
            background: "var(--ink)",
            color: "var(--paper)",
            border: "none",
            fontWeight: 700,
            letterSpacing: "0.1em",
            textTransform: "uppercase",
            cursor: status === "pending" ? "default" : "pointer",
            opacity: status === "pending" ? 0.6 : 1,
          }}
        >
          {status === "pending" ? "Sending…" : "Subscribe"}
        </button>
      </div>
      <p aria-live="polite" style={{ margin: 0, color: "var(--ink)", opacity: 0.75 }}>{feedback}</p>
    </form>
  )
}

function EmptyState({ latestEpisode }) {
  return (
    <div>
      {latestEpisode?.title && (
        <div style={{ marginBottom: "32px" }}>
          <p
            style={{
              margin: "0 0 10px",
              fontSize: "11px",
              fontWeight: 700,
              letterSpacing: "0.3em",
              textTransform: "uppercase",
              color: "var(--ink)",
              opacity: 0.6,
            }}
          >
            Latest from the radio
          </p>
          <h3
            className="h-d"
            style={{
              margin: "0 0 10px",
              fontSize: "clamp(24px, 3vw, 36px)",
              textTransform: "uppercase",
              color: "var(--ink)",
            }}
          >
            {latestEpisode.title}
          </h3>
          {latestEpisode.description && (
            <p style={{ margin: 0, color: "var(--ink)", opacity: 0.7 }}>
              {latestEpisode.description}
            </p>
          )}
        </div>
      )}

      <p
        style={{
          margin: "0 0 12px",
          fontSize: "11px",
          fontWeight: 700,
          letterSpacing: "0.3em",
          textTransform: "uppercase",
          color: "var(--ink)",
          opacity: 0.6,
        }}
      >
        No event announced yet
      </p>
      <p style={{ margin: "0 0 20px", color: "var(--ink)", opacity: 0.75, maxWidth: "48ch" }}>
        Join the list and we&apos;ll email you the moment the next one goes live.
      </p>
      <NewsletterForm />
    </div>
  )
}

export function NextEvent({ event, latestEpisode }) {
  return (
    <section
      id="next"
      style={{
        padding: "clamp(64px, 10vw, 120px) var(--pad)",
        background: "var(--paper)",
        color: "var(--ink)",
      }}
    >
      <div style={{ maxWidth: "960px", margin: "0 auto" }}>
        <h2
          style={{
            margin: "0 0 24px",
            fontSize: "11px",
            fontWeight: 700,
            letterSpacing: "0.3em",
            textTransform: "uppercase",
            color: "var(--ink)",
            opacity: 0.6,
          }}
        >
          Next Event
        </h2>

        {event ? <EventFacts event={event} /> : <EmptyState latestEpisode={latestEpisode} />}
      </div>
    </section>
  )
}
