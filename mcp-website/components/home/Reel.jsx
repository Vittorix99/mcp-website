"use client"

import { useEffect, useRef, useState } from "react"
import { usePauseMotion } from "@/hooks/usePauseMotion"

const VIDEO_SRC = "/videos/oneshot-home.mp4"
const POSTER_SRC = "/videos/oneshot-home-poster.jpg"
const CENTER_LABEL = "Open air MCP party"
const AUTO_MUTE_THRESHOLD = 0.3

// One vertical clip shown three times, each column at its own playhead.
const SLOTS = [
  { key: "left", time: 0, isCenter: false },
  { key: "center", time: 9.5, isCenter: true },
  { key: "right", time: 19, isCenter: false },
]

function seekWhenReady(video, time) {
  if (!video) return undefined
  if (video.readyState >= 1) {
    video.currentTime = time
    return undefined
  }
  const onMeta = () => {
    video.currentTime = time
  }
  video.addEventListener("loadedmetadata", onMeta, { once: true })
  return () => video.removeEventListener("loadedmetadata", onMeta)
}

export function Reel() {
  const { paused } = usePauseMotion()
  const sectionRef = useRef(null)
  const videoRefs = useRef({})
  const [soundOn, setSoundOn] = useState(false)
  const [centerError, setCenterError] = useState(false)

  // Seek each column to its own offset. Runs after hydration, so it also
  // covers metadata that loaded before React attached any listener.
  useEffect(() => {
    if (paused) return undefined
    const cleanups = SLOTS.map((slot) => seekWhenReady(videoRefs.current[slot.key], slot.time))
    return () => cleanups.forEach((fn) => fn && fn())
  }, [paused])

  useEffect(() => {
    const center = videoRefs.current.center
    if (!center) return
    center.muted = !soundOn
    if (soundOn) center.play().catch(() => {})
  }, [soundOn])

  useEffect(() => {
    if (paused) setSoundOn(false)
  }, [paused])

  // A failed load keeps the poster and hides the sound toggle (spec §18).
  useEffect(() => {
    const center = videoRefs.current.center
    if (!center || paused) return undefined
    if (center.error) {
      setCenterError(true)
      return undefined
    }
    const onError = () => setCenterError(true)
    center.addEventListener("error", onError)
    return () => center.removeEventListener("error", onError)
  }, [paused])

  // Play while on screen, pause off screen; mute below 30% visible.
  useEffect(() => {
    if (paused) return undefined
    const sectionEl = sectionRef.current
    if (!sectionEl || typeof IntersectionObserver === "undefined") return undefined
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.intersectionRatio < AUTO_MUTE_THRESHOLD) setSoundOn(false)
        Object.values(videoRefs.current)
          .filter(Boolean)
          .forEach((video) => {
            if (entry.isIntersecting && video.offsetParent !== null) video.play().catch(() => {})
            else video.pause()
          })
      },
      { threshold: [0, AUTO_MUTE_THRESHOLD] }
    )
    observer.observe(sectionEl)
    return () => observer.disconnect()
  }, [paused])

  return (
    <section ref={sectionRef} className="reel c-orange" aria-labelledby="reel-heading">
      {SLOTS.map((slot) =>
        paused ? (
          <img
            key={slot.key}
            className={slot.isCenter ? "main" : "side"}
            src={POSTER_SRC}
            alt={slot.isCenter ? CENTER_LABEL : ""}
          />
        ) : (
          <video
            key={slot.key}
            ref={(el) => {
              videoRefs.current[slot.key] = el
            }}
            className={slot.isCenter ? "main" : "side"}
            src={VIDEO_SRC}
            poster={POSTER_SRC}
            loop
            muted
            playsInline
            preload="metadata"
            aria-hidden={slot.isCenter ? undefined : "true"}
            aria-label={slot.isCenter ? CENTER_LABEL : undefined}
          />
        )
      )}
      <div className="scrim" aria-hidden="true" />
      <div className="over">
        <h2 id="reel-heading" className="d">
          Hear it
          <br />
          happen
        </h2>
        {!paused && !centerError && (
          <button type="button" className="btn fill" aria-pressed={soundOn} onClick={() => setSoundOn((on) => !on)}>
            {soundOn ? "Sound off" : "Sound on ♪"}
          </button>
        )}
      </div>
    </section>
  )
}
