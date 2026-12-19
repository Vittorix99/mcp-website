"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { routes, getRoute } from "@/config/routes"
import { getImageUrl } from "@/config/firebaseStorage"
import { sendNewsLetterRequest } from "@/services/newsLetter"

const FALLBACK_POSTER = "/videos/oneshot-home-poster.jpg"

// Event dates are stored as "dd-mm-yyyy".
function formatEventDate(dateStr) {
  if (!dateStr) return ""
  const [day, month, year] = String(dateStr).split("-").map(Number)
  if (!day || !month || !year) return dateStr
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })
}

function Poster({ image, alt }) {
  const [src, setSrc] = useState(null)

  useEffect(() => {
    let alive = true
    if (!image) return undefined
    getImageUrl("events", `${image}.jpg`)
      .then((url) => {
        if (alive && url) setSrc(url)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [image])

  return (
    <div className="poster">
      <img src={src || FALLBACK_POSTER} alt={src ? alt : ""} />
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
    <>
      <label className="ulabel" htmlFor="next-email">
        Email
      </label>
      <form className="uform" onSubmit={handleSubmit}>
        <input
          id="next-email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="your@email.com"
        />
        <button type="submit" disabled={status === "pending"}>
          {status === "pending" ? "Sending…" : "Notify me →"}
        </button>
      </form>
      <p className="feedback" aria-live="polite">
        {feedback}
      </p>
    </>
  )
}

function EventDetails({ event }) {
  const lineup = (event.lineup || []).filter((a) => a && a.trim() !== "")
  const doors = event.startTime && event.endTime ? `${event.startTime} – ${event.endTime}` : event.startTime || ""
  const location = event.locationHint || event.location || "Sent after purchase"
  const facts = [
    ["Date", formatEventDate(event.date)],
    ["Doors", doors],
    ["Line-up", lineup.join(" · ")],
    ["Location", location],
  ].filter(([, value]) => value)
  const href = getRoute(routes.events.details, event.slug)
  const isActive = event.status === "active"

  return (
    <div>
      <h2 className="d">
        Next up:
        <span className="title">{event.title}</span>
      </h2>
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
          {event.price != null && event.price !== "" && Number(event.price) === 0
            ? "Get your free ticket"
            : `Get your ticket${Number(event.price) > 0 ? ` · from €${Number(event.price)}` : ""}`}
        </Link>
      ) : (
        <Link className="btn" href={href}>
          More info →
        </Link>
      )}
    </div>
  )
}

function EmptyState({ latestEpisode }) {
  return (
    <div>
      <h2 className="d">
        Next up:
        <span className="title">soon.</span>
      </h2>
      <p className="lead">No date announced yet. Leave your email and we&apos;ll tell you the moment the next one goes live.</p>
      <NewsletterForm />
      {latestEpisode?.title && (
        <div className="facts">
          <div>
            <span>Meanwhile on the radio</span>
            <b>
              <Link href={routes.radio}>{latestEpisode.title} →</Link>
            </b>
          </div>
        </div>
      )}
    </div>
  )
}

export function NextEvent({ event, latestEpisode }) {
  return (
    <section className="next c-paper" id="next">
      <Poster image={event?.image} alt={event ? `${event.title} poster` : ""} />
      {event ? <EventDetails event={event} /> : <EmptyState latestEpisode={latestEpisode} />}
    </section>
  )
}
