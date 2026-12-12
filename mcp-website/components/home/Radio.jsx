"use client"

import Link from "next/link"
import { usePauseMotion } from "@/hooks/usePauseMotion"
import { getEpisodeSlug } from "@/lib/utils/radio"

const SOUNDCLOUD_URL = "https://soundcloud.com/music_connectingpeople"

// Latest three episodes. Hidden entirely when there are none.
export function Radio({ episodes = [] }) {
  const { paused } = usePauseMotion()
  const items = [...episodes].sort((a, b) => (b.episodeNumber || 0) - (a.episodeNumber || 0)).slice(0, 3)
  if (items.length === 0) return null

  return (
    <section className="c-teal" id="radio">
      <div className="head">
        <h2 className="d">MCP radio</h2>
        <a className="btn" href={SOUNDCLOUD_URL} target="_blank" rel="noreferrer">
          All on SoundCloud ↗
        </a>
      </div>
      <div className={`wave${paused ? " is-paused" : ""}`} aria-hidden="true" />
      <div className="mixes">
        {items.map((episode, i) => {
          const artwork = episode.customArtworkUrl || episode.soundcloudArtworkUrl
          const href = `/radio/${getEpisodeSlug(episode)}`
          return (
            <article key={episode.id || i} className="mix">
              <div className="ph">
                {artwork && <img src={artwork} alt="" loading="lazy" />}
                <Link className="play" href={href} aria-label={`Listen to ${episode.title}`}>
                  ▶
                </Link>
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
