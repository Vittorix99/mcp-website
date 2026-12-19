"use client"

import { usePathname } from "next/navigation"
import { HomeFooter } from "@/components/home/HomeFooter"
import { NewsletterForm } from "./NewsletterForm"

/** HomeFooter plus a compact newsletter row on every route but "/" (the home has it in Join). */
export function SiteFooter() {
  const pathname = usePathname()
  const extra =
    pathname === "/" ? null : (
      <div className="news-row">
        <h2 className="d">Newsletter</h2>
        <div>
          <NewsletterForm id="footer-email" />
        </div>
      </div>
    )
  return <HomeFooter extra={extra} />
}
