"use client"

import { useState } from "react"
import { sendContactRequest } from "@/services/contactService"
import { socialLinks } from "@/config/legal-info"

const CONTACT_DETAILS = [
  { label: "Email", val: "info@musicconnectingpeople.it", href: "mailto:info@musicconnectingpeople.it" },
  { label: "Instagram", val: "@musicconnectingpeople_", href: socialLinks.instagram },
  { label: "Location", val: "Palermo, Sicily" },
]

export function ContactUs() {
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
    <div data-ws9-reset className="ct-page">
      <section className="contact c-ink" id="contact-section">
        <div className="grid">
          <div>
            <p className="ct-label">Get in Touch</p>
            <h1 className="d">Join the community</h1>
            <p className="ct-intro">
              Want to collaborate, play at an MCP event, or just say hello? Drop us a message — we read everything.
            </p>
          </div>
          <div aria-live="polite">
            {sent ? (
              <p className="d ct-sent">
                Message sent. We&apos;ll get back to you soon.
              </p>
            ) : (
              <form onSubmit={handleSubmit}>
                <div className="fields">
                  <div className="field">
                    <label htmlFor="contact-name">Name</label>
                    <input
                      id="contact-name"
                      name="name"
                      type="text"
                      autoComplete="name"
                      required
                      value={form.name}
                      onChange={e => setForm(prev => ({ ...prev, name: e.target.value }))}
                      placeholder="Your name"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="contact-email">Email</label>
                    <input
                      id="contact-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      value={form.email}
                      onChange={e => setForm(prev => ({ ...prev, email: e.target.value }))}
                      placeholder="your@email.com"
                    />
                  </div>
                  <div className="field full">
                    <label htmlFor="contact-message">Message</label>
                    <textarea
                      id="contact-message"
                      name="message"
                      required
                      rows={5}
                      value={form.message}
                      onChange={e => setForm(prev => ({ ...prev, message: e.target.value }))}
                      placeholder="Tell us what's on your mind..."
                    />
                  </div>
                </div>
                {error && <p className="error">{error}</p>}
                <button type="submit" className="btn fill" disabled={loading}>
                  {loading ? "Sending..." : "Send Message →"}
                </button>
              </form>
            )}
          </div>
        </div>
      </section>

      <section className="c-paper ct-details">
        <h2 className="sr-only">Contact details</h2>
        <div className="facts">
          {CONTACT_DETAILS.map(({ label, val, href }) => (
            <div key={label}>
              <span>{label}</span>
              {href ? (
                <b>
                  <a href={href} {...(href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}>
                    {val}
                  </a>
                </b>
              ) : (
                <b>{val}</b>
              )}
            </div>
          ))}
        </div>
        <span className="ct-pattern" aria-hidden="true" />
      </section>
    </div>
  )
}
