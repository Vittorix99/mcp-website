import { getNextEvent } from "@/services/events"
import { getPublishedEpisodes } from "@/services/radio"
import { getEventPhotoAlbums } from "@/lib/event-photo-albums"
import { getSetting } from "@/services/admin/settings"
import { resolveHomeTheme } from "@/lib/home/resolveHomeTheme"
import { HomeVariant } from "@/components/home/HomeVariant"
import { PreviewFrame } from "./PreviewFrame"

export const metadata = {
  robots: { index: false, follow: false },
}

export default async function HomePreviewPage({ searchParams }) {
  const resolvedSearchParams = await searchParams
  const rawVariantParam = resolvedSearchParams?.variant
  const variant = resolveHomeTheme({ success: true, data: { value: rawVariantParam } })

  // True when the raw query param was missing or invalid and we silently
  // fell back to the default (mix) — not when the caller explicitly asked
  // for a recognized variant.
  const rawNormalized = String(rawVariantParam ?? "").trim().toLowerCase()
  const isFallback = rawNormalized !== variant

  let nextEvent = null
  try {
    const res = await getNextEvent()
    if (res?.success) nextEvent = res.events?.[0] ?? null
  } catch {}

  let episodes = []
  try {
    const res = await getPublishedEpisodes({ revalidate: 300 })
    if (res?.success) episodes = res.episodes ?? []
  } catch {}

  const sortedEpisodes = [...episodes].sort(
    (a, b) => (b.episodeNumber || 0) - (a.episodeNumber || 0)
  )
  const latestEpisode = sortedEpisodes[0] ?? null

  let albums = []
  try {
    const albumsResult = await getEventPhotoAlbums()
    albums = albumsResult?.events ?? []
  } catch {}

  let activeVariant = "mix"
  try {
    const homeThemeRaw = await getSetting("home_theme")
    activeVariant = resolveHomeTheme(homeThemeRaw)
  } catch {}

  const isActive = variant === activeVariant

  return (
    <div data-admin-home-preview>
      <PreviewFrame variant={variant} isActive={isActive} isFallback={isFallback}>
        <HomeVariant
          variant={variant}
          nextEvent={nextEvent}
          latestEpisode={latestEpisode}
          episodes={episodes}
          albums={albums}
        />
      </PreviewFrame>
    </div>
  )
}
