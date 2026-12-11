"use client"

import { useState } from "react"
import { sendContactRequest } from "@/services/contactService"

const labelStyle = {
  display: "block",
  margin: "0 0 8px",
  fontSize: "11px",
  fontWeight: 700,
  letterSpacing: "0.2em",
  textTransform: "uppercase",
  color: "var(--paper)",
  opacity: 0.8,
}

const inputStyle = {
  width: "100%",
  padding: "13px 14px",
  background: "var(--paper)",
  border: "1px solid var(--paper)",
  borderRadius: "2px",
  color: "var(--ink)",
  fontFamily: "inherit",
  fontSize: "15px",
  boxSizing: "border-box",
  outline: "none",
}

export function Contact() {
  const [form, setForm] = useState({ name: "", email: "", message: "" })
  const [sent, setSent] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError(null)
    try {
      const result = await sendContactRequest(form)
      if (!result?.success) throw new Error(result?.message || "Failed to send message.")
      setSent(true)
      setForm({ name: "", email: "", message: "" })
    } catch (err) {
      setError(err.message || "Failed to send message. Please try again.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <section
      style={{
        padding: "clamp(64px, 10vw, 120px) var(--pad)",
        background: "var(--ink)",
        color: "var(--paper)",
      }}
    >
      <div style={{ maxWidth: "640px", margin: "0 auto" }}>
        <h2
          className="h-d"
          style={{
            margin: "0 0 clamp(32px, 5vw, 56px)",
            fontSize: "clamp(32px, 4.5vw, 60px)",
            textTransform: "uppercase",
            color: "var(--paper)",
          }}
        >
          Get in touch
        </h2>

        <div aria-live="polite">
          {sent ? (
            <div
              style={{
                padding: "40px 32px",
                border: "1px solid var(--paper)",
                borderRadius: "2px",
              }}
            >
              <p
                className="h-d"
                style={{
                  margin: "0 0 10px",
                  fontSize: "clamp(22px, 3vw, 32px)",
                  textTransform: "uppercase",
                  color: "var(--paper)",
                }}
              >
                Message sent.
              </p>
              <p style={{ margin: 0, color: "var(--paper)", opacity: 0.75, lineHeight: 1.6 }}>
                We&apos;ll get back to you soon.
              </p>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              style={{ display: "flex", flexDirection: "column", gap: "20px" }}
            >
              <div>
                <label htmlFor="contact-name" style={labelStyle}>
                  Name
                </label>
                <input
                  id="contact-name"
                  name="name"
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                  style={inputStyle}
                />
              </div>

              <div>
                <label htmlFor="contact-email" style={labelStyle}>
                  Email
                </label>
                <input
                  id="contact-email"
                  name="email"
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
                  style={inputStyle}
                />
              </div>

              <div>
                <label htmlFor="contact-message" style={labelStyle}>
                  Message
                </label>
                <textarea
                  id="contact-message"
                  name="message"
                  required
                  rows={5}
                  value={form.message}
                  onChange={(e) => setForm((prev) => ({ ...prev, message: e.target.value }))}
                  style={{ ...inputStyle, lineHeight: 1.6, resize: "vertical" }}
                />
              </div>

              {error && (
                <p style={{ margin: 0, color: "#ff6b57", fontWeight: 700 }}>{error}</p>
              )}

              <button
                type="submit"
                disabled={loading}
                style={{
                  padding: "15px 0",
                  background: "var(--paper)",
                  color: "var(--ink)",
                  border: "none",
                  fontWeight: 700,
                  letterSpacing: "0.1em",
                  textTransform: "uppercase",
                  cursor: loading ? "default" : "pointer",
                  opacity: loading ? 0.6 : 1,
                }}
              >
                {loading ? "Sending..." : "Send Message →"}
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  )
}
