"use client"

import { useState, useMemo, useEffect } from "react"
import Link from "next/link"
import { RadioCard } from "@/components/pages/RadioCard"
import { usePauseMotion } from "@/hooks/usePauseMotion"
import { getPublishedEpisodes, getRadioSeasons } from "@/services/radio"

import "./radio.css"

const SOUNDCLOUD_URL = "https://soundcloud.com/music_connectingpeople"

export default function RadioClient({ initialEpisodes = [], initialSeasons = [] }) {
  const { paused } = usePauseMotion()
  const [episodes, setEpisodes] = useState(initialEpisodes)
  const [seasons, setSeasons] = useState(initialSeasons)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [playingKey, setPlayingKey] = useState(null)

  useEffect(() => {
    if (initialEpisodes.length > 0) return
    let cancelled = false
    setLoading(true)
    ;(async () => {
      try {
        const [epRes, seRes] = await Promise.all([getPublishedEpisodes(), getRadioSeasons()])
        if (cancelled) return
        if (epRes.success) setEpisodes(epRes.episodes)
        if (seRes.success) setSeasons(seRes.seasons)
        setError(null)
      } catch {
        if (!cancelled) setError("Unable to load episodes.")
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [initialEpisodes.length])

  // Group episodes by season, sorted by episodeNumber desc
  const seasonedGroups = useMemo(() => {
    const sorted = [...episodes].sort((a, b) => (b.episodeNumber || 0) - (a.episodeNumber || 0))
    if (seasons.length === 0) return [{ season: null, episodes: sorted }]

    const seasonMap = new Map(seasons.map(s => [s.id, s]))
    const groups = new Map()

    for (const ep of sorted) {
      const sid = ep.seasonId || "__none__"
      if (!groups.has(sid)) groups.set(sid, [])
      groups.get(sid).push(ep)
    }

    // Sort season groups by year desc, then by name
    const result = []
    for (const [sid, eps] of groups) {
      const season = seasonMap.get(sid) || null
      result.push({ season, episodes: eps })
    }
    result.sort((a, b) => {
      const ya = a.season?.year || 0
      const yb = b.season?.year || 0
      return yb - ya
    })
    return result
  }, [episodes, seasons])

  const totalEpisodes = episodes.length

  return (
    <div data-ws9-reset className="rd-page">
      <section className="c-teal rd-top">
        <Link href="/" className="back">← Home</Link>

        <div className="head">
          <div>
            <h1 className="d pg-title">MCP radio</h1>
            <p className="rd-count">
              {totalEpisodes > 0 ? `${totalEpisodes} episode${totalEpisodes !== 1 ? "s" : ""} · available on SoundCloud` : "Available on SoundCloud"}
            </p>
          </div>
          <div className="actions">
            <a className="btn" href={SOUNDCLOUD_URL} target="_blank" rel="noreferrer">
              SoundCloud ↗
            </a>
          </div>
        </div>
        <div className={`wave${paused ? " is-paused" : ""}`} aria-hidden="true" />

        {loading && <p className="rd-msg" role="status">Loading…</p>}
        {error && <p className="rd-msg rd-error" role="alert">{error}</p>}
        {!loading && !error && totalEpisodes === 0 && (
          <p className="rd-msg">No episodes available yet.</p>
        )}

        {seasonedGroups.map(({ season, episodes: eps }, gi) => (
          eps.length > 0 && (
            <div key={season?.id || gi} className="rd-group">
              {season && (
                <div className="rd-season">
                  <div>
                    <p className="rd-kicker">Season · {season.year}</p>
                    <h2 className="d">{season.name}</h2>
                    {season.description && <p className="rd-season-desc">{season.description}</p>}
                  </div>
                  <span className="rd-eps">{eps.length} ep.</span>
                </div>
              )}
              <div className="mixes">
                {eps.map((ep, i) => {
                  const key = ep.id || `${gi}-${i}`
                  return (
                    <RadioCard
                      key={key}
                      episode={ep}
                      playing={playingKey === key}
                      onToggle={() => setPlayingKey(playingKey === key ? null : key)}
                    />
                  )
                })}
              </div>
            </div>
          )
        ))}

        <div className="rd-more">
          <a className="btn" href={SOUNDCLOUD_URL} target="_blank" rel="noreferrer">
            Explore on SoundCloud ↗
          </a>
        </div>
      </section>
    </div>
  )
}
