"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import Image from "next/image"
import { getImageUrls, getImageUrlsFromBucket } from "@/config/firebaseStorage"
import { routes } from "@/config/routes"

const PHOTO_COUNT = 2
const SHOWCASE_FOLDER = "foto/showcase"
const SHOWCASE_PROD_BUCKET =
  process.env.NEXT_PUBLIC_SHOWCASE_STORAGE_BUCKET || "mcp-website-2a1ad.firebasestorage.app"

const MANIFESTO_LINE =
  "Music Connecting People was born to find a safe, emotionally immersive, sonorously and visually stunning way of partying."
const MANIFESTO_SUB =
  "We believe that through music, it is possible to reconnect with our inner essence and share it in real life. Electronic music offers not only the best journey when celebrating but also a way of self-reconciliation and embracing new horizons."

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

export function Manifesto() {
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
        color: "var(--paper)",
      }}
    >
      <div style={{ maxWidth: "1200px", margin: "0 auto" }}>
        <h2
          className="h-d"
          style={{
            margin: "0 0 clamp(16px, 2.5vw, 24px)",
            fontSize: "clamp(24px, 3vw, 40px)",
            color: "var(--paper)",
            maxWidth: "40ch",
          }}
        >
          {MANIFESTO_LINE}
        </h2>

        <p
          style={{
            margin: "0 0 clamp(24px, 4vw, 40px)",
            maxWidth: "60ch",
            color: "var(--paper)",
            opacity: 0.8,
            lineHeight: 1.6,
          }}
        >
          {MANIFESTO_SUB}
        </p>

        {images.length > 0 && (
          <div
            style={{
              display: "flex",
              gap: "clamp(8px, 1.5vw, 16px)",
              marginBottom: "clamp(24px, 4vw, 40px)",
            }}
          >
            {images.map((src) => (
              <div
                key={src}
                style={{
                  position: "relative",
                  width: "clamp(72px, 10vw, 120px)",
                  aspectRatio: "1 / 1",
                  borderRadius: "8px",
                  overflow: "hidden",
                }}
              >
                <Image
                  src={src}
                  alt="MCP venue"
                  fill
                  sizes="120px"
                  style={{ objectFit: "cover" }}
                  unoptimized
                />
              </div>
            ))}
          </div>
        )}

        <Link href={routes.about} style={{ color: "var(--paper)" }}>
          Our story →
        </Link>
      </div>
    </section>
  )
}
