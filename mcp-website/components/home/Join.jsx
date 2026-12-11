"use client"

import { useState } from "react"
import Image from "next/image"
import { sendNewsLetterRequest } from "@/services/newsLetter"

const STEPS = [
  {
    n: "01",
    title: "Buy your spot",
    body: "Book your access to MCP events directly on the site. Every event has a participation fee: no external platforms, just a direct connection with the collective.",
  },
  {
    n: "02",
    title: "Get your MCP card",
    body: "Every participant has an MCP membership card. If you don't have one yet, it's included with your first purchase and arrives by email as an Apple Wallet or Google Wallet pass.",
  },
  {
    n: "03",
    title: "The event is loaded onto your card",
    body: "After confirmation, the event is linked directly to your card. One card for every MCP event: no printouts, no separate tickets.",
  },
  {
    n: "04",
    title: "Get the location",
    body: "We never publish the exact address publicly. After your purchase, you'll receive precise directions to reach the venue.",
  },
]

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
      <label
        htmlFor="join-email"
        style={{
          fontSize: "11px",
          fontWeight: 700,
          letterSpacing: "0.2em",
          textTransform: "uppercase",
          color: "var(--ink)",
        }}
      >
        Email
      </label>
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        <input
          id="join-email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@email.com"
          disabled={status === "pending"}
          style={{
            flex: 1,
            minWidth: "200px",
            padding: "12px 14px",
            background: "var(--paper)",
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
      <p aria-live="polite" style={{ margin: 0, color: "var(--ink)", opacity: 0.8 }}>{feedback}</p>
    </form>
  )
}

export function Join() {
  return (
    <section
      data-focus-bg="orange"
      style={{
        padding: "clamp(64px, 10vw, 120px) var(--pad)",
        background: "var(--orange)",
        color: "var(--ink)",
      }}
    >
      <div style={{ maxWidth: "960px", margin: "0 auto" }}>
        <h2
          className="h-d"
          style={{
            margin: "0 0 clamp(40px, 6vw, 72px)",
            fontSize: "clamp(32px, 4.5vw, 60px)",
            textTransform: "uppercase",
            color: "var(--ink)",
          }}
        >
          Taking part<br />in an MCP event
        </h2>

        <div style={{ display: "flex", flexDirection: "column", gap: "clamp(28px, 4vw, 44px)" }}>
          {STEPS.map((s) => (
            <div key={s.n} style={{ display: "flex", gap: "clamp(16px, 3vw, 32px)" }}>
              <p
                style={{
                  margin: 0,
                  paddingTop: "5px",
                  fontSize: "11px",
                  fontWeight: 700,
                  letterSpacing: "0.1em",
                  color: "var(--ink)",
                  opacity: 0.6,
                }}
              >
                {s.n}
              </p>
              <div>
                <h3
                  className="h-d"
                  style={{
                    margin: "0 0 12px",
                    fontSize: "20px",
                    textTransform: "uppercase",
                    color: "var(--ink)",
                  }}
                >
                  {s.title}
                </h3>
                <p style={{ margin: 0, color: "var(--ink)", opacity: 0.75, lineHeight: 1.7 }}>
                  {s.body}
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Wallet-card showcase */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: "clamp(24px, 4vw, 48px)",
            alignItems: "center",
            marginTop: "clamp(48px, 7vw, 80px)",
          }}
        >
          <div style={{ position: "relative", maxWidth: "300px", margin: "0 auto" }}>
            <Image
              src="/tessera-mockup.png"
              alt="MCP membership card"
              width={300}
              height={190}
              style={{ width: "100%", display: "block", borderRadius: "16px" }}
            />
          </div>

          <div>
            <p
              style={{
                margin: "0 0 14px",
                fontSize: "11px",
                fontWeight: 700,
                letterSpacing: "0.3em",
                textTransform: "uppercase",
                color: "var(--ink)",
                opacity: 0.6,
              }}
            >
              Your MCP card
            </p>
            <h3
              className="h-d"
              style={{
                margin: "0 0 16px",
                fontSize: "22px",
                textTransform: "uppercase",
                color: "var(--ink)",
              }}
            >
              One card.<br />Every event.
            </h3>
            <p style={{ margin: "0 0 24px", color: "var(--ink)", opacity: 0.75, lineHeight: 1.7 }}>
              Your membership card arrives as an Apple Wallet or Google Wallet pass. Every event you attend gets loaded directly onto the card: no separate tickets.
            </p>
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
              <Image
                src="/apple_wallet.png"
                alt="Apple Wallet"
                width={142}
                height={44}
                style={{ height: "40px", width: "auto", display: "block" }}
              />
              <Image
                src="/google_wallet.png"
                alt="Google Wallet"
                width={142}
                height={44}
                style={{ height: "40px", width: "auto", display: "block" }}
              />
            </div>
          </div>
        </div>

        {/* Newsletter signup */}
        <div style={{ marginTop: "clamp(48px, 7vw, 80px)" }}>
          <NewsletterForm />
        </div>
      </div>
    </section>
  )
}
