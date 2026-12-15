"use client"

import { useCallback, useRef } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { HeaderBar } from "./HeaderBar"
import { applyHeaderColors, useSectionColors } from "./useSectionColors"

/** Site-wide header: small logo mark always, colours follow the section under it. */
export function SiteHeader() {
  const pathname = usePathname()
  const headerRef = useRef(null)
  const markRef = useRef(null)
  const currentRef = useRef(null)

  const apply = useCallback(() => {
    applyHeaderColors(headerRef.current, markRef.current, currentRef.current, true)
  }, [])

  useSectionColors({
    headerRef,
    currentRef,
    apply,
    resolveTransparent: true,
    observeChanges: true,
    deps: [pathname],
  })

  return (
    <HeaderBar
      headerRef={headerRef}
      mark={
        <Link ref={markRef} href="/" className="site-mark" aria-label="Music Connecting People" data-ws9-reset>
          <span className="logo" />
        </Link>
      }
    />
  )
}
