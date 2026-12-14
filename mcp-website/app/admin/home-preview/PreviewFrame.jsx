"use client"

import { useCallback, useState } from "react"
import { PreviewBanner } from "./PreviewBanner"

// Shown before the banner's real height has been measured (first paint).
const FALLBACK_BANNER_HEIGHT = 56

/**
 * Wraps the preview banner and the real home page content.
 *
 * The banner is fixed to the bottom of the viewport. No ancestor of the
 * home root may use `transform` (it would become the containing block of
 * the fixed header, logo mark and menu and they would scroll with the
 * page), so the banner's measured height is only used as bottom padding
 * to keep the end of the page reachable.
 */
export function PreviewFrame({ variant, isActive, isFallback, children }) {
  const [bannerHeight, setBannerHeight] = useState(FALLBACK_BANNER_HEIGHT)

  const handleHeightChange = useCallback((height) => {
    if (height > 0) setBannerHeight(height)
  }, [])

  return (
    <>
      <PreviewBanner
        variant={variant}
        isActive={isActive}
        isFallback={isFallback}
        onHeightChange={handleHeightChange}
      />
      <div style={{ paddingBottom: bannerHeight }}>
        {children}
      </div>
    </>
  )
}
