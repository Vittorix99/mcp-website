"use client"

import { useEffect } from "react"

// A 1px line this far below the viewport top tells which section is under the header.
const PROBE_Y = 40

const NON_RENDERED = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "LINK", "META"])

// Bands: rendered <section> children of <main>, plus the <section> children of a
// [data-ws9-reset] page wrapper that is a direct child of <main>, in document order.
// Other main children (home sections are plain children) are taken as they are.
function sectionsOf(root) {
  if (!root) return []
  const main = root.querySelector("main")
  if (!main) return []
  const rendered = (el) => !NON_RENDERED.has(el.tagName) && window.getComputedStyle(el).display !== "none"
  const out = []
  Array.from(main.children).forEach((el) => {
    if (!rendered(el)) return
    if (el.hasAttribute("data-ws9-reset")) {
      Array.from(el.children).filter((c) => c.tagName === "SECTION" && rendered(c)).forEach((c) => out.push(c))
    } else {
      out.push(el)
    }
  })
  return out
}

function isTransparent(color) {
  return !color || color === "transparent" || /rgba\(.*,\s*0\)$/.test(color)
}

// Nearest non-transparent background up the tree (legacy pages draw theirs on body).
function effectiveBackground(el) {
  for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
    const bg = window.getComputedStyle(node).backgroundColor
    if (!isTransparent(bg)) return bg
  }
  return "rgb(0, 0, 0)"
}

/**
 * Applies header colours to the fixed header and the logo mark.
 * `solid` false keeps the header background transparent (home opening).
 */
export function applyHeaderColors(header, mark, current, solid) {
  if (!header || !mark || !current) return
  header.style.setProperty("--header-fg", current.fg)
  header.style.setProperty("--header-bg", solid ? current.bg : "transparent")
  header.classList.toggle("on-orange", current.orange)
  header.dataset.focusBg = current.orange ? "orange" : ""
  mark.style.setProperty("--header-fg", current.fg)
}

/**
 * Tracks which child of the root's <main> is under the header, stores its
 * colours (read once per element and cached) in `currentRef` and calls
 * `apply()`. Shared by HomeHeader and SiteHeader.
 *
 * - `resolveTransparent`: sections without their own background take the
 *   nearest ancestor background (site pages; the home sections are opaque).
 * - `observeChanges`: re-scan when <main>'s children change (client-routed
 *   pages mount their sections after the shell).
 */
export function useSectionColors({
  headerRef,
  currentRef,
  apply,
  resolveTransparent = false,
  observeChanges = false,
  deps = [],
}) {
  useEffect(() => {
    const root = headerRef.current?.closest("[data-ws9]")
    const main = root?.querySelector("main")
    if (!root || typeof IntersectionObserver === "undefined") return undefined

    const cache = new Map()
    const classify = (el) => {
      if (!cache.has(el)) {
        const cs = window.getComputedStyle(el)
        const bg = resolveTransparent && isTransparent(cs.backgroundColor) ? effectiveBackground(el) : cs.backgroundColor
        cache.set(el, { fg: cs.color, bg, orange: el.classList.contains("c-orange") })
      }
      return cache.get(el)
    }

    let observer = null
    const observe = () => {
      if (observer) observer.disconnect()
      const sections = sectionsOf(root)
      if (!sections.length) return
      const bottom = Math.max(window.innerHeight - PROBE_Y - 1, 0)
      observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return
            currentRef.current = classify(entry.target)
            apply()
          })
        },
        { rootMargin: `-${PROBE_Y}px 0px -${bottom}px 0px`, threshold: 0 }
      )
      sections.forEach((el) => observer.observe(el))
    }
    const rescan = () => {
      cache.clear()
      const first = sectionsOf(root)[0]
      if (first) {
        currentRef.current = classify(first)
        apply()
      }
      observe()
    }

    // Site pages: <main> has top padding, so the probe can sit above every
    // section (scroll 0); then the first rendered section drives the colours.
    let ticking = false
    const checkTop = () => {
      ticking = false
      const first = sectionsOf(root)[0]
      if (first && first.getBoundingClientRect().top > PROBE_Y) {
        currentRef.current = classify(first)
        apply()
      }
    }
    const onScroll = () => {
      if (ticking) return
      ticking = true
      window.requestAnimationFrame(checkTop)
    }

    rescan()
    if (observeChanges) {
      checkTop()
      window.addEventListener("scroll", onScroll, { passive: true })
    }
    window.addEventListener("resize", observe)
    // Bands only live as children of <main> or of a [data-ws9-reset] wrapper that is a
    // direct child of <main>, so those are the only nodes watched (childList, no subtree):
    // DOM churn deeper in the pages (lists, forms, galleries) no longer triggers rescans.
    // Rescans are coalesced to one per frame.
    let mutations = null
    let rescanFrame = 0
    if (observeChanges && main && typeof MutationObserver !== "undefined") {
      const watch = () => {
        mutations.observe(main, { childList: true })
        Array.from(main.children).forEach((el) => {
          if (el.hasAttribute("data-ws9-reset")) mutations.observe(el, { childList: true })
        })
      }
      mutations = new MutationObserver(() => {
        if (rescanFrame) return
        rescanFrame = window.requestAnimationFrame(() => {
          rescanFrame = 0
          watch()
          rescan()
        })
      })
      watch()
    }
    return () => {
      window.removeEventListener("resize", observe)
      window.removeEventListener("scroll", onScroll)
      if (rescanFrame) window.cancelAnimationFrame(rescanFrame)
      mutations?.disconnect()
      if (observer) observer.disconnect()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apply, resolveTransparent, observeChanges, ...deps])
}
