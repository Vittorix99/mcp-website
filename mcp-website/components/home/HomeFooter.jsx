"use client"

import Link from "next/link"
import { legalInfo, socialLinks, iubendaLinks } from "@/config/legal-info"
import { routes } from "@/config/routes"
import { usePauseMotion } from "@/hooks/usePauseMotion"

export function HomeFooter({ extra = null }) {
  const { paused, toggle } = usePauseMotion()

  return (
    <footer className="home-footer" data-ws9-reset>
      {extra}
      <span className="logo" role="img" aria-label="Music Connecting People" />
      <div className="links">
        <a href={socialLinks.instagram} target="_blank" rel="noreferrer">
          Instagram ↗
        </a>
        <a href={socialLinks.youtube} target="_blank" rel="noreferrer">
          YouTube ↗
        </a>
        <a href="https://soundcloud.com/music_connectingpeople" target="_blank" rel="noreferrer">
          SoundCloud ↗
        </a>
        <Link href={routes.contact}>Contact</Link>
        <a href={iubendaLinks.privacyPolicy} target="_blank" rel="noreferrer">
          Privacy
        </a>
        <a href={iubendaLinks.cookiePolicy} target="_blank" rel="noreferrer">
          Cookie
        </a>
      </div>
      <div className="legal">
        <p>
          © {new Date().getFullYear()} {legalInfo.name} · {legalInfo.address} · P.IVA / CF {legalInfo.vat}
        </p>
        <button type="button" className="btn" aria-pressed={paused} onClick={toggle}>
          {paused ? "Resume motion" : "Pause motion"}
        </button>
      </div>
    </footer>
  )
}
