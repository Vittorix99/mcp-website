"use client"

import Link from "next/link"
import { RadioCard } from "@/components/pages/RadioCard"
import { routes } from "@/config/routes"
import { usePauseMotion } from "@/hooks/usePauseMotion"

// Decorative equalizer-bar mask, tiled horizontally and animated via
// mask-position to suggest a scrolling waveform. Purely visual.
const WAVEFORM_MASK =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='64' height='32' viewBox='0 0 64 32'%3E%3Crect x='0' y='12' width='4' height='8'/%3E%3Crect x='8' y='4' width='4' height='24'/%3E%3Crect x='16' y='16' width='4' height='4'/%3E%3Crect x='24' y='8' width='4' height='16'/%3E%3Crect x='32' y='2' width='4' height='28'/%3E%3Crect x='40' y='10' width='4' height='12'/%3E%3Crect x='48' y='6' width='4' height='20'/%3E%3Crect x='56' y='13' width='4' height='6'/%3E%3C/svg%3E\")"

export function Radio({ episodes = [] }) {
  const { paused } = usePauseMotion()

  const displayEpisodes = [...episodes]
    .sort((a, b) => (b.episodeNumber || 0) - (a.episodeNumber || 0))
    .slice(0, 6)

  return (
    <section
      style={{
        padding: "clamp(64px, 10vw, 120px) var(--pad)",
        background: "var(--teal)",
        color: "var(--paper)",
      }}
    >
      <style>{`
        @keyframes home-radio-waveform {
          from { mask-position: 0 0; -webkit-mask-position: 0 0; }
          to { mask-position: -64px 0; -webkit-mask-position: -64px 0; }
        }

        .home-radio-waveform {
          animation: home-radio-waveform 6s linear infinite;
        }

        @media (prefers-reduced-motion: reduce) {
          .home-radio-waveform {
            animation-play-state: paused;
          }
        }
      `}</style>

      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: "16px",
          flexWrap: "wrap",
          margin: "0 0 clamp(24px, 4vw, 48px)",
          maxWidth: "1200px",
          marginLeft: "auto",
          marginRight: "auto",
        }}
      >
        <h2
          className="h-d"
          style={{
            margin: 0,
            fontSize: "clamp(28px, 4vw, 56px)",
            textTransform: "uppercase",
            color: "var(--paper)",
          }}
        >
          Radio
        </h2>

        <a
          href="https://soundcloud.com/music_connectingpeople"
          target="_blank"
          rel="noreferrer"
          style={{
            fontWeight: 700,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: "var(--paper)",
            textDecoration: "none",
          }}
        >
          All on SoundCloud ↗
        </a>
      </div>

      <div
        aria-hidden="true"
        className="home-radio-waveform"
        style={{
          width: "100%",
          maxWidth: "1200px",
          height: "32px",
          margin: "0 auto clamp(24px, 4vw, 48px)",
          background: "var(--paper)",
          maskImage: WAVEFORM_MASK,
          WebkitMaskImage: WAVEFORM_MASK,
          maskRepeat: "repeat-x",
          WebkitMaskRepeat: "repeat-x",
          maskSize: "64px 32px",
          WebkitMaskSize: "64px 32px",
          opacity: 0.6,
          ...(paused ? { animationPlayState: "paused" } : {}),
        }}
      />

      {displayEpisodes.length > 0 && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: "clamp(16px, 2.5vw, 32px)",
            maxWidth: "1200px",
            margin: "0 auto",
          }}
        >
          {displayEpisodes.map((ep, i) => (
            <RadioCard key={ep.id || i} episode={ep} index={i} />
          ))}
        </div>
      )}

      {episodes.length > 6 && (
        <div
          style={{
            maxWidth: "1200px",
            margin: "clamp(24px, 4vw, 48px) auto 0",
          }}
        >
          <Link
            href={routes.radio}
            style={{
              fontWeight: 700,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "var(--paper)",
              textDecoration: "none",
            }}
          >
            View All Episodes →
          </Link>
        </div>
      )}
    </section>
  )
}
