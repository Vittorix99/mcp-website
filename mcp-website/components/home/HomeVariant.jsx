import dynamic from "next/dynamic"

import { HomeHeader } from "./HomeHeader"
import { NextEvent } from "./NextEvent"
import { Manifesto } from "./Manifesto"
import { Band } from "./Band"
import { Episodes } from "./Episodes"
import { Radio } from "./Radio"
import { Gallery } from "./Gallery"
import { Join } from "./Join"
import { Contact } from "./Contact"
import { HomeFooter } from "./HomeFooter"
import "./home-tokens.css"

const OpeningMix = dynamic(() =>
  import("./OpeningMix").then((mod) => mod.OpeningMix),
)
const OpeningDoel = dynamic(() =>
  import("./OpeningDoel").then((mod) => mod.OpeningDoel),
)
const Reel = dynamic(() => import("./Reel").then((mod) => mod.Reel))
const PhotoColumns = dynamic(() =>
  import("./PhotoColumns").then((mod) => mod.PhotoColumns),
)

export function HomeVariant({ variant, nextEvent, latestEpisode, episodes, albums }) {
  const Opening = variant === "mix" ? OpeningMix : OpeningDoel
  const Reveal = variant === "mix" ? Reel : PhotoColumns

  return (
    <div data-home-root data-ws9 data-ws9-reset data-home-variant={variant}>
      <HomeHeader variant={variant} />
      <main>
        <Opening />
        <NextEvent event={nextEvent} latestEpisode={latestEpisode} />
        <Reveal />
        <Manifesto />
        <Band />
        <Episodes albums={albums.slice(0, 6)} />
        <Radio episodes={episodes} />
        <Gallery />
        <Join />
        <Contact />
        <HomeFooter />
      </main>
    </div>
  )
}
