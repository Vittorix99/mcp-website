"use client"

import { useState } from "react"
import Link from "next/link"
import { routes } from "@/config/routes"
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
    <>
      <label className="ulabel" htmlFor="join-email">
        Email
      </label>
      <form className="uform" onSubmit={handleSubmit}>
        <input
          id="join-email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="your@email.com"
          disabled={status === "pending"}
        />
        <button type="submit" disabled={status === "pending"}>
          {status === "pending" ? "Sending…" : "Sign up →"}
        </button>
      </form>
      <p className="feedback" aria-live="polite">
        {feedback}
      </p>
    </>
  )
}

export function Join() {
  return (
    <section className="join c-orange grain" id="join">
      <div className="top">
        <div>
          <h2 className="d">Join the community</h2>
        </div>
        <div>
          <img
            className="card-pass"
            src="/tessera-mockup.png"
            alt="MCP membership card in a phone wallet"
            width={670}
            height={932}
            loading="lazy"
          />
          <p className="copy">
            Membership comes with your first ticket: one card in your phone wallet, every event loaded on it, no
            separate tickets.
          </p>
          <div className="wallets">
            <img src="/apple_wallet.png" alt="Apple Wallet" />
            <img src="/google_wallet.png" alt="Google Wallet" />
          </div>
          <Link href={routes.events.allevents} className="btn fill">
            Get your first ticket →
          </Link>
        </div>
      </div>
      <ol className="steps" aria-label="How it works">
        {STEPS.map((step) => (
          <li key={step.n}>
            <span className="n">{step.n}</span>
            <h3 className="d">{step.title}</h3>
            <p>{step.body}</p>
          </li>
        ))}
      </ol>
      <div className="news">
        <div>
          <h3 className="d">Newsletter</h3>
          <p>Event dates and new radio episodes by email. Updates only: signing up doesn&apos;t make you a member.</p>
        </div>
        <div>
          <NewsletterForm />
        </div>
      </div>
    </section>
  )
}
