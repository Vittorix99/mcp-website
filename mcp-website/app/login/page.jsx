"use client"

import { useState, useEffect } from "react"
import { sendSignInLinkToEmail, onAuthStateChanged } from "firebase/auth"
import { auth } from "@/config/firebase"
import {
  getCurrentMemberRedirect,
  persistMemberSession,
  persistVerifiedMemberSession,
  redirectNeedsServerSession,
  replaceWithMemberRedirect,
} from "@/lib/member-session"
import "./auth.css"

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

const MCP_SIGNIN_EMAIL_KEY = "mcp_signin_email"

export default function LoginPage() {
  const [email, setEmail] = useState("")
  const [sent, setSent] = useState(false)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) return
      try {
        const redirect = getCurrentMemberRedirect()
        if (redirectNeedsServerSession(redirect)) {
          await persistVerifiedMemberSession(user)
        } else {
          persistMemberSession(user).catch((err) => {
            console.warn("persistMemberSession optional error:", err)
          })
        }
        replaceWithMemberRedirect(redirect)
      } catch (err) {
        console.error("persistMemberSession error:", err)
        setError("Accesso completato, ma non riesco a salvare la sessione. Controlla che i cookie siano abilitati e riprova.")
      }
    })
    return () => unsubscribe()
  }, [])

  async function handleSubmit(e) {
    e.preventDefault()
    setError("")
    const trimmed = email.trim().toLowerCase()
    if (!isValidEmail(trimmed)) {
      setError("Inserisci un indirizzo email valido.")
      return
    }
    setLoading(true)
    try {
      const redirect = getCurrentMemberRedirect()
      const verifyUrl = new URL("/login/verify", window.location.origin)
      verifyUrl.searchParams.set("redirect", redirect)
      const actionCodeSettings = {
        url: verifyUrl.toString(),
        handleCodeInApp: true,
      }
      await sendSignInLinkToEmail(auth, trimmed, actionCodeSettings)
      localStorage.setItem(MCP_SIGNIN_EMAIL_KEY, trimmed)
      setSent(true)
    } catch (err) {
      console.error("sendSignInLinkToEmail error:", err)
      setError("Si è verificato un errore. Controlla l'email e riprova.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div data-ws9-reset className="au-page">
      <section className="c-ink au-band">
        <div className="au-grid">
          {/* Left: editorial type block */}
          <div className="au-side">
            <p className="d au-big">
              <span>AREA</span>
              <span className="au-accent">SOCI</span>
            </p>
            <p className="tag au-tag">Portale riservato ai soci MCP</p>
          </div>

          {/* Right: form */}
          <div className="au-panel c-paper contact" aria-live="polite">
            {sent ? (
              <div>
                <h1 className="d">
                  Controlla<br />la tua inbox
                </h1>
                <p className="au-intro">
                  Ti abbiamo inviato un link di accesso.<br />
                  Controlla anche la cartella spam.
                </p>
                <button type="button" onClick={() => setSent(false)} className="au-link">
                  Usa un'altra email
                </button>
              </div>
            ) : (
              <div>
                <h1 className="d">Accedi</h1>
                <p className="au-intro">
                  Inserisci la tua email. Ricevi un link magico — nessuna password.
                </p>

                <form onSubmit={handleSubmit} noValidate>
                  <div className="field">
                    <label htmlFor="login-email">Email</label>
                    <input
                      id="login-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="la-tua@email.it"
                      required
                      autoFocus
                      aria-invalid={error ? "true" : undefined}
                      aria-describedby={error ? "login-error" : undefined}
                    />
                  </div>
                  {error && <p className="error" id="login-error">{error}</p>}
                  <button type="submit" disabled={loading} className="btn fill">
                    {loading ? "Invio in corso…" : "Invia link di accesso →"}
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
        <p className="au-copy">© MCP {new Date().getFullYear()}</p>
      </section>
    </div>
  )
}
