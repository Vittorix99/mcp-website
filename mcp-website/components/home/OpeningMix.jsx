"use client"

import { useEffect, useRef } from "react"
import { usePauseMotion } from "@/hooks/usePauseMotion"

const DEFAULT_TAGLINE = "A safe, emotionally immersive way of partying."
const TICK_MS = 420
const DISTURBANCE_COUNT = 20

// Draws one frame of the pixel-disturbance effect: a scatter of blocky
// rectangles kept clear of the centered content, in the design-token colors.
function paintDisturbance(canvasEl, pointer) {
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
  const foot = canvasEl.parentElement?.querySelector(".foot")
  const clearBottom = foot ? foot.getBoundingClientRect().top - rect.top - cell : height - 140

  for (let i = 0; i < DISTURBANCE_COUNT; i++) {
    const near = pointer && i % 2 === 0
    let x = near
      ? pointer.x + (Math.random() - 0.5) * cell * 9
      : Math.random() < 0.5
        ? Math.random() * width * 0.22
        : width * (0.78 + Math.random() * 0.22)
    let y = near ? pointer.y + (Math.random() - 0.5) * cell * 7 : Math.random() * height

    x = Math.round(x / cell) * cell
    y = Math.round(y / cell) * cell

    // Keep clear of the header band and of the tagline/button block (its
    // height and offset change with the breakpoint, so measure it).
    if (y < 84 || y + cell > clearBottom) continue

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
    let pointer = null

    const tick = () => paintDisturbance(canvasEl, pointer)
    const onPointerMove = (event) => {
      const rect = sectionEl.getBoundingClientRect()
      pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top }
    }
    if (!paused) sectionEl.addEventListener("pointermove", onPointerMove)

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
      sectionEl.removeEventListener("pointermove", onPointerMove)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
      if (intervalId !== null) clearInterval(intervalId)
    }
  }, [paused])

  return (
    <section ref={sectionRef} id="top" className="hero c-orange grain">
      <h1 className="sr-only">Music Connecting People</h1>
      <canvas ref={canvasRef} aria-hidden="true" />
      <div className="foot">
        <p>{tagline}</p>
        <a className="btn" href="#next">
          Next event ↓
        </a>
      </div>
    </section>
  )
}
