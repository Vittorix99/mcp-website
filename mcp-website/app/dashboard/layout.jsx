"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { signOut } from "firebase/auth"
import { auth } from "@/config/firebase"
import { useUser } from "@/contexts/userContext"
import { clearMemberSession, persistMemberSession } from "@/lib/member-session"
import Link from "next/link"
import "./dashboard.css"

export default function DashboardLayout({ children }) {
  const { user, loading } = useUser()
  const router = useRouter()

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login?redirect=/dashboard")
    } else if (!loading && user) {
      persistMemberSession(auth.currentUser).catch((err) => {
        console.error("persistMemberSession error:", err)
      })
    }
  }, [user, loading, router])

  async function handleLogout() {
    try {
      await signOut(auth)
      await clearMemberSession()
      router.replace("/login")
    } catch (err) {
      console.error("logout error:", err)
    }
  }

  if (loading) {
    return (
      <div data-ws9-reset className="dash-shell">
        <section className="c-ink mb-state">
          <div className="mb-spin" role="status" aria-label="Caricamento…" />
        </section>
      </div>
    )
  }

  if (!user) return null

  return (
    <div data-ws9-reset className="dash-shell">
      <section className="c-paper mb-head">
        <p className="mb-crumb">
          <Link href="/">MCP</Link>
          <span aria-hidden="true"> / </span>
          <span>Area soci</span>
        </p>
        <button type="button" onClick={handleLogout} className="btn">
          Esci
        </button>
      </section>
      {children}
    </div>
  )
}
