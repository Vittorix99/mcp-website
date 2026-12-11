"use client"

import { useEffect, useRef } from "react"
import { HomeMark } from "./HomeMark"
import { usePauseMotion } from "@/hooks/usePauseMotion"

const DEFAULT_TAGLINE = "A safe, emotionally immersive way of partying."
const TICK_MS = 420
const DISTURBANCE_COUNT = 20

// Draws one frame of the pixel-disturbance effect: a scatter of blocky
// rectangles kept clear of the centered content, in the design-token colors.
function paintDisturbance(canvasEl) {
  if (!canvasEl) return

  const rect = canvasEl.getBoundingClientRect()
  const width = rect.width
  const height = rect.height
  if (!width || !height) return

  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  canvasEl.width = width * dpr
  canvasEl.height = height * dpr

  const ctx = canvasEl.getContext("2d")
  if (!ctx) return

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)

  const computed = getComputedStyle(canvasEl)
  const colors = [
    computed.getPropertyValue("--ink").trim() || "#11100e",
    computed.getPropertyValue("--paper").trim() || "#f2ecdf",
    computed.getPropertyValue("--teal").trim() || "#0a6a74",
  ]

  const cell = Math.max(14, width / 56)

  for (let i = 0; i < DISTURBANCE_COUNT; i++) {
    let x =
      Math.random() < 0.5
        ? Math.random() * width * 0.22
        : width * (0.78 + Math.random() * 0.22)
    let y = Math.random() * height

    x = Math.round(x / cell) * cell
    y = Math.round(y / cell) * cell

    // Keep clear of the header/footer-adjacent band where content sits.
    if (y < 84 || y > height - 140) continue

    ctx.fillStyle = i % 3 ? colors[0] : i % 2 ? colors[1] : colors[2]
    ctx.fillRect(
      x,
      y,
      cell * (i % 5 === 0 ? 2 : 1),
      cell * (i % 7 === 0 ? 0.35 : 1)
    )
  }
}

export function OpeningMix({ tagline = DEFAULT_TAGLINE }) {
  const sectionRef = useRef(null)
  const canvasRef = useRef(null)
  const { paused } = usePauseMotion()

  useEffect(() => {
    const sectionEl = sectionRef.current
    const canvasEl = canvasRef.current
    if (!sectionEl || !canvasEl) return

    let intervalId = null
    let isIntersecting = false

    const tick = () => paintDisturbance(canvasEl)

    const staticFrame = () => {
      if (typeof window.requestAnimationFrame === "function") {
        window.requestAnimationFrame(tick)
      } else {
        tick()
      }
    }

    const isActive = () =>
      isIntersecting && document.visibilityState === "visible" && !paused

    const sync = () => {
      if (isActive()) {
        if (intervalId === null) {
          tick()
          intervalId = setInterval(tick, TICK_MS)
        }
        return
      }

      if (intervalId !== null) {
        clearInterval(intervalId)
        intervalId = null
      }
      staticFrame()
    }

    let observer = null
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        ([entry]) => {
          isIntersecting = entry.isIntersecting
          sync()
        },
        { threshold: 0.01 }
      )
      observer.observe(sectionEl)
    } else {
      // No IntersectionObserver support: treat the section as visible so a
      // static frame still renders instead of leaving a blank canvas.
      isIntersecting = true
    }

    const handleVisibilityChange = () => sync()
    document.addEventListener("visibilitychange", handleVisibilityChange)

    sync()

    return () => {
      if (observer) observer.disconnect()
      document.removeEventListener("visibilitychange", handleVisibilityChange)
      if (intervalId !== null) clearInterval(intervalId)
    }
  }, [paused])

  return (
    <section
      ref={sectionRef}
      id="top"
      data-focus-bg="orange"
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "clamp(16px, 3vw, 32px)",
        height: "100svh",
        minHeight: "560px",
        padding: "var(--pad)",
        background: "var(--orange)",
        overflow: "hidden",
        textAlign: "center",
      }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          zIndex: 0,
          pointerEvents: "none",
        }}
      />
      <div
        style={{
          position: "relative",
          zIndex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "clamp(16px, 3vw, 32px)",
        }}
      >
        <HomeMark variant="mix" shrunk={false} />
        <p
          className="h-d"
          style={{
            margin: 0,
            fontSize: "clamp(18px, 2.4vw, 28px)",
            maxWidth: "40ch",
          }}
        >
          {tagline}
        </p>
        <a href="#next" style={{ color: "inherit", fontWeight: 700 }}>
          Next event ↓
        </a>
      </div>
    </section>
  )
}
