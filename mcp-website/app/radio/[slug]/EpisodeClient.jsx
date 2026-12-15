"use client"

import { useState, useRef, useEffect } from "react"
import Link from "next/link"
import { Maximize2, Pause, Play, Volume2, VolumeX } from "lucide-react"
import { getEpisodeSlug } from "@/lib/utils/radio"

import "../radio.css"

function formatDuration(ms) {
  if (!ms) return null
  const total = Math.floor(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
  return `${m}:${String(s).padStart(2, "0")}`
}

function formatVideoTime(seconds) {
  if (!Number.isFinite(seconds)) return "0:00"
  const total = Math.max(0, Math.floor(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
  return `${m}:${String(s).padStart(2, "0")}`
}

function getYouTubeId(url) {
  if (!url) return null
  const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([a-zA-Z0-9_-]{11})/)
  return m ? m[1] : null
}

function PlayerIconButton({ label, onClick, children }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="radio-video-icon-button"
    >
      {children}
    </button>
  )
}

function ModernVideoPlayer({ src, poster, title }) {
  const videoRef = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [duration, setDuration] = useState(0)
  const [currentTime, setCurrentTime] = useState(0)
  const [hovering, setHovering] = useState(false)

  const progress = duration > 0 ? (currentTime / duration) * 100 : 0

  const togglePlay = () => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) {
      video.play().catch(() => {})
    } else {
      video.pause()
    }
  }

  const toggleMute = () => {
    const video = videoRef.current
    if (!video) return
    video.muted = !video.muted
    setMuted(video.muted)
  }

  const seek = (e) => {
    const video = videoRef.current
    if (!video || !duration) return
    const nextTime = (Number(e.target.value) / 100) * duration
    video.currentTime = nextTime
    setCurrentTime(nextTime)
  }

  const openFullscreen = () => {
    const wrapper = videoRef.current?.parentElement
    if (wrapper?.requestFullscreen) {
      wrapper.requestFullscreen().catch(() => {})
    }
  }

  return (
    <div
      className="radio-video-player"
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
    >
      <video
        ref={videoRef}
        src={src}
        preload="metadata"
        poster={poster || undefined}
        playsInline
        className="radio-video-media"
        onClick={togglePlay}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
      >
        <a href={src} target="_blank" rel="noreferrer">Watch Video</a>
      </video>

      <div className="radio-video-vignette" />

      {!playing && (
        <button type="button" className="radio-video-center-play" onClick={togglePlay} aria-label={`Play ${title}`}>
          <Play size={34} fill="currentColor" />
        </button>
      )}

      <div className={`radio-video-topline ${playing && !hovering ? "radio-video-topline-hidden" : ""}`}>
        <span>Video</span>
        <span>{title}</span>
      </div>

      <div className={`radio-video-controls ${playing && !hovering ? "radio-video-controls-quiet" : ""}`}>
        <div className="radio-video-progress-row">
          <span>{formatVideoTime(currentTime)}</span>
          <input
            type="range"
            min="0"
            max="100"
            step="0.1"
            value={progress}
            onChange={seek}
            className="radio-video-progress"
            style={{ "--progress": `${progress}%` }}
            aria-label="Video progress"
          />
          <span>{formatVideoTime(duration)}</span>
        </div>

        <div className="radio-video-actions">
          <PlayerIconButton label={playing ? "Pause video" : "Play video"} onClick={togglePlay}>
            {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
          </PlayerIconButton>
          <PlayerIconButton label={muted ? "Unmute video" : "Mute video"} onClick={toggleMute}>
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </PlayerIconButton>
          <PlayerIconButton label="Fullscreen video" onClick={openFullscreen}>
            <Maximize2 size={17} />
          </PlayerIconButton>
        </div>
      </div>
    </div>
  )
}

function EpisodeNav({ label, episode, align = "left" }) {
  if (!episode) return <div />
  return (
    <Link href={`/radio/${getEpisodeSlug(episode)}`} className={`rd-nav ${align === "right" ? "is-right" : ""}`}>
      <span className="rd-nav-label">{label}</span>
      <span className="rd-nav-title">{episode.title}</span>
      <span className="rd-nav-ep">Ep. {episode.episodeNumber}</span>
    </Link>
  )
}

