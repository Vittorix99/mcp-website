"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { isSignInWithEmailLink, signInWithEmailLink } from "firebase/auth"
import { auth } from "@/config/firebase"
import {
  getCurrentMemberRedirect,
  persistMemberSession,
  persistVerifiedMemberSession,
  redirectNeedsServerSession,
  replaceWithMemberRedirect,
} from "@/lib/member-session"
import Link from "next/link"
import "../auth.css"

const MCP_SIGNIN_EMAIL_KEY = "mcp_signin_email"
const MCP_SIGNIN_OOB_PROCESSING_KEY = "mcp_signin_oob_processing"
const OOB_PROCESSING_WINDOW_MS = 15000

function getOobCode(href) {
  try {
    return new URL(href).searchParams.get("oobCode") || ""
  } catch {
    return ""
  }
}

function claimOobCode(href) {
  if (typeof window === "undefined") return true

  const code = getOobCode(href)
  if (!code) return true

  const now = Date.now()
  let current = null
  try {
    current = JSON.parse(sessionStorage.getItem(MCP_SIGNIN_OOB_PROCESSING_KEY) || "null")
  } catch {
    current = null
  }

  if (
    current?.code === code &&
    now - Number(current?.timestamp || 0) < OOB_PROCESSING_WINDOW_MS
  ) {
    return false
  }

  sessionStorage.setItem(
    MCP_SIGNIN_OOB_PROCESSING_KEY,
    JSON.stringify({ code, timestamp: now })
  )
  return true
}

function releaseOobCode(href) {
  if (typeof window === "undefined") return

  const code = getOobCode(href)
  if (!code) return

  try {
    const current = JSON.parse(sessionStorage.getItem(MCP_SIGNIN_OOB_PROCESSING_KEY) || "null")
    if (current?.code === code) {
      sessionStorage.removeItem(MCP_SIGNIN_OOB_PROCESSING_KEY)
    }
  } catch {
    sessionStorage.removeItem(MCP_SIGNIN_OOB_PROCESSING_KEY)
  }
}

export default function LoginVerifyPage() {
  const completingRef = useRef(false)
  const [redirect, setRedirect] = useState("/dashboard")
  const [status, setStatus] = useState("loading")
  const [emailInput, setEmailInput] = useState("")
  const [error, setError] = useState("")

  const completeSignIn = useCallback(async (email, href, targetRedirect = "/dashboard") => {
    if (completingRef.current || !claimOobCode(href)) return
    completingRef.current = true

    try {
      const result = await signInWithEmailLink(auth, email, href)
      if (redirectNeedsServerSession(targetRedirect)) {
        await persistVerifiedMemberSession(result.user)
      } else {
        persistMemberSession(result.user).catch((err) => {
          console.warn("persistMemberSession optional error:", err)
        })
      }
      localStorage.removeItem(MCP_SIGNIN_EMAIL_KEY)
      replaceWithMemberRedirect(targetRedirect)
    } catch (err) {
      console.error("signInWithEmailLink error:", err)
      if (err?.code === "auth/invalid-action-code" && auth.currentUser) {
        if (redirectNeedsServerSession(targetRedirect)) {
          try {
            await persistVerifiedMemberSession(auth.currentUser)
          } catch (sessionErr) {
            console.error("persistMemberSession after consumed link error:", sessionErr)
            setStatus("error")
            setError("Accesso completato, ma non riesco a salvare la sessione. Controlla che i cookie siano abilitati e riprova.")
            completingRef.current = false
            releaseOobCode(href)
            return
          }
        } else {
          persistMemberSession(auth.currentUser).catch((sessionErr) => {
            console.warn("persistMemberSession optional error:", sessionErr)
          })
        }
        localStorage.removeItem(MCP_SIGNIN_EMAIL_KEY)
        replaceWithMemberRedirect(targetRedirect)
        return
      }

      setStatus("error")
      if (err?.message === "Member session cookie was not stored") {
        setError("Accesso completato, ma non riesco a salvare la sessione. Controlla che i cookie siano abilitati e riprova.")
      } else {
        setError("Link non valido o scaduto. Richiedi un nuovo link.")
      }
      completingRef.current = false
      releaseOobCode(href)
    }
  }, [])

  useEffect(() => {
    if (typeof window === "undefined") return
    const targetRedirect = getCurrentMemberRedirect()
    setRedirect(targetRedirect)

    const href = window.location.href
    if (!isSignInWithEmailLink(auth, href)) {
      setStatus("error")
      setError("Questo link non è valido.")
      return
    }
    const storedEmail = localStorage.getItem(MCP_SIGNIN_EMAIL_KEY)
    if (!storedEmail) {
      setStatus("email_needed")
      return
    }
    completeSignIn(storedEmail, href, targetRedirect)
  }, [completeSignIn])

  function handleEmailSubmit(e) {
    e.preventDefault()
    const trimmed = emailInput.trim().toLowerCase()
    if (!trimmed) return
    setStatus("loading")
    completeSignIn(trimmed, window.location.href, redirect)
  }

  if (status === "loading") {
    return (
      <div data-ws9-reset className="au-page">
        <section className="c-ink au-band">
          <div className="au-grid is-single">
            <div className="au-panel c-paper au-wait" role="status" aria-live="polite">
              <p className="au-kicker">MCP</p>
              <div className="au-spin" aria-hidden="true" />
              <h1 className="d">Accesso in corso…</h1>
            </div>
          </div>
        </section>
      </div>
    )
  }

  if (status === "email_needed") {
    return (
      <div data-ws9-reset className="au-page">
        <section className="c-ink au-band">
          <div className="au-grid">
            <div className="au-side">
              <p className="d au-big">
                <span>AREA</span>
                <span className="au-accent">SOCI</span>
              </p>
            </div>

            <div className="au-panel c-paper contact">
              <h1 className="d">Conferma email</h1>
              <p className="au-intro">
                Stai aprendo il link su un dispositivo diverso. Inserisci la tua email per completare l&apos;accesso.
              </p>
              <form onSubmit={handleEmailSubmit} noValidate>
                <div className="field">
                  <label htmlFor="verify-email">Email</label>
                  <input
                    id="verify-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="la-tua@email.it"
                    required
                    autoFocus
                  />
                </div>
                <button type="submit" className="btn fill">Conferma →</button>
              </form>
            </div>
          </div>
          <p className="au-copy">© MCP {new Date().getFullYear()}</p>
        </section>
      </div>
    )
  }

  return (
    <div data-ws9-reset className="au-page">
      <section className="c-ink au-band">
        <div className="au-grid is-single">
          <div className="au-panel c-paper au-wait">
            <p className="au-kicker">MCP</p>
            <h1 className="d">Link non valido</h1>
            <div role="alert">
              <p className="au-intro">{error}</p>
            </div>
            <div className="au-actions">
              <Link href={`/login?redirect=${encodeURIComponent(redirect)}`} className="btn fill">
                Richiedi un nuovo link →
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
