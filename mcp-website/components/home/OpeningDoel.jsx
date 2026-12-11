"use client"

import { HomeMark } from "./HomeMark"

const DEFAULT_TAGLINE = "A safe, emotionally immersive way of partying."

export function OpeningDoel({ tagline = DEFAULT_TAGLINE }) {
  return (
    <section
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "clamp(16px, 3vw, 32px)",
        height: "100svh",
        minHeight: "560px",
        padding: "var(--pad)",
        background: "var(--ink)",
        overflow: "hidden",
        textAlign: "center",
      }}
    >
      <div
        style={{
          position: "relative",
          zIndex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "clamp(16px, 3vw, 32px)",
        }}
      >
        <HomeMark variant="doel" shrunk={false} />
        <p
          className="h-d"
          style={{
            margin: 0,
            fontSize: "clamp(18px, 2.4vw, 28px)",
            maxWidth: "40ch",
            color: "var(--paper)",
          }}
        >
          {tagline}
        </p>
        <a href="#next" style={{ color: "inherit", fontWeight: 700 }}>
          Next event ↓
        </a>
      </div>
    </section>
  )
}