export default function EpisodeClient({ episode, prevEpisode, nextEpisode }) {
  const [showPlayer, setShowPlayer] = useState(false)
  const playerRef = useRef(null)

  // The player band opens below the head: bring it into view (matters on phones).
  useEffect(() => {
    if (!showPlayer) return
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    playerRef.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" })
  }, [showPlayer])

  if (!episode) {
    return (
      <div data-ws9-reset className="rd-page">
        <section className="c-teal rd-top rd-missing">
          <p className="rd-msg">Episode not found</p>
          <Link href="/radio" className="btn">← Back to Radio</Link>
        </section>
      </div>
    )
  }

  const artworkUrl = episode.customArtworkUrl || episode.soundcloudArtworkUrl
  const scUrl = episode.soundcloudUrl
  const videoUrls = episode.videoUrls || []
  const genres = episode.genres || []
  const duration = formatDuration(episode.duration)

  const recordedDate = episode.recordedAt
    ? new Date(episode.recordedAt).toLocaleDateString("it-IT", { year: "numeric", month: "long", day: "numeric" })
    : null
  const publishedDate = episode.publishedAt
    ? new Date(episode.publishedAt).toLocaleDateString("it-IT", { year: "numeric", month: "long" })
    : null

  const facts = [
    ["Episode", `#${episode.episodeNumber}`],
    ["Duration", duration],
    ["Recorded", recordedDate],
    ["Published", publishedDate],
    ["Genre", genres.length > 0 ? genres.join(" · ") : null],
  ].filter(([, value]) => value)

  return (
    <div data-ws9-reset className="rd-page">
      <section className="c-teal rd-hero">
        <Link href="/radio" className="rd-back">← MCP Radio</Link>
        <div className="next rd-next">
          <div className="poster">
            {artworkUrl ? (
              <img src={artworkUrl} alt={episode.title} loading="eager" fetchPriority="high" />
            ) : (
              <span className="rd-poster-fallback" aria-hidden="true">MCP radio</span>
            )}
          </div>
          <div className="rd-main">
            {genres.length > 0 && (
              <div className="rd-tags">
                {genres.map((g) => (
                  <span key={g} className="tag">{g}</span>
                ))}
              </div>
            )}
            <h1 className="d title">{episode.title}</h1>
            {facts.length > 0 && (
              <div className="facts">
                {facts.map(([label, value]) => (
                  <div key={label}>
                    <span>{label}</span>
                    <b>{value}</b>
                  </div>
                ))}
              </div>
            )}
            <div className="actions">
              {!showPlayer ? (
                <button type="button" className="btn fill" aria-expanded="false" onClick={() => setShowPlayer(true)}>
                  <span aria-hidden="true">▶</span> Play Episode
                </button>
              ) : (
                <button type="button" className="btn" aria-expanded="true" onClick={() => setShowPlayer(false)}>
                  <span aria-hidden="true">✕</span> Close Player
                </button>
              )}
              <a className="btn" href={scUrl} target="_blank" rel="noreferrer">
                Open on SoundCloud ↗
              </a>
            </div>
          </div>
        </div>
      </section>

      {showPlayer && (
        <section className="c-ink rd-player" ref={playerRef} aria-label="Episode player">
          <iframe
            title={`${episode.title} player`}
            width="100%"
            height="166"
            scrolling="no"
            frameBorder="no"
            allow="autoplay"
            src={`https://w.soundcloud.com/player/?url=${encodeURIComponent(scUrl)}&color=%23E07800&auto_play=true&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false`}
          />
        </section>
      )}

      {(episode.description || videoUrls.length > 0) && (
        <section className="c-paper rd-body">
          {episode.description && (
            <div className="rd-block">
              <h2 className="rd-label">About</h2>
              <p className="rd-note">{episode.description}</p>
            </div>
          )}

          {videoUrls.length > 0 && (
            <div className="rd-block">
              <h2 className="rd-label">Video</h2>
              <div className="rd-videos">
                {videoUrls.map((url, i) => {
                  const ytId = getYouTubeId(url)
                  return (
                    <div key={i} className="radio-video-frame">
                      {ytId ? (
                        <div className="radio-video-youtube">
                          <iframe
                            src={`https://www.youtube.com/embed/${ytId}?rel=0&color=white`}
                            title={`Video ${i + 1}`}
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                            allowFullScreen
                          />
                        </div>
                      ) : (
                        <ModernVideoPlayer
                          src={url}
                          poster={artworkUrl || undefined}
                          title={`${episode.title} · video ${i + 1}`}
                        />
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {(prevEpisode || nextEpisode) && (
        <section className="c-green rd-more-eps">
          <h2 className="rd-label">More episodes</h2>
          <div className="rd-navs">
            <EpisodeNav label="← Previous" episode={prevEpisode} align="left" />
            <EpisodeNav label="Next →" episode={nextEpisode} align="right" />
          </div>
        </section>
      )}
    </div>
  )
}
