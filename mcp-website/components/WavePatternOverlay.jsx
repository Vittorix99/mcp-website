"use client"

import { usePathname } from "next/navigation"

export function WavePatternOverlay() {
  const pathname = usePathname()
  if (pathname === "/" || pathname?.startsWith("/admin/home-preview")) return null
  return <div className="wave-pattern fixed inset-0 opacity-10 pointer-events-none" />
}

export default WavePatternOverlay
