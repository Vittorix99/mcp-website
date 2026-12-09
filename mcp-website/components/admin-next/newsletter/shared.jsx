"use client"

import { useCallback, useEffect, useState } from "react"
import { unwrap } from "@/lib/admin-next/api"
import { listOf } from "@/lib/admin-next/newsletter"

// Loads a Sender list; `fetcher` returns the raw service result.
export function useSenderList(fetcher) {
  const [rows, setRows] = useState(null)
  const [failed, setFailed] = useState(false)
  const load = useCallback(async () => {
    setFailed(false)
    try { setRows(listOf(unwrap(await fetcher()))) } catch { setFailed(true) }
  }, [fetcher])
  useEffect(() => { load() }, [load])
  return { rows, failed, load }
}

export const toast = (detail) => window.dispatchEvent(new CustomEvent("errorToast", { detail }))

export function Notice({ children, tone }) {
  return <p role={tone === "error" ? "alert" : "status"} className="an-note" style={tone === "error" ? { border: "2px solid var(--an-red)", background: "var(--an-white)", fontWeight: 700 } : undefined}>{children}</p>
}

// Sandboxed preview of an email's HTML.
export function HtmlPreview({ html, height = 320 }) {
  if (!html) return null
  return <iframe title="Anteprima email" srcDoc={html} sandbox="" style={{ width: "100%", height, border: "2px solid var(--an-ink)", background: "#fff" }} />
}
