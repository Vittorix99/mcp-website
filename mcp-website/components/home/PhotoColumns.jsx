"use client"

import { useEffect, useState } from "react"
import Image from "next/image"
import { getImageUrls, getImageUrlsFromBucket } from "@/config/firebaseStorage"

const PHOTO_COUNT = 4
const SHOWCASE_FOLDER = "foto/showcase"
const SHOWCASE_PROD_BUCKET =
  process.env.NEXT_PUBLIC_SHOWCASE_STORAGE_BUCKET || "mcp-website-2a1ad.firebasestorage.app"

// Per-column vertical offset, cycled by index, so columns read as a
// staggered arrangement rather than a uniform grid.
const COLUMN_OFFSETS = [
  "0px",
  "clamp(28px, 6vw, 64px)",
  "clamp(14px, 3vw, 32px)",
  "clamp(40px, 8vw, 88px)",
]

// Matches Reel's own DEFAULT_HEADING: HomeVariant renders <Reveal /> with no
// props for either variant, so without a default this section's headline
// was rendering blank in the Doel variant (`line` was undefined).
const DEFAULT_LINE = "Hear it happen"

function pickRandomImages(urls, count) {
  const shuffled = [...urls]
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const current = shuffled[i]
    shuffled[i] = shuffled[j]
    shuffled[j] = current
  }
  return shuffled.slice(0, count)
}

export function PhotoColumns({ line = DEFAULT_LINE }) {
  const [images, setImages] = useState([])

  useEffect(() => {
    let alive = true

    async function loadShowcaseImages() {
      try {
        let urls = await getImageUrls(SHOWCASE_FOLDER)
        if (urls.length === 0 && process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET !== SHOWCASE_PROD_BUCKET) {
          urls = await getImageUrlsFromBucket(SHOWCASE_FOLDER, SHOWCASE_PROD_BUCKET)
        }
        if (!alive) return
        setImages(pickRandomImages(urls.filter(Boolean), PHOTO_COUNT))
      } catch (error) {
        console.error("Error fetching showcase images:", error)
      }
    }

    loadShowcaseImages()
    return () => {
      alive = false
    }
  }, [])

  return (
    <section
      style={{
        padding: "clamp(64px, 10vw, 120px) var(--pad)",
        background: "var(--ink)",
      }}
    >
      <h2
        className="h-d"
        style={{
          margin: "0 0 clamp(24px, 4vw, 48px)",
          fontSize: "clamp(24px, 3vw, 40px)",
          color: "var(--paper)",
          maxWidth: "40ch",
        }}
      >
        {line}
      </h2>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
          gap: "clamp(8px, 1.5vw, 16px)",
          maxWidth: "1200px",
          margin: "0 auto",
        }}
      >
        {images.map((src, i) => (
          <div
            key={src}
            style={{
              position: "relative",
              aspectRatio: "4 / 5",
              overflow: "hidden",
              marginTop: COLUMN_OFFSETS[i % COLUMN_OFFSETS.length],
            }}
          >
            <Image
              src={src}
              alt="MCP venue"
              fill
              sizes="(max-width: 768px) 50vw, 25vw"
              style={{ objectFit: "cover" }}
              unoptimized
            />
          </div>
        ))}
      </div>
    </section>
  )
}
