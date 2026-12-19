"use client"

import { usePathname } from "next/navigation"
import { isEventGuide, usesSiteChrome } from "@/components/site/SiteShell"

export function WavePatternOverlay() {
  const pathname = usePathname()
  // Legacy decoration: only for routes that keep the legacy chrome (admin); WS9 pages draw their own bands,
  // and the event guide is a standalone paper document.
  if (pathname === "/" || isEventGuide(pathname) || pathname?.startsWith("/admin/home-preview") || usesSiteChrome(pathname)) return null
  return <div className="wave-pattern fixed inset-0 opacity-10 pointer-events-none" />
}

export default WavePatternOverlay
