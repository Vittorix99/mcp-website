"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useUser } from "@/contexts/userContext"
import { logout } from "@/config/firebase"
import { routes } from "@/config/routes"
import LoginModal from "@/components/auth/LoginModal"

const NAV_LINKS = [
  { label: "Events", href: routes.events.allevents },
  { label: "Radio", href: routes.radio },
  { label: "Photos", href: routes.events.foto.gallery },
  { label: "About", href: routes.about },
  { label: "Contact", href: routes.contact },
]

/**
 * Fixed header (nav, account links, Tickets button), the full-screen menu and
 * the staff login modal. Shared by HomeHeader and SiteHeader; `mark` is the
 * logo element each of them supplies.
 */
export function HeaderBar({ headerRef, mark }) {
  const { user, isAdmin } = useUser()
  const pathname = usePathname()
  const current = (href) =>
    pathname && (pathname === href || pathname.startsWith(`${href}/`)) ? "page" : undefined
  const [loginOpen, setLoginOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => {
    document.body.style.overflow = menuOpen ? "hidden" : ""
    if (!menuOpen) return undefined
    const onKey = (event) => {
      if (event.key === "Escape") setMenuOpen(false)
    }
    window.addEventListener("keydown", onKey)
    return () => {
      document.body.style.overflow = ""
      window.removeEventListener("keydown", onKey)
    }
  }, [menuOpen])

  const handleLogout = useCallback(async () => {
    try {
      await logout()
    } catch {
      // Nothing actionable from the header if this fails.
    }
    setMenuOpen(false)
  }, [])

  const accountLink = user
    ? isAdmin
      ? { label: "Admin", href: routes.admin.dashboard }
      : { label: "Area soci", href: routes.dashboard }
    : { label: "Area soci", href: routes.login }

  const closeMenu = () => setMenuOpen(false)

  return (
    <>
      <header ref={headerRef} className="home-header" data-ws9-reset>
        <nav className="left" aria-label="Primary">
          <button
            type="button"
            className="burger link"
            aria-expanded={menuOpen}
            aria-controls="home-menu"
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? "Close" : "Menu"}
          </button>
          {NAV_LINKS.map((l) => (
            <Link key={l.href} href={l.href} aria-current={current(l.href)}>
              {l.label}
            </Link>
          ))}
        </nav>
        <nav className="right" aria-label="Account">
          <Link href={accountLink.href} className="hide-sm">
            {accountLink.label}
          </Link>
          {!user && (
            <button type="button" className="link hide-sm" onClick={() => setLoginOpen(true)}>
              Staff
            </button>
          )}
          <Link href={routes.events.allevents} className="btn fill">
            Tickets
          </Link>
        </nav>
      </header>

      {mark}

      {menuOpen && (
        <div id="home-menu" className="menu" role="dialog" aria-modal="true" aria-label="Menu" data-ws9-reset>
          {NAV_LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="d big" aria-current={current(l.href)} onClick={closeMenu}>
              {l.label}
            </Link>
          ))}
          <div className="row">
            <Link href={routes.events.allevents} className="btn fill" onClick={closeMenu}>
              Tickets
            </Link>
            <Link href={accountLink.href} onClick={closeMenu}>
              {accountLink.label}
            </Link>
            {user ? (
              <button type="button" className="link" onClick={handleLogout}>
                Logout
              </button>
            ) : (
              <button
                type="button"
                className="link"
                onClick={() => {
                  closeMenu()
                  setLoginOpen(true)
                }}
              >
                Staff
              </button>
            )}
          </div>
        </div>
      )}

      <LoginModal open={loginOpen} onOpenChange={setLoginOpen} hideTrigger />
    </>
  )
}
