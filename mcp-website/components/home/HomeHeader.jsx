"use client"

import { useCallback, useEffect, useRef } from "react"
import { usePauseMotion } from "@/hooks/usePauseMotion"
import { HeaderBar } from "@/components/site/HeaderBar"
import { applyHeaderColors, useSectionColors } from "@/components/site/useSectionColors"
import { HomeMark } from "./HomeMark"

// Logo geometry from the mockup: giant on the first screen, 96px in the
// header once the visitor has scrolled 75% of a viewport.
const LOGO_ASPECT = 2.227
const SMALL_WIDTH = 96
const LOGO_GAP = 16

/**
 * Fixed home header plus the single logo mark. One rAF-throttled scroll
 * handler moves the mark; an IntersectionObserver on a 1px line under the
 * header tells which section is beneath, and that section's colours (read
 * once per element and cached) drive the header and mark colours.
 */
export function HomeHeader({ variant = "mix" }) {
  const { paused } = usePauseMotion()

  const headerRef = useRef(null)
  const markRef = useRef(null)
  const videoRef = useRef(null)
  const progressRef = useRef(0)
  const currentRef = useRef(null)

  const applyColors = useCallback(() => {
    applyHeaderColors(headerRef.current, markRef.current, currentRef.current, progressRef.current >= 1)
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
  useSectionColors({ headerRef, currentRef, apply: applyColors })

  return (
    <HeaderBar
      headerRef={headerRef}
      mark={<HomeMark ref={markRef} variant={variant} paused={paused} videoRef={videoRef} />}
    />
  )
}
