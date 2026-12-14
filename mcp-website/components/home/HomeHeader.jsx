"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useUser } from "@/contexts/userContext"
import { logout } from "@/config/firebase"
import { routes } from "@/config/routes"
import LoginModal from "@/components/auth/LoginModal"
import { usePauseMotion } from "@/hooks/usePauseMotion"
import { HomeMark } from "./HomeMark"

const NAV_LINKS = [
  { label: "Events", href: routes.events.allevents },
  { label: "Radio", href: routes.radio },
  { label: "Photos", href: routes.events.foto.gallery },
  { label: "About", href: routes.about },
  { label: "Contact", href: routes.contact },
]

// Logo geometry from the mockup: giant on the first screen, 96px in the
// header once the visitor has scrolled 75% of a viewport.
const LOGO_ASPECT = 2.227
const SMALL_WIDTH = 96
const LOGO_GAP = 16
const PROBE_Y = 40

function sectionsOf(root) {
  if (!root) return []
  const main = root.querySelector("main")
  return main ? Array.from(main.children) : []
}

/**
 * Fixed home header plus the single logo mark. One rAF-throttled scroll
 * handler moves the mark; an IntersectionObserver on a 1px line under the
 * header tells which section is beneath, and that section's colours (read
 * once per element and cached) drive the header and mark colours.
 */
export function HomeHeader({ variant = "mix" }) {
  const { user, isAdmin } = useUser()
  const { paused } = usePauseMotion()
  const [loginOpen, setLoginOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)

  const headerRef = useRef(null)
  const markRef = useRef(null)
  const videoRef = useRef(null)
  const progressRef = useRef(0)
  const currentRef = useRef(null)
  const colorCacheRef = useRef(new Map())

  const applyColors = useCallback(() => {
    const header = headerRef.current
    const mark = markRef.current
    const current = currentRef.current
    if (!header || !mark || !current) return
    const solid = progressRef.current >= 1
    header.style.setProperty("--header-fg", current.fg)
    header.style.setProperty("--header-bg", solid ? current.bg : "transparent")
    header.classList.toggle("on-orange", current.orange)
    header.dataset.focusBg = current.orange ? "orange" : ""
    mark.style.setProperty("--header-fg", current.fg)
  }, [])

  // Scroll: logo size/position and the Doel video fade.
  useEffect(() => {
    let ticking = false
    // Pin the mark now that JS is running (see .mark in home-tokens.css).
    markRef.current?.setAttribute("data-js", "")
    const update = () => {
      ticking = false
      const mark = markRef.current
      if (!mark) return
      const W = window.innerWidth
      const H = window.innerHeight
      // Free band on the first screen: below the header, above the opening's
      // tagline/button. Read before any style write so layout stays clean.
      const headerH = headerRef.current?.offsetHeight ?? 0
      const foot = mark.closest("[data-home-root]")?.querySelector(".hero .foot")
      const footTop = foot ? foot.getBoundingClientRect().top + window.scrollY : H
      const band = Math.max(footTop - headerH - 2 * LOGO_GAP, 0)
      const big = Math.max(SMALL_WIDTH, Math.min(W * 0.9, H * 0.62 * LOGO_ASPECT, band * LOGO_ASPECT))
      const bigH = big / LOGO_ASPECT
      const rawP = Math.min(1, window.scrollY / (H * 0.75))
      // Reduced motion / Pause motion: no interpolation, jump between the
      // big (p < 1) and small (p = 1) states.
      // Motion off: no interpolation, and the giant logo must not sit fixed
      // over the content while scrolling, so it goes small on the first scroll.
      const p = paused ? (window.scrollY > 8 ? 1 : 0) : rawP
      const e = 1 - Math.pow(1 - p, 3)
      // Mockup centring, pushed up just enough to clear the tagline and kept under the header.
      const startTop = Math.max(headerH + LOGO_GAP, Math.min((H - bigH) / 2 - 10, footTop - LOGO_GAP - bigH))
      mark.style.width = `${big + (SMALL_WIDTH - big) * e}px`
      mark.style.top = `${startTop + (12 - startTop) * e}px`
      const video = videoRef.current
      if (video) {
        const opacity = Math.max(0, 0.88 - p * 1.4)
        video.style.opacity = String(opacity)
        if (opacity === 0) video.pause()
        else if (video.paused && document.visibilityState === "visible") video.play().catch(() => {})
      }
      const wasSolid = progressRef.current >= 1
      progressRef.current = p
      if (wasSolid !== p >= 1) applyColors()
    }
    const onScroll = () => {
      if (ticking) return
      ticking = true
      window.requestAnimationFrame(update)
    }
    update()
    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("resize", onScroll)
    // The opening (and its tagline) is lazy-loaded and fonts swap in late:
    // re-fit the logo whenever the page's layout size changes.
    const resizeObserver = typeof ResizeObserver !== "undefined" ? new ResizeObserver(onScroll) : null
    resizeObserver?.observe(document.body)
    return () => {
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("resize", onScroll)
      resizeObserver?.disconnect()
    }
  }, [applyColors, paused])

  // Section under the header.
  useEffect(() => {
    const root = headerRef.current?.closest("[data-home-root]")
    const sections = sectionsOf(root)
    if (!sections.length || typeof IntersectionObserver === "undefined") return

    const classify = (el) => {
      const cache = colorCacheRef.current
      if (!cache.has(el)) {
        const cs = window.getComputedStyle(el)
        cache.set(el, { fg: cs.color, bg: cs.backgroundColor, orange: el.classList.contains("c-orange") })
      }
      return cache.get(el)
    }

    let observer = null
    const observe = () => {
      if (observer) observer.disconnect()
      const bottom = Math.max(window.innerHeight - PROBE_Y - 1, 0)
      observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return
            currentRef.current = classify(entry.target)
            applyColors()
          })
        },
        { rootMargin: `-${PROBE_Y}px 0px -${bottom}px 0px`, threshold: 0 }
      )
      sections.forEach((el) => observer.observe(el))
    }

    currentRef.current = classify(sections[0])
    applyColors()
    observe()
    window.addEventListener("resize", observe)
    return () => {
      window.removeEventListener("resize", observe)
      if (observer) observer.disconnect()
    }
  }, [applyColors])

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
      <header ref={headerRef} className="home-header">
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
            <Link key={l.href} href={l.href}>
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

      <HomeMark ref={markRef} variant={variant} paused={paused} videoRef={videoRef} />

      {menuOpen && (
        <div id="home-menu" className="menu" role="dialog" aria-modal="true" aria-label="Menu">
          {NAV_LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="d big" onClick={closeMenu}>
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
