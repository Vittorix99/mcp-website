"use client"

import { useEffect, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { logout } from "@/config/firebase"
import { useUser } from "@/contexts/userContext"
import { ADMIN_NEXT_BASE, isActive, visibleItems } from "@/lib/admin-next/nav"
import "@/app/admin-next/admin-next.css"

export function AdminShell({ children }) {
  const pathname = usePathname()
  const { user } = useUser()
  const [toast, setToast] = useState("")

  // Errors raised by the data hooks arrive as an "errorToast" window event.
  useEffect(() => {
    const onError = (e) => e.detail && setToast(String(e.detail))
    window.addEventListener("errorToast", onError)
    return () => window.removeEventListener("errorToast", onError)
  }, [])
  useEffect(() => {
    if (!toast) return undefined
    const t = setTimeout(() => setToast(""), 6000)
    return () => clearTimeout(t)
  }, [toast])

  return (
    <div className="an-tokens an-frame">
      <a className="an-skip" href="#an-main">Vai al contenuto</a>

      <nav className="an-side" aria-label="Admin">
        <Link className="an-brand" href={ADMIN_NEXT_BASE}>
          <Image src="/logo_white.png" alt="MCP" width={1835} height={824} priority />
        </Link>
        <ul>
          {visibleItems("desktop").map((item) => (
            <li key={item.key}>
              <Link href={item.href} aria-current={isActive(item, pathname, "desktop") ? "page" : undefined}>
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
        <div className="an-side-foot">
          {user?.email ? <span>{user.email}</span> : null}
          <button type="button" onClick={() => logout()}>Esci</button>
        </div>
      </nav>

      <main id="an-main" className="an-main" tabIndex={-1}>
        {children}
      </main>

      <div className="an-toast" role="alert" hidden={!toast}>
        <span>{toast}</span>
        <button type="button" className="an-btn quiet" onClick={() => setToast("")}>Chiudi</button>
      </div>

      <nav className="an-tabbar" aria-label="Admin (telefono)">
        <ul>
          {visibleItems("mobile").map((item) => (
            <li key={item.key}>
              <Link href={item.href} aria-current={isActive(item, pathname, "mobile") ? "page" : undefined}>
                {item.mobileLabel || item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
