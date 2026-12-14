"use client"

import { useLayoutEffect, useRef, useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { ActivateVariantDialog } from "@/components/admin/ActivateVariantDialog"
import { routes } from "@/config/routes"

/**
 * Fixed, non-dismissable banner shown on the admin home preview route.
 * `variant` / `isActive` / `isFallback` are computed server-side in
 * page.jsx and passed in as the initial state; `isActive` is then kept
 * in sync client-side after a successful activation via the shared
 * ActivateVariantDialog.
 *
 * Reports its own rendered height to the caller via `onHeightChange` so
 * the content above it can reserve that much space at the bottom, so the
 * banner never hides the page end. The banner sits at the bottom of the
 * viewport so the real fixed home header and logo mark stay untouched.
 */
export function PreviewBanner({ variant, isActive, isFallback, onHeightChange }) {
  const [currentIsActive, setCurrentIsActive] = useState(isActive)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const rootRef = useRef(null)

  const handleActivated = (activatedVariant) => {
    setCurrentIsActive(activatedVariant === variant)
  }

  useLayoutEffect(() => {
    const el = rootRef.current
    if (!el || typeof ResizeObserver === "undefined") return
    const report = () => onHeightChange?.(el.offsetHeight)
    report()
    const observer = new ResizeObserver(report)
    observer.observe(el)
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFallback])

  return (
    <div
      ref={rootRef}
      data-preview-banner
      className="fixed inset-x-0 bottom-0 z-[999] flex flex-col gap-2 border-t border-zinc-700 bg-black px-4 py-3 text-sm text-white sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono">
          {`PREVIEW — ${variant} — ${currentIsActive ? "active" : "not active"}`}
        </span>
        {isFallback && (
          <span className="text-amber-400">
            Unknown or missing variant — showing default (Mix).
          </span>
        )}
      </div>

      <div className="flex items-center gap-2">
        <Button size="sm" onClick={() => setConfirmOpen(true)}>
          Activate this variant
        </Button>
        <Link
          href={routes.admin.settings}
          className="text-zinc-300 underline hover:text-white"
        >
          Close
        </Link>
      </div>

      <ActivateVariantDialog
        open={confirmOpen}
        variant={variant}
        onOpenChange={setConfirmOpen}
        onActivated={handleActivated}
      />
    </div>
  )
}
