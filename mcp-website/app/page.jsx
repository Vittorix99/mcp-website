import { HomeVariant } from "@/components/home/HomeVariant"
import { buildOrganizationJsonLd } from "@/lib/seo/jsonld"
import { getBaseUrlFromEnv } from "@/lib/seo/base-url"
import { getNextEvent } from "@/services/events"
import { getPublishedEpisodes } from "@/services/radio"
import { getEventPhotoAlbums } from "@/lib/event-photo-albums"
import { getSetting } from "@/services/admin/settings"
import { resolveHomeTheme } from "@/lib/home/resolveHomeTheme"

const baseUrl = getBaseUrlFromEnv()
export const metadata = {
  title: "Music Connecting People",
  description: "Experience the rhythm. Connect with the community.",
  alternates: baseUrl ? { canonical: `${baseUrl}/` } : undefined,
}

export default async function LandingPage() {
  const orgJsonLd = buildOrganizationJsonLd({
    siteName: "Music Connecting People",
    siteUrl: baseUrl,
  })

  let nextEvent = null
  try {
    const res = await getNextEvent()
    if (res?.success) nextEvent = res.events?.[0] ?? null
  } catch {}

  let radioEpisodes = []
  try {
    const res = await getPublishedEpisodes({ revalidate: 300 })
    if (res?.success) radioEpisodes = res.episodes
  } catch {}

  let variant = "mix"
  try {
    const themeRes = await Promise.race([
      getSetting("home_theme"),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("home_theme timeout")), 1500)
      ),
    ])
    variant = resolveHomeTheme(themeRes)
  } catch {
    // variant stays "mix"
  }

  let albums = []
  try {
    const albumsResult = await getEventPhotoAlbums()
    albums = albumsResult?.events ?? []
  } catch {}

  const latestEpisode = radioEpisodes.length
    ? [...radioEpisodes].sort((a, b) => (b.episodeNumber || 0) - (a.episodeNumber || 0))[0]
    : null

  return (
    <>
      {orgJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }}
        />
      )}
      <HomeVariant
        variant={variant}
        nextEvent={nextEvent}
        latestEpisode={latestEpisode}
        episodes={radioEpisodes}
        albums={albums}
      />
    </>
  )
}
