"use client"

import { useEffect, useRef, useState } from "react"
import { usePauseMotion } from "@/hooks/usePauseMotion"

const DEFAULT_HEADING = "Hear it happen"
const VIDEO_SRC = "/videos/oneshot-home.mp4"
const POSTER_SRC = "/videos/oneshot-home-poster.jpg"
const MOBILE_QUERY = "(max-width: 519px)"
const CENTER_LABEL = "Open air MCP party"
const AUTO_MUTE_THRESHOLD = 0.3

// Three columns of the same clip, each with its own playhead offset.
const SLOTS = [
  { key: "left", time: 0, isCenter: false },
  { key: "center", time: 9.5, isCenter: true },
  { key: "right", time: 19, isCenter: false },
]

// Each <video> has one playhead; seek it once its own metadata is ready.
function handleLoadedMetadata(time) {
  return (event) => {
    event.currentTarget.currentTime = time
  }
}

export function Reel({ heading = DEFAULT_HEADING }) {
  const { paused } = usePauseMotion()
  const sectionRef = useRef(null)
  const centerVideoRef = useRef(null)
  const leftVideoRef = useRef(null)
  const rightVideoRef = useRef(null)
  const [isMobile, setIsMobile] = useState(false)
  const [soundOn, setSoundOn] = useState(false)
  const [centerVideoError, setCenterVideoError] = useState(false)

  // Below 520px only the center video mounts; watch the breakpoint live.
  useEffect(() => {
    if (typeof window === "undefined") return
    const mql = window.matchMedia(MOBILE_QUERY)
    setIsMobile(mql.matches)
    const handleChange = (event) => setIsMobile(event.matches)
    mql.addEventListener("change", handleChange)
    return () => mql.removeEventListener("change", handleChange)
  }, [])

  // Keep the center video's actual muted property in sync with soundOn.
  // The side videos are never wired here and always stay muted.
  useEffect(() => {
    const el = centerVideoRef.current
    if (!el) return
    el.muted = !soundOn
    if (soundOn) {
      el.play().catch(() => {})
    }
  }, [soundOn, paused, isMobile])

  // Motion being paused removes the video/button entirely; reset sound
  // state so a later remount of the center video always starts muted.
  useEffect(() => {
    if (paused) setSoundOn(false)
  }, [paused])

  // Detect a failed center-video load so the sound toggle can hide (spec
  // §18: "video fails to load → poster stays, sound toggle hidden"). The
  // native <video> element can start fetching its `src` (autoPlay) and
  // fail before React finishes hydrating and attaching listeners, so an
  // `onError` JSX prop alone misses errors that occurred pre-hydration;
  // checking `.error` directly on mount covers that race, and the
  // listener covers any failure that happens afterward.
  useEffect(() => {
    const el = centerVideoRef.current
    if (!el || paused) return
    if (el.error) {
      setCenterVideoError(true)
      return
    }
    const handleError = () => setCenterVideoError(true)
    el.addEventListener("error", handleError)
    return () => el.removeEventListener("error", handleError)
  }, [paused, isMobile])

  // Auto-mute every time the section drops below 30% visible, and (spec
  // §14: "Video autoplay | IntersectionObserver: play while visible, pause
  // off-screen") pause every currently-rendered video once the section is
  // fully out of view, resuming when it's back in view. Both behaviors share
  // one observer on the same sectionEl; the threshold array makes the
  // callback fire at both the 0 (any-visibility) and 0.3 (auto-mute)
  // crossings instead of needing a second observer.
  useEffect(() => {
    if (paused) return
    const sectionEl = sectionRef.current
    if (!sectionEl || typeof IntersectionObserver === "undefined") return

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (entry.intersectionRatio < AUTO_MUTE_THRESHOLD) {
          setSoundOn(false)
        }

        const videos = [leftVideoRef.current, centerVideoRef.current, rightVideoRef.current].filter(
          Boolean
        )
        if (entry.isIntersecting) {
          videos.forEach((video) => video.play().catch(() => {}))
        } else {
          videos.forEach((video) => video.pause())
        }
      },
      { threshold: [0, AUTO_MUTE_THRESHOLD] }
    )
    observer.observe(sectionEl)
    return () => observer.disconnect()
  }, [paused])

  function handleSoundToggle() {
    setSoundOn((prev) => !prev)
  }

  const visibleSlots = isMobile ? SLOTS.filter((slot) => slot.isCenter) : SLOTS

  return (
    <section
      ref={sectionRef}
      style={{
        position: "relative",
        padding: "clamp(64px, 10vw, 120px) var(--pad)",
        background: "var(--ink)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          position: "relative",
          zIndex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "clamp(16px, 3vw, 32px)",
          marginBottom: "clamp(24px, 4vw, 48px)",
          textAlign: "center",
        }}
      >
        <h2
          className="h-d"
          style={{
            margin: 0,
            fontSize: "clamp(32px, 5vw, 72px)",
            textTransform: "uppercase",
            color: "var(--paper)",
          }}
        >
          {heading}
        </h2>
        {!paused && !centerVideoError && (
          <button
            type="button"
            aria-pressed={soundOn}
            onClick={handleSoundToggle}
            style={{
              padding: "10px 20px",
              background: soundOn ? "var(--orange)" : "transparent",
              border: "1px solid var(--paper)",
              color: "var(--paper)",
              fontWeight: 700,
              letterSpacing: "0.1em",
              textTransform: "uppercase",
              cursor: "pointer",
            }}
          >
            Sound on ♪
          </button>
        )}
      </div>

      <div
        style={{
          position: "relative",
          zIndex: 1,
          display: "grid",
          gridTemplateColumns: isMobile ? "1fr" : "repeat(3, 1fr)",
          gap: "clamp(8px, 1.5vw, 16px)",
          maxWidth: "1200px",
          margin: "0 auto",
        }}
      >
        {visibleSlots.map((slot) =>
          paused ? (
            <img
              key={slot.key}
              src={POSTER_SRC}
              alt={slot.isCenter ? CENTER_LABEL : ""}
              style={{
                width: "100%",
                height: "100%",
                aspectRatio: "16 / 9",
                objectFit: "cover",
                display: "block",
              }}
            />
          ) : (
            <video
              key={slot.key}
              ref={slot.isCenter ? centerVideoRef : slot.key === "left" ? leftVideoRef : rightVideoRef}
              src={VIDEO_SRC}
              poster={POSTER_SRC}
              loop
              muted={slot.isCenter ? !soundOn : true}
              playsInline
              autoPlay
              aria-hidden={slot.isCenter ? undefined : "true"}
              aria-label={slot.isCenter ? CENTER_LABEL : undefined}
              onLoadedMetadata={handleLoadedMetadata(slot.time)}
              style={{
                width: "100%",
                height: "100%",
                aspectRatio: "16 / 9",
                objectFit: "cover",
                display: "block",
              }}
            />
          )
        )}
      </div>
    </section>
  )
}
