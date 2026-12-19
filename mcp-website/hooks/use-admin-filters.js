"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { loadFilters, saveFilters } from "@/lib/admin-next/list"

// Remembered filters for one admin list. Restored after mount (never during
// server rendering) and saved on change.
export function useAdminFilters(scope, defaults) {
  const defaultsRef = useRef(defaults)
  const [filters, setFilters] = useState(defaults)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    setFilters(loadFilters(window.localStorage, scope, defaultsRef.current))
    setReady(true)
  }, [scope])

  useEffect(() => {
    if (ready) saveFilters(window.localStorage, scope, filters)
  }, [ready, scope, filters])

  const update = useCallback((patch) => setFilters((current) => ({ ...current, ...patch })), [])
  const reset = useCallback(() => setFilters(defaultsRef.current), [])
  return { filters, update, reset, ready }
}
