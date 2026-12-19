// Radio: seasons and episodes (payloads and validation as in the current admin).
export function toDateInputValue(value) {
  if (!value) return ""
  if (typeof value === "string") {
    if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10)
    const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(value)
    if (m) return `${m[3]}-${m[2]}-${m[1]}`
    const t = new Date(value)
    return Number.isNaN(t.getTime()) ? "" : t.toISOString().slice(0, 10)
  }
  if (typeof value === "number") {
    const t = new Date(value)
    return Number.isNaN(t.getTime()) ? "" : t.toISOString().slice(0, 10)
  }
  if (typeof value === "object") {
    const t = typeof value.toDate === "function" ? value.toDate() : typeof (value.seconds ?? value._seconds) === "number" ? new Date((value.seconds ?? value._seconds) * 1000) : null
    return t && !Number.isNaN(t.getTime()) ? t.toISOString().slice(0, 10) : ""
  }
  return ""
}

export const MAX_VIDEOS = 3

export function validateSeason(f) {
  const errors = {}
  if (!String(f.name ?? "").trim()) errors.name = "Inserisci il nome"
  const year = Number.parseInt(f.year, 10)
  if (!Number.isInteger(year) || year < 1990 || year > 2100) errors.year = "Anno non valido"
  return errors
}

export function seasonPayload(f) {
  const out = { name: String(f.name).trim(), year: Number.parseInt(f.year, 10) }
  if (String(f.description ?? "").trim()) out.description = String(f.description).trim()
  return out
}

export function validateEpisode(f, { creating }) {
  const errors = {}
  if (creating && !/^https?:\/\/\S+$/i.test(String(f.soundcloudUrl ?? "").trim())) errors.soundcloudUrl = "Incolla il link di SoundCloud"
  if (!f.seasonId) errors.seasonId = "Scegli la stagione"
  const n = Number.parseInt(f.episodeNumber, 10)
  if (!Number.isInteger(n) || n < 1) errors.episodeNumber = "Numero non valido"
  return errors
}

// `videos`/`artwork` are upload entries { url, error }; only finished uploads are sent.
export function episodePayload(f, { creating, videos = [], artwork = null }) {
  const payload = {
    seasonId: f.seasonId,
    episodeNumber: Number.parseInt(f.episodeNumber, 10),
    description: String(f.description ?? "").trim() || null,
    videoUrls: videos.filter((v) => v.url && !v.error).map((v) => v.url),
    customArtworkUrl: artwork?.url && !artwork.error ? artwork.url : null,
  }
  if (f.recordedAt || creating) payload.recordedAt = f.recordedAt || null
  return creating ? { soundcloudUrl: String(f.soundcloudUrl).trim(), ...payload } : payload
}

export const isUploading = (videos, artwork) => videos.some((v) => v.progress < 100 && !v.error) || Boolean(artwork && artwork.progress < 100 && !artwork.error)

export function filterEpisodes(episodes, seasonId) {
  return seasonId === "all" ? episodes : episodes.filter((e) => e.seasonId === seasonId)
}
