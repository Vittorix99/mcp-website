"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useUser } from "@/contexts/userContext"
import { logout } from "@/config/firebase"
import { routes } from "@/config/routes"
import LoginModal from "@/components/auth/LoginModal"
import { HomeMark } from "./HomeMark"

const HEADER_HEIGHT = 68
const SHRUNK_RATIO = 0.75

const NAV_LINKS = [
  { label: "Events", href: routes.events.allevents },
  { label: "Radio", href: routes.radio },
  { label: "Photos", href: routes.events.foto.gallery },
  { label: "About", href: routes.about },
  { label: "Contact", href: routes.contact },
]

// Finds the home content's section-level elements at runtime, without
// assuming any shared tag name (the already-built sections mix <section>,
// <div> and <footer>). Walks up from the header's own mount point to the
// nearest [data-home-root] ancestor, then reads that root's <main>'s direct
// children. Returns [] (never throws) when rendered outside that structure,
// e.g. in isolation before HomeVariant exists.
function findCandidateSections(headerEl) {
  if (typeof document === "undefined") return []
  const root =
    (headerEl && headerEl.closest("[data-home-root]")) ||
    document.querySelector("[data-home-root]")
  if (!root) return []
  const main = root.querySelector("main") || root
  return Array.from(main.children).filter((el) => el !== headerEl)
}

// Resolves the real, computed value of the --orange token by letting the
// browser compute it on a throwaway element inside the home root (so it is
// comparable against a section's own computed backgroundColor, which is
// also browser-normalized, e.g. "rgb(255, 90, 20)"). Called at most once.
function resolveOrangeRgb(root) {
  if (typeof document === "undefined" || !root) return null
  const probe = document.createElement("div")
  probe.style.position = "absolute"
  probe.style.width = "0"
  probe.style.height = "0"
  probe.style.visibility = "hidden"
  probe.style.pointerEvents = "none"
  probe.style.backgroundColor = "var(--orange)"
  root.appendChild(probe)
  const rgb = window.getComputedStyle(probe).backgroundColor
  root.removeChild(probe)
  return rgb
}

/**
 * Fixed public-home header. Owns the single scroll-coupled listener for the
 * whole home page (spec 13.2): a plain scrollY threshold drives `shrunk`
 * (passed to HomeMark) and the header's eventual solid background, while an
 * IntersectionObserver drives which section is "under" the header for the
 * header's own text colour-follow (nav links, account entry and the Tickets
 * button all share the same `sectionIsOrange` signal and invert to ink
 * together — never a getComputedStyle sweep over every section on every
 * scroll event). Each section's background is classified via
 * getComputedStyle at most once per element (cached in a Map), the first time
 * the observer reports it; the observer crossings themselves are what react
 * to scroll afterwards.
 *
 * This header renders its own small `HomeMark` with `asHeading={false}`
 * (a non-heading wrapper around the same visual mark/link) so it never
 * introduces a second `<h1>` alongside whichever Opening section's own
 * `HomeMark` (the page's single real `<h1>`, spec 13.3/15.4) is mounted.
 *
 * `variant` is accepted (default "mix") so a future HomeVariant integration
 * can pass the active theme through to this header's own HomeMark instance,
 * matching HomeMark's own "mix" | "doel" contract.
 */
