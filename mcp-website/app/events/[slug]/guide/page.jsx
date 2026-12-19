import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import Link from "next/link"
import { endpoints, getServerBaseUrl } from "@/config/endpoints"
import "./guide.css"


// ── JWT helpers ───────────────────────────────────────────────────────────────

function decodeJwtClaims(token) {
  try {
    const payload = token.split(".")[1]
    const json = Buffer.from(payload, "base64url").toString("utf8")
    return JSON.parse(json)
  } catch {
    return {}
  }
}

// ── Server-side fetchers ──────────────────────────────────────────────────────

async function fetchGuide(slug) {
  try {
    const url = `${endpoints.getEventGuide}?slug=${encodeURIComponent(slug)}`
    const res = await fetch(url, { cache: "no-store" })
    if (!res.ok) return null
    const data = await res.json()
    return data?.error ? null : data
  } catch {
    return null
  }
}

async function fetchTicket(eventId, token) {
  try {
    const url = `${endpoints.member.ticket}?event_id=${encodeURIComponent(eventId)}`
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    })
    if (res.status === 401) return { expired: true }
    if (!res.ok) return null
    return res.json()
  } catch {
    return null
  }
}

async function fetchLocation(eventId, token) {
  try {
    const url = `${endpoints.member.getEventLocation}?event_id=${encodeURIComponent(eventId)}`
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    })
    if (!res.ok) return null
    return res.json()
  } catch {
    return null
  }
}

// ── UI components (pure, no hooks) ───────────────────────────────────────────

function fmt(dateStr) {
  if (!dateStr) return ""
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return dateStr
  return d.toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" })
}

// Standalone document: no site chrome, so it carries the WS9 tokens itself.
function GuideDoc({ children }) {
  return (
    <div data-ws9>
      <div data-ws9-reset className="gd c-paper">
        <article className="gd-doc">{children}</article>
      </div>
    </div>
  )
}

function Logo() {
  return (
    <Link href="/" className="gd-logo">
      <span className="logo" aria-hidden="true" />
      <span className="sr-only">MCP</span>
    </Link>
  )
}

function SectionBlock({ section }) {
  const isWarning = section.type === "warning"
  const isChecklist = section.type === "checklist"
  const lines = (section.content || "").split("\n")
  return (
    <section className={`gd-block${isWarning ? " warn" : ""}`}>
      <h2 className="gd-label">{isWarning ? "⚠ " : ""}{section.title}</h2>
      {isChecklist ? (
        <ul className="gd-list">
          {lines.map((line, i) => {
            const text = line.startsWith("- ") ? line.slice(2) : line
            return text ? (
              <li key={i}>
                <span className="dash" aria-hidden="true">—</span>
                <span>{text}</span>
              </li>
            ) : null
          })}
        </ul>
      ) : (
        <p className="gd-text">{section.content}</p>
      )}
    </section>
  )
}

function LocationBlock({ location, hint }) {
  return (
    <section className="gd-block">
      <h2 className="gd-label">Location</h2>
      {location.label && <p className="gd-place">{location.label}</p>}
      {(hint || location.hint) && <p className="gd-text">{hint || location.hint}</p>}
      {location.address && <p className="gd-text">{location.address}</p>}
      {location.maps_url && (
        <a href={location.maps_url} target="_blank" rel="noreferrer" className="gd-link">
          Apri in Google Maps →
        </a>
      )}
      {location.maps_embed_url && (
        <div className="gd-map">
          <iframe src={location.maps_embed_url} width="100%" height="260" style={{ border: "none", display: "block" }} loading="lazy" title="Mappa evento" allowFullScreen />
        </div>
      )}
    </section>
  )
}

// ── Access-denied screens ─────────────────────────────────────────────────────

function AccessDeniedScreen({ title, message, cta }) {
  return (
    <GuideDoc>
      <Logo />
      <p className="gd-eyebrow">Guide</p>
      {title && <h1 className="d gd-title">{title}</h1>}
      <p className="gd-cta">{cta}</p>
      {message && <p className="gd-text">{message}</p>}
    </GuideDoc>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default async function EventGuidePage({ params }) {
  const { slug } = await params

  // 1. Read token from cookie (middleware already blocked if missing)
  const cookieStore = await cookies()
  const token = cookieStore.get("mcp_auth_token")?.value
  if (!token) redirect(`/login?redirect=/events/${slug}/guide`)

  // 2. Decode JWT claims (no crypto verification — the backend does that)
  const claims = decodeJwtClaims(token)
  const isAdmin = !!claims?.admin

  // 3. Fetch guide (public)
  const guide = await fetchGuide(slug)
  if (!guide) {
    return (
      <AccessDeniedScreen
        cta="La guide per questo evento non è ancora disponibile."
      />
    )
  }

  const { event_id, event_title, event_date, event_start_time, location_hint, lineup, guide: guideData } = guide

  // 4. Check access
  let ticket = null
  if (!isAdmin) {
    const ticketResult = await fetchTicket(event_id, token)

    // Token scaduto: il client si deve ri-autenticare
    if (ticketResult?.expired) {
      redirect(`/login?redirect=/events/${slug}/guide`)
    }

    if (!ticketResult?.is_participant) {
      return (
        <AccessDeniedScreen
          title={event_title}
          cta="Non hai acquistato la partecipazione a questo evento"
        />
      )
    }
    ticket = ticketResult
  }

  // 5. Fetch location (non-blocking: se non disponibile si mostra solo location_hint)
  const location = await fetchLocation(event_id, token)

  // 6. Render full guide
  const { sections } = guideData

  return (
    <GuideDoc>
      <Logo />

      <header className="gd-head">
        <p className="gd-eyebrow">Guide</p>
        <h1 className="d gd-title">{event_title}</h1>
        <p className="gd-when">
          {fmt(event_date)}{event_start_time ? ` · ${event_start_time}` : ""}
        </p>
        {lineup?.length > 0 && <p className="gd-lineup">{lineup.join(", ")}</p>}
      </header>

      {location ? (
        <LocationBlock location={location} hint={location_hint} />
      ) : location_hint ? (
        <section className="gd-block">
          <h2 className="gd-label">Location</h2>
          <p className="gd-text">{location_hint}</p>
        </section>
      ) : null}

      {sections?.map((s) => (
        <SectionBlock key={s.id} section={s} />
      ))}

      {(ticket?.ticket_pdf_url || ticket?.wallet_url) && (
        <div className="gd-actions">
          {ticket.ticket_pdf_url && (
            <a href={ticket.ticket_pdf_url} target="_blank" rel="noreferrer" className="btn fill">
              Scarica il tuo invito (PDF) →
            </a>
          )}
          {ticket.wallet_url && (
            <a href={ticket.wallet_url} target="_blank" rel="noreferrer" className="btn">
              Aggiungi al Wallet →
            </a>
          )}
        </div>
      )}
    </GuideDoc>
  )
}
