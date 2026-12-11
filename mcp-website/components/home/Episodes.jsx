"use client"

import Image from "next/image"
import Link from "next/link"
import { routes } from "@/config/routes"
import { usePauseMotion } from "@/hooks/usePauseMotion"

export function Episodes({ albums }) {
  const { paused } = usePauseMotion()
  const items = Array.isArray(albums) ? albums.slice(0, 6) : []

  return (
    <section
      style={{
        padding: "clamp(64px, 10vw, 120px) var(--pad)",
        background: "var(--green)",
      }}
    >
      <style>{`
        .home-episode-card {
          transition: transform 0.3s ease;
        }

        .home-episodes-grid:not(.home-episodes-paused) .home-episode-card:hover {
          transform: rotate(-2deg) scale(1.03);
        }

        @media (prefers-reduced-motion: reduce) {
          .home-episode-card {
            transition: none;
          }
        }

        @media (min-width: 768px) {
          .home-episodes-grid {
            grid-template-columns: repeat(3, 1fr);
          }

          .home-episode-card:nth-child(3n + 2) {
            margin-top: clamp(24px, 4vw, 56px);
          }

          .home-episode-card:nth-child(3n + 3) {
            margin-top: clamp(12px, 2vw, 28px);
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
          Episodes
        </h2>

        <Link
          href={routes.events.allevents}
          style={{
            fontWeight: 700,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: "var(--paper)",
            textDecoration: "none",
          }}
        >
          All events →
        </Link>
      </div>

      {items.length > 0 && (
        <div
          className={`home-episodes-grid${paused ? " home-episodes-paused" : ""}`}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: "clamp(16px, 2.5vw, 32px)",
            maxWidth: "1200px",
            margin: "0 auto",
          }}
        >
          {items.map((album, i) => (
            <div key={album.slug || i} className="home-episode-card">
              <div
                style={{
                  position: "relative",
                  aspectRatio: "4 / 5",
                  overflow: "hidden",
                  background: "var(--paper)",
                }}
              >
                <Image
                  src={album.coverPhoto}
                  alt={album.title || ""}
                  fill
                  sizes="(max-width: 768px) 50vw, 33vw"
                  style={{ objectFit: "cover" }}
                  unoptimized
                />
              </div>

              <Link
                href={routes.events.foto.details(album.slug)}
                style={{
                  display: "inline-block",
                  marginTop: "12px",
                  fontWeight: 700,
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  color: "var(--paper)",
                  textDecoration: "none",
                }}
              >
                Photos →
              </Link>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
