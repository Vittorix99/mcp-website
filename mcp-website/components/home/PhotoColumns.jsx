"use client"

import { useShowcaseImages } from "./useShowcaseImages"

const DEFAULT_LINE = "Day and night, indoors and outside."

function Photo({ src }) {
  return (
    <figure>
      <img src={src} alt="An MCP party" loading="lazy" />
    </figure>
  )
}

// DOM order matches the mockup (two photos, the line, two photos): the
// grid placement in home-tokens.css relies on it.
export function PhotoColumns({ line = DEFAULT_LINE }) {
  const { status, images } = useShowcaseImages(4, 0)

  // Photos only: hidden until they are known, and for good if there are none.
  if (status !== "ready") return null

  return (
    <div className="cols">
      <Photo src={images[0]} />
      <Photo src={images[1]} />
      <p className="line">{line}</p>
      <Photo src={images[2]} />
      <Photo src={images[3]} />
    </div>
  )
}