export function HomeHeader({ variant = "mix" }) {
  const { user, isAdmin } = useUser()
  const [loginOpen, setLoginOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [shrunk, setShrunk] = useState(false)
  const [solid, setSolid] = useState(false)
  const [sectionIsOrange, setSectionIsOrange] = useState(false)

  const headerRef = useRef(null)
  const colorCacheRef = useRef(new Map())
  const orangeRgbRef = useRef(null)

  // (a) `shrunk`: a single global scalar read (window.scrollY vs. a fraction
  // of the viewport height), rAF-throttled. This is a plain numeric compare,
  // not a per-element style read, so it is not the forbidden "sweep".
  useEffect(() => {
    if (typeof window === "undefined") return

    let ticking = false

    const read = () => {
      ticking = false
      const threshold = window.innerHeight * SHRUNK_RATIO
      setShrunk(window.scrollY > threshold)
    }

    const onScrollOrResize = () => {
      if (ticking) return
      ticking = true
      window.requestAnimationFrame(read)
    }

    read()
    window.addEventListener("scroll", onScrollOrResize, { passive: true })
    window.addEventListener("resize", onScrollOrResize)
    return () => {
      window.removeEventListener("scroll", onScrollOrResize)
      window.removeEventListener("resize", onScrollOrResize)
    }
  }, [])

  // (b) solid background once the opening has scrolled past, and (c) the
  // Tickets button's colour-follow: both driven by IntersectionObserver, with
  // getComputedStyle reads cached per element.
  useEffect(() => {
    if (typeof window === "undefined" || typeof IntersectionObserver === "undefined") {
      // No IntersectionObserver support: fail gracefully (spec 18), default
      // to not-solid / not-inverted rather than attempting a sweep fallback.
      setSolid(false)
      setSectionIsOrange(false)
      return
    }

    const sections = findCandidateSections(headerRef.current)
    if (sections.length === 0) {
      setSolid(false)
      setSectionIsOrange(false)
      return
    }

    const root =
      (headerRef.current && headerRef.current.closest("[data-home-root]")) ||
      document.querySelector("[data-home-root]")
    if (orangeRgbRef.current === null) {
      orangeRgbRef.current = resolveOrangeRgb(root) || ""
    }

    const classify = (el) => {
      const cache = colorCacheRef.current
      if (cache.has(el)) return cache.get(el)
      const bg = window.getComputedStyle(el).backgroundColor
      const isOrange = Boolean(orangeRgbRef.current) && bg === orangeRgbRef.current
      cache.set(el, isOrange)
      return isOrange
    }

    // Watches only the very first section (always the opening, in DOM
    // order). When it stops intersecting a line just below the header, the
    // opening has been scrolled past. No style reads at all.
    const openingObserver = new IntersectionObserver(
      ([entry]) => setSolid(!entry.isIntersecting),
      { rootMargin: `-${HEADER_HEIGHT}px 0px 0px 0px`, threshold: 0 }
    )
    openingObserver.observe(sections[0])

    // A thin band just below the header: whichever section crosses it is
    // "current". Classification is a cached lookup, not a fresh read, except
    // the first time a given element is ever reported. This single signal
    // drives the header's whole text colour-follow (nav links, account
    // entry, Tickets button) — not just the Tickets button.
    const bandBottom = Math.max(window.innerHeight - HEADER_HEIGHT - 1, 0)
    const colorObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return
          setSectionIsOrange(classify(entry.target))
        })
      },
      { rootMargin: `-${HEADER_HEIGHT}px 0px -${bandBottom}px 0px`, threshold: 0 }
    )
    sections.forEach((el) => colorObserver.observe(el))

    return () => {
      openingObserver.disconnect()
      colorObserver.disconnect()
    }
  }, [])

  useEffect(() => {
    if (menuOpen) document.body.style.overflow = "hidden"
    else document.body.style.overflow = ""
    return () => {
      document.body.style.overflow = ""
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

  // Shared colour-follow signal for every piece of header text/iconography
  // (nav links, account entry, Tickets button, burger bars) — not a
  // Tickets-only concern: the header floats transparently over whatever
  // section is beneath it (including orange sections, e.g. OpeningMix,
  // Band, Join) until `solid` flips, so anything rendered in `var(--paper)`
  // by default must invert to an allowed pairing (spec 8.2: "orange | ink")
  // whenever that section is orange.
  const headerTextColor = sectionIsOrange ? "var(--ink)" : "var(--paper)"

  return (
    <>
      <header
        ref={headerRef}
        data-focus-bg={sectionIsOrange ? "orange" : undefined}
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          zIndex: 300,
          height: `${HEADER_HEIGHT}px`,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 var(--pad)",
          background: solid ? "rgba(17,16,14,0.94)" : "transparent",
          borderBottom: solid ? "1px solid rgba(242,236,223,0.12)" : "1px solid transparent",
          backdropFilter: solid ? "blur(14px)" : "none",
          transition: "background 0.3s ease, border-color 0.3s ease",
        }}
      >
        <style>{`
          .home-header-desktop-nav,
          .home-header-desktop-account {
            display: none;
          }
          .home-header-burger {
            display: inline-flex;
          }
          @media (min-width: 860px) {
            .home-header-desktop-nav,
            .home-header-desktop-account {
              display: flex;
            }
            .home-header-burger {
              display: none;
            }
          }
          .home-header-link {
            opacity: 0.82;
            transition: opacity 0.2s ease;
          }
          .home-header-link:hover,
          .home-header-link:focus-visible {
            opacity: 1;
          }
        `}</style>

        {/* Centred giant-to-small logo. Overflow stays visible so the giant
            state (shared visual with OpeningMix/OpeningDoel's own in-flow
            instance at scroll 0) is not clipped by the 68px bar. */}
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: "50%",
            transform: "translate(-50%, -50%)",
            zIndex: -1,
          }}
        >
          <HomeMark variant={variant} shrunk={shrunk} asHeading={false} />
        </div>

        {/* Desktop left: primary nav */}
        <nav
          aria-label="Primary"
          className="home-header-desktop-nav"
          style={{ alignItems: "center", gap: "4px" }}
        >
          {NAV_LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="home-header-link"
              style={{
                padding: "8px 16px",
                fontSize: "11px",
                fontWeight: 400,
                letterSpacing: "0.22em",
                textTransform: "uppercase",
                color: headerTextColor,
                textDecoration: "none",
              }}
            >
              {l.label}
            </Link>
          ))}
        </nav>

        {/* Desktop right: account entry + Tickets */}
        <div
          className="home-header-desktop-account"
          style={{ alignItems: "center", gap: "12px" }}
        >
          {!user && (
            <>
              <Link
                href={routes.login}
                className="home-header-link"
                style={{
                  padding: "10px 16px",
                  border: "1px solid rgba(242,236,223,0.3)",
                  fontSize: "10px",
                  letterSpacing: "0.2em",
                  textTransform: "uppercase",
                  color: headerTextColor,
                  textDecoration: "none",
                }}
              >
                Area soci
              </Link>
              <button
                type="button"
                aria-label="Login staff"
                onClick={() => setLoginOpen(true)}
                className="home-header-link"
                style={{
                  padding: "10px 12px",
                  background: "none",
                  border: "1px solid rgba(242,236,223,0.18)",
                  borderRadius: "2px",
                  cursor: "pointer",
                  fontSize: "9px",
                  letterSpacing: "0.18em",
                  textTransform: "uppercase",
                  color: headerTextColor,
                }}
              >
                Staff
              </button>
            </>
          )}

          {user && !isAdmin && (
            <Link
              href={routes.dashboard}
              className="home-header-link"
              style={{
                padding: "10px 16px",
                border: "1px solid rgba(242,236,223,0.3)",
                fontSize: "10px",
                letterSpacing: "0.2em",
                textTransform: "uppercase",
                color: headerTextColor,
                textDecoration: "none",
              }}
            >
              Area soci
            </Link>
          )}

          {user && isAdmin && (
            <Link
              href={routes.admin.dashboard}
              className="home-header-link"
              style={{
                padding: "10px 16px",
                border: "1px solid rgba(242,236,223,0.3)",
                fontSize: "10px",
                letterSpacing: "0.2em",
                textTransform: "uppercase",
                color: headerTextColor,
                textDecoration: "none",
              }}
            >
              Admin
            </Link>
          )}

          <Link
            href={routes.events.allevents}
            style={{
              padding: "10px 24px",
              border: `1px solid ${headerTextColor}`,
              borderRadius: "2px",
              fontWeight: 700,
              fontSize: "10px",
              letterSpacing: "0.22em",
              textTransform: "uppercase",
              color: headerTextColor,
              textDecoration: "none",
              transition: "color 0.2s ease, border-color 0.2s ease",
            }}
          >
            Tickets
          </Link>
        </div>

        {/* Mobile burger */}
        <button
          type="button"
          className="home-header-burger"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
          style={{
            background: "none",
            border: "1px solid rgba(242,236,223,0.3)",
            borderRadius: "2px",
            cursor: "pointer",
            padding: "8px 10px",
            flexDirection: "column",
            gap: "5px",
            zIndex: 1,
          }}
        >
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              style={{
                display: "block",
                width: "20px",
                height: "2px",
                background: headerTextColor,
                transition: "all 0.25s",
                transform:
                  menuOpen && i === 0
                    ? "rotate(45deg) translate(5px,5px)"
                    : menuOpen && i === 1
                      ? "scaleX(0)"
                      : menuOpen && i === 2
                        ? "rotate(-45deg) translate(5px,-5px)"
                        : "none",
                opacity: menuOpen && i === 1 ? 0 : 1,
              }}
            />
          ))}
        </button>
      </header>

      {/* Mobile fullscreen overlay: same destinations as desktop, restyled. */}
      {menuOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 290,
            background: "var(--ink)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: "20px",
            overflowY: "auto",
            padding: "80px 24px",
          }}
        >
          {NAV_LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              onClick={() => setMenuOpen(false)}
              style={{
                fontWeight: 700,
                fontSize: "clamp(28px, 8vw, 40px)",
                letterSpacing: "0.02em",
                textTransform: "uppercase",
                color: "var(--paper)",
                textDecoration: "none",
              }}
            >
              {l.label}
            </Link>
          ))}

          <Link
            href={routes.events.allevents}
            onClick={() => setMenuOpen(false)}
            style={{
              marginTop: "20px",
              padding: "14px 44px",
              background: "var(--orange)",
              borderRadius: "2px",
              fontWeight: 700,
              fontSize: "12px",
              letterSpacing: "0.22em",
              textTransform: "uppercase",
              color: "var(--ink)",
              textDecoration: "none",
            }}
          >
            Tickets
          </Link>

          {user ? (
            <div
              style={{
                marginTop: "16px",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "14px",
              }}
            >
              {isAdmin ? (
                <Link
                  href={routes.admin.dashboard}
                  onClick={() => setMenuOpen(false)}
                  style={{
                    fontSize: "12px",
                    letterSpacing: "0.2em",
                    textTransform: "uppercase",
                    color: "var(--paper)",
                    textDecoration: "none",
                    opacity: 0.7,
                  }}
                >
                  Admin
                </Link>
              ) : (
                <Link
                  href={routes.dashboard}
                  onClick={() => setMenuOpen(false)}
                  style={{
                    fontSize: "12px",
                    letterSpacing: "0.2em",
                    textTransform: "uppercase",
                    color: "var(--paper)",
                    textDecoration: "none",
                    opacity: 0.7,
                  }}
                >
                  Area soci
                </Link>
              )}
              <button
                type="button"
                onClick={handleLogout}
                style={{
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  fontSize: "12px",
                  letterSpacing: "0.2em",
                  textTransform: "uppercase",
                  color: "var(--paper)",
                  opacity: 0.5,
                }}
              >
                Logout
              </button>
            </div>
          ) : (
            <div
              style={{
                marginTop: "16px",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "10px",
              }}
            >
              <Link
                href={routes.login}
                onClick={() => setMenuOpen(false)}
                style={{
                  fontSize: "12px",
                  letterSpacing: "0.2em",
                  textTransform: "uppercase",
                  color: "var(--paper)",
                  textDecoration: "none",
                  opacity: 0.75,
                }}
              >
                Area soci
              </Link>
              <button
                type="button"
                aria-label="Login staff"
                onClick={() => {
                  setMenuOpen(false)
                  setLoginOpen(true)
                }}
                style={{
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  fontSize: "10px",
                  letterSpacing: "0.18em",
                  textTransform: "uppercase",
                  color: "var(--paper)",
                  opacity: 0.4,
                }}
              >
                Staff
              </button>
            </div>
          )}
        </div>
      )}

      <LoginModal open={loginOpen} onOpenChange={setLoginOpen} hideTrigger />
    </>
  )
}
