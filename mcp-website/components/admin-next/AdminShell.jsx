"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { logout } from "@/config/firebase"
import { useUser } from "@/contexts/userContext"
import { ADMIN_NEXT_BASE, isActive, visibleItems } from "@/lib/admin-next/nav"
import "@/app/admin-next/admin-next.css"

export function AdminShell({ children }) {
  const pathname = usePathname()
  const { user } = useUser()

  return (
    <div className="an-tokens an-frame">
      <a className="an-skip" href="#an-main">Vai al contenuto</a>

      <nav className="an-side" aria-label="Admin">
        <Link className="an-brand" href={ADMIN_NEXT_BASE}>MCP</Link>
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
