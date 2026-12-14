"use client"

import { useState } from "react"
import Link from "next/link"
import { routes } from "@/config/routes"
import { usePauseMotion } from "@/hooks/usePauseMotion"
import { getEpisodeSlug } from "@/lib/utils/radio"

const SOUNDCLOUD_URL = "https://soundcloud.com/music_connectingpeople"

// Same SoundCloud embed as the RadioCard on /radio, started on click.
function embedSrc(url) {
  return `https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}&color=%23E07800&auto_play=true&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=true`
}

// Latest three episodes. Hidden entirely when there are none.
export function Radio({ episodes = [] }) {
  const { paused } = usePauseMotion()
  const [playingKey, setPlayingKey] = useState(null)
  const items = [...episodes].sort((a, b) => (b.episodeNumber || 0) - (a.episodeNumber || 0)).slice(0, 3)
  if (items.length === 0) return null

  return (
    <section className="c-teal" id="radio">
      <div className="head">
        <h2 className="d">MCP radio</h2>
        <div className="actions">
          <Link className="btn" href={routes.radio}>
            All episodes →
          </Link>
          <a className="btn" href={SOUNDCLOUD_URL} target="_blank" rel="noreferrer">
            All on SoundCloud ↗
          </a>
        </div>
      </div>
      <div className={`wave${paused ? " is-paused" : ""}`} aria-hidden="true" />
      <div className="mixes">
        {items.map((episode, i) => {
          const key = episode.id || i
          const artwork = episode.customArtworkUrl || episode.soundcloudArtworkUrl
          const href = `/radio/${getEpisodeSlug(episode)}`
          const playing = playingKey === key
          return (
            <article key={key} className="mix">
              <div className="ph">
                {artwork && <img src={artwork} alt="" loading="lazy" />}
                {playing && (
                  <iframe
                    className="embed"
                    title={`${episode.title} player`}
                    allow="autoplay"
                    src={embedSrc(episode.soundcloudUrl)}
                  />
                )}
                {episode.soundcloudUrl ? (
                  <button
                    type="button"
                    className={`play${playing ? " on" : ""}`}
                    aria-label={`Play ${episode.title}`}
                    aria-pressed={playing}
                    onClick={() => setPlayingKey(playing ? null : key)}
                  >
                    <span aria-hidden="true">{playing ? "■" : "▶"}</span>
                  </button>
                ) : (
                  <Link className="play" href={href} aria-label={`Listen to ${episode.title}`}>
                    <span aria-hidden="true">▶</span>
                  </Link>
                )}
              </div>
              <p>
                <Link href={href}>{episode.title}</Link>
              </p>
            </article>
          )
        })}
      </div>
    </section>
  )
}
