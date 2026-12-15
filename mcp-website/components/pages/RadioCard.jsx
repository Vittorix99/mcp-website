"use client"

import { useState } from "react"
import Link from "next/link"
import { getEpisodeSlug } from "@/lib/utils/radio"

// Same SoundCloud embed as before, started on click inside the card's artwork frame.
function embedSrc(url) {
  return `https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}&color=%23E07800&auto_play=true&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=true`
}

// WS9 mix card (same markup and classes as the home Radio block). Needs a [data-ws9] ancestor.
export function RadioCard({ episode }) {
  const [playing, setPlaying] = useState(false)

  const scUrl = episode.soundcloudUrl
  const artwork = episode.customArtworkUrl || episode.soundcloudArtworkUrl
  const href = episode.id ? `/radio/${getEpisodeSlug(episode)}` : null

  return (
    <article className="mix">
      <div className="ph">
        {artwork && <img src={artwork} alt="" loading="lazy" />}
        {playing && scUrl && (
          <iframe
            className="embed"
            title={`${episode.title} player`}
            allow="autoplay"
            src={embedSrc(scUrl)}
          />
        )}
        {scUrl ? (
          <button
            type="button"
            className={`play${playing ? " on" : ""}`}
            aria-label={playing ? `Close ${episode.title} player` : `Play ${episode.title}`}
            aria-pressed={playing}
            onClick={() => setPlaying(!playing)}
          >
            <span aria-hidden="true">{playing ? "■" : "▶"}</span>
          </button>
        ) : (
          href && (
            <Link className="play" href={href} aria-label={`Listen to ${episode.title}`}>
              <span aria-hidden="true">▶</span>
            </Link>
          )
        )}
      </div>
      <p>{href ? <Link href={href}>{episode.title}</Link> : episode.title}</p>
      {episode.description && <span className="rd-desc">{episode.description}</span>}
    </article>
  )
}
