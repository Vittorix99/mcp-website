"use client"

import Image from "next/image"
import Link from "next/link"
import { legalInfo, socialLinks, iubendaLinks } from "@/config/legal-info"
import { routes } from "@/config/routes"
import { usePauseMotion } from "@/hooks/usePauseMotion"

const linkStyle = {
  fontSize: "12px",
  fontWeight: 700,
  letterSpacing: "0.12em",
  textTransform: "uppercase",
  color: "var(--paper)",
  textDecoration: "none",
  opacity: 0.75,
}

const labelStyle = {
  fontSize: "11px",
  fontWeight: 700,
  letterSpacing: "0.3em",
  textTransform: "uppercase",
  color: "var(--paper)",
  opacity: 0.55,
  display: "block",
  marginBottom: "16px",
}

export function HomeFooter() {
  const { paused, toggle } = usePauseMotion()

  return (
    <footer
      style={{
        background: "var(--ink)",
        color: "var(--paper)",
        padding: "clamp(48px, 8vw, 96px) var(--pad) clamp(24px, 4vw, 40px)",
      }}
    >
      <div style={{ maxWidth: "1360px", margin: "0 auto" }}>
        <Image
          src="/logo-full-white.png"
          alt="MCP"
          width={960}
          height={276}
          style={{ width: "100%", maxWidth: "640px", height: "auto", display: "block", marginBottom: "clamp(32px, 6vw, 64px)" }}
        />

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
            gap: "clamp(32px, 5vw, 56px)",
            marginBottom: "clamp(32px, 6vw, 64px)",
          }}
        >
          <div>
            <span style={labelStyle}>Follow</span>
            <div style={{ display: "flex", gap: "16px", flexWrap: "wrap" }}>
              <a href={socialLinks.instagram} target="_blank" rel="noreferrer" style={linkStyle}>
                Instagram ↗
              </a>
              <a href={socialLinks.youtube} target="_blank" rel="noreferrer" style={linkStyle}>
                YouTube ↗
              </a>
            </div>
          </div>

          <div>
            <span style={labelStyle}>Get in touch</span>
            <Link href={routes.contact} style={linkStyle}>
              Contact
            </Link>
          </div>

          <div>
            <span style={labelStyle}>Legal</span>
            <p style={{ margin: 0, fontSize: "12px", lineHeight: 1.75, color: "var(--paper)", opacity: 0.75 }}>
              {legalInfo.name}
              <br />
              {legalInfo.address}
              <br />
              <br />
              P.IVA / CF: {legalInfo.vat}
              <br />
              <br />
              <a href={iubendaLinks.privacyPolicy} target="_blank" rel="noreferrer" style={{ ...linkStyle, display: "block", marginBottom: "6px" }}>
                Privacy Policy
              </a>
              <a href={iubendaLinks.cookiePolicy} target="_blank" rel="noreferrer" style={{ ...linkStyle, display: "block" }}>
                Cookie Policy
              </a>
            </p>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "16px",
            paddingTop: "24px",
            borderTop: "1px solid rgba(242,236,223,0.15)",
          }}
        >
          <p style={{ margin: 0, fontSize: "11px", letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--paper)", opacity: 0.5 }}>
            © {new Date().getFullYear()} {legalInfo.name}
          </p>
          <button
            type="button"
            aria-pressed={paused}
            onClick={toggle}
            style={{
              padding: "10px 16px",
              background: "transparent",
              border: "1px solid rgba(242,236,223,0.4)",
              color: "var(--paper)",
              fontSize: "11px",
              fontWeight: 700,
              letterSpacing: "0.12em",
              textTransform: "uppercase",
              cursor: "pointer",
            }}
          >
            {paused ? "Resume motion" : "Pause motion"}
          </button>
        </div>
      </div>
    </footer>
  )
}
