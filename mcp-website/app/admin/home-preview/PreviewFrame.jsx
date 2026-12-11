"use client"

import { useCallback, useState } from "react"
import { PreviewBanner } from "./PreviewBanner"

// Shown before the banner's real height has been measured (first paint /
// no-JS). It's a generous guess for the two-line wrapped mobile layout
// (stacked text row + action row, plus the fallback-warning line) so the
// real home header is never left peeking out above the banner even
// before the ResizeObserver below reports the exact value.
const FALLBACK_BANNER_HEIGHT = 56

/**
 * Wraps the preview banner and the real home page content.
 *
 * `HomeHeader` (rendered inside `children`, i.e. inside `HomeVariant`) is
 * itself `position: fixed; top: 0`, same as the banner. Per the CSS spec,
 * a `transform` other than `none` on an ancestor establishes a new
 * containing block for `position: fixed` descendants — so wrapping the
 * content in a div with `transform: translateY(<bannerHeight>px)` pushes
 * HomeHeader down by exactly that offset without touching HomeHeader.jsx
 * at all. The banner's own height is measured live (see PreviewBanner's
 * ResizeObserver) rather than hardcoded, since the banner can wrap to a
 * different number of lines depending on viewport width and whether the
 * bogus-variant fallback warning is shown.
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
      <div style={{ transform: `translateY(${bannerHeight}px)` }}>
        {children}
      </div>
    </>
  )
}
