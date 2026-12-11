"use client"

import { usePauseMotion } from "@/hooks/usePauseMotion"

const BAND_TEXT = "Music connecting people ✳ Since 2022 ✳ Events ✳ Radio ✳ Community"

export function Band() {
  const { paused } = usePauseMotion()

  const textStyle = {
    display: "inline-block",
    flexShrink: 0,
    padding: "0 clamp(16px, 3vw, 40px)",
    fontSize: "clamp(32px, 6vw, 96px)",
    textTransform: "uppercase",
    color: "var(--ink)",
    whiteSpace: "nowrap",
  }

  return (
    <section
      style={{
        overflow: "hidden",
        background: "var(--orange)",
        padding: "clamp(16px, 3vw, 32px) 0",
      }}
    >
      <style>{`
        @keyframes home-band-marquee {
          from { transform: translateX(0); }
          to { transform: translateX(-50%); }
        }

        .home-band-track {
          animation: home-band-marquee 38s linear infinite;
        }

        .home-band-track:hover {
          animation-play-state: paused;
        }

        @media (prefers-reduced-motion: reduce) {
          .home-band-track {
            animation-play-state: paused;
          }
        }
      `}</style>

      <div
        className="home-band-track"
        style={{
          display: "flex",
          width: "max-content",
          ...(paused ? { animationPlayState: "paused" } : {}),
        }}
      >
        <span className="h-d" style={textStyle}>
          {BAND_TEXT}
        </span>
        <span className="h-d" style={textStyle} aria-hidden="true">
          {BAND_TEXT}
        </span>
      </div>
    </section>
  )
}
