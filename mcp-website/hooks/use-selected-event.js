"use client"

import { useCallback, useMemo } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { pickCurrentEvent } from "@/lib/admin-next/events"

// The event shown on a page: `?event=<id>` when present, otherwise the current evening.
export function useSelectedEvent(events) {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const requested = params.get("event")

  const current = useMemo(() => pickCurrentEvent(events), [events])
  const event = useMemo(
    () => (requested && events.find((e) => e.id === requested)) || current.event,
    [requested, events, current.event],
  )
  const kind = event && event === current.event ? current.kind : event ? "chosen" : null

  const select = useCallback((id) => {
    const next = new URLSearchParams(params.toString())
    next.set("event", id)
    next.delete("add")
    router.replace(`${pathname}?${next.toString()}`)
  }, [params, pathname, router])

  return { event, kind, select }
}
