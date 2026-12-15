"use client"

import { useState } from "react"
import { sendNewsLetterRequest } from "@/services/newsLetter"

export function NewsletterForm({ id = "join-email" }) {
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
      <label className="ulabel" htmlFor={id}>
        Email
      </label>
      <form className="uform" onSubmit={handleSubmit}>
        <input
          id={id}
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
