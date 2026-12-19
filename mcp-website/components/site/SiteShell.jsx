"use client"

import { usePathname } from "next/navigation"
import { Footer } from "@/components/Footer"
import { SiteHeader } from "./SiteHeader"
import { SiteFooter } from "./SiteFooter"

// The event guide is a standalone printable document: no site chrome and no legacy footer.
export function isEventGuide(pathname) {
  return /^\/events\/[^/]+\/guide\/?$/.test(pathname || "")
}

// Routes that keep their own chrome: the home, both admins and the event guide.
export function usesSiteChrome(pathname) {
  if (!pathname) return false
  if (pathname === "/") return false
  if (pathname.startsWith("/admin")) return false // also covers /admin-next
  if (isEventGuide(pathname)) return false
  return true
}

export function SiteShell({ children }) {
  const pathname = usePathname()

  if (!usesSiteChrome(pathname)) {
    return (
      <>
        <div className="min-h-[calc(var(--vh,1vh)*100)] pb-0">{children}</div>
        {/* Legacy footer, unchanged on the routes that are not on the new chrome (not on the guide). */}
        {!isEventGuide(pathname) && <Footer />}
      </>
    )
  }

  return (
    <div data-ws9 data-site-root>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="min-h-[calc(var(--vh,1vh)*100)] pb-0">{children}</main>
      <SiteFooter />
    </div>
  )
}
