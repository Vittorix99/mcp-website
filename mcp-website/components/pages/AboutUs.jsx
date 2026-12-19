"use client"

import { useEffect, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { usePauseMotion } from "@/hooks/usePauseMotion"
import { routes } from "@/config/routes"
import { getImageUrls, getImageUrlsFromBucket } from "@/config/firebaseStorage"

const TICKER_ITEMS = ["Music Connecting People", "Palermo", "Electronic", "Underground", "Community", "Since 2022"]

const PHOTOS = [
  { label: "Club atmosphere" },
  { label: "DJ set · dancefloor" },
  { label: "Crowd · connection" },
  { label: "Light show" },
  { label: "Night ritual" },
]
const SHOWCASE_FOLDER = "foto/showcase"
const SHOWCASE_PROD_BUCKET =
  process.env.NEXT_PUBLIC_SHOWCASE_STORAGE_BUCKET || "mcp-website-2a1ad.firebasestorage.app"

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

export function AboutUs() {
  const [showcaseImages, setShowcaseImages] = useState([])
  const { paused } = usePauseMotion()

  useEffect(() => {
    let alive = true

    async function loadShowcaseImages() {
      try {
        let urls = await getImageUrls(SHOWCASE_FOLDER)
        if (urls.length === 0 && process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET !== SHOWCASE_PROD_BUCKET) {
          urls = await getImageUrlsFromBucket(SHOWCASE_FOLDER, SHOWCASE_PROD_BUCKET)
        }
        if (!alive) return
        setShowcaseImages(pickRandomImages(urls.filter(Boolean), PHOTOS.length))
      } catch (error) {
        console.error("Error fetching showcase images:", error)
      }
    }

    loadShowcaseImages()
    return () => {
      alive = false
    }
  }, [])

  const tickerText = `${TICKER_ITEMS.join(" ✳ ")} ✳ `

  return (
    <div data-ws9-reset className="ab-page" id="about-anchor">
      <section className="c-ink ab-hero">
        <p className="ab-label">Our Philosophy</p>
        <h1 className="d">Where music becomes connection</h1>
        <div className="ab-sub">
          <p>
            Music Connecting People was born to find a safe, emotionally immersive, sonorously and visually stunning
            way of partying.
          </p>
        </div>
      </section>

      <section className={`c-orange ab-marquee${paused ? " is-paused" : ""}`}
        aria-hidden="true"
      >
        <div className="track d">
          {tickerText}
          {tickerText}
        </div>
      </section>

      <section className="c-paper ab-story">
        <p className="ab-lead">
          We believe that through music, it is possible to reconnect with our inner essence and share it in real life.
          Electronic music offers not only the best journey when celebrating but also a way of self-reconciliation and
          embracing new horizons.
        </p>
        <blockquote className="ab-quote">
          <p>&ldquo;We are drawn toward the future, while finding a guide in the past, lost in the present.&rdquo;</p>
        </blockquote>
        <span className="ab-pattern" aria-hidden="true" />

        {showcaseImages.length > 0 && (
          <div className="ab-photos">
            {PHOTOS.map((p, i) => {
              const src = showcaseImages[i]
              if (!src) return null
              return (
                <figure key={p.label}>
                  <div className="ph">
                    <Image
                      src={src}
                      alt={p.label}
                      fill
                      sizes={i === 0 ? "(max-width: 860px) 100vw, 60vw" : "(max-width: 860px) 100vw, 40vw"}
                      style={{ objectFit: "cover" }}
                      priority={i === 0}
                      unoptimized
                    />
                  </div>
                  <figcaption>{p.label}</figcaption>
                </figure>
              )
            })}
          </div>
        )}
      </section>

      <section className="c-green ab-cta">
        <h2 className="d">See you on the dancefloor</h2>
        <Link className="btn" href={routes.events.allevents}>
          Upcoming events →
        </Link>
      </section>
    </div>
  )
}
