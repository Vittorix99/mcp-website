"use client"

import { useState } from "react"
import { sendContactRequest } from "@/services/contactService"

export function Contact() {
  const [form, setForm] = useState({ name: "", email: "", message: "" })
  const [sent, setSent] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const update = (field) => (e) => setForm((prev) => ({ ...prev, [field]: e.target.value }))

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
    <section className="contact c-ink" id="contact">
      <div className="grid">
        <h2 className="d">Get in touch</h2>
        <div aria-live="polite">
          {sent ? (
            <p className="d" style={{ fontSize: "clamp(32px, 4vw, 56px)" }}>
              Message sent. We&apos;ll get back to you soon.
            </p>
          ) : (
            <form onSubmit={handleSubmit}>
              <div className="fields">
                <div className="field">
                  <label htmlFor="contact-name">Name</label>
                  <input id="contact-name" name="name" type="text" required value={form.name} onChange={update("name")} />
                </div>
                <div className="field">
                  <label htmlFor="contact-email">Email</label>
                  <input
                    id="contact-email"
                    name="email"
                    type="email"
                    required
                    value={form.email}
                    onChange={update("email")}
                  />
                </div>
                <div className="field full">
                  <label htmlFor="contact-message">Message</label>
                  <textarea
                    id="contact-message"
                    name="message"
                    required
                    rows={4}
                    value={form.message}
                    onChange={update("message")}
                  />
                </div>
              </div>
              {error && <p className="error">{error}</p>}
              <button type="submit" className="btn fill" disabled={loading}>
                {loading ? "Sending…" : "Send message →"}
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  )
}
