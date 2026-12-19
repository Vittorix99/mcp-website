"use client"

import { useCallback, useEffect, useState } from "react"

const STORAGE_KEY = "mcp_home_pause_motion"
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)"

export function computePaused(reducedMotionMql, storedFlag) {
  return Boolean(reducedMotionMql) || Boolean(storedFlag)
}

function readStoredFlag() {
  if (typeof window === "undefined") return false
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "true"
  } catch {
    return false
  }
}

function writeStoredFlag(value) {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(STORAGE_KEY, value ? "true" : "false")
  } catch {
    // Storage may be unavailable (private mode, quota, etc.); ignore.
  }
}

export function usePauseMotion() {
  const [reducedMotionMatches, setReducedMotionMatches] = useState(false)
  const [storedFlag, setStoredFlag] = useState(false)

  useEffect(() => {
    if (typeof window === "undefined") return

    setStoredFlag(readStoredFlag())

    const mql = window.matchMedia(REDUCED_MOTION_QUERY)
    setReducedMotionMatches(mql.matches)

    const handleChange = (event) => setReducedMotionMatches(event.matches)
    mql.addEventListener("change", handleChange)
    return () => mql.removeEventListener("change", handleChange)
  }, [])

  const toggle = useCallback(() => {
    if (typeof window === "undefined") return
    setStoredFlag((prev) => {
      const next = !prev
      writeStoredFlag(next)
      return next
    })
  }, [])

  if (typeof window === "undefined") {
    return { paused: false, toggle: () => {} }
  }

  return { paused: computePaused(reducedMotionMatches, storedFlag), toggle }
}
