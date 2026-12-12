"use client"

import { forwardRef } from "react"

const VIDEO_SRC = "/videos/oneshot-home.mp4"
const POSTER_SRC = "/videos/oneshot-home-poster.jpg"

// Initial geometry matches the scroll math in HomeHeader at scrollY = 0
// (giant logo, vertically centred), so first paint never jumps.
const INITIAL_STYLE = {
  width: "min(90vw, 138.07svh)",
  top: "calc(50svh - min(90vw, 138.07svh) / 4.454 - 10px)",
}

/**
 * The single fixed logo mark. HomeHeader drives its width/top on scroll.
 * In Doel the logo is a window onto the opening video.
 */
export const HomeMark = forwardRef(function HomeMark(
  { variant = "mix", paused = false, videoRef },
  ref
) {
  return (
    <a ref={ref} href="#top" className="mark" aria-label="Music Connecting People" style={INITIAL_STYLE}>
      <span className="logo">
        {variant === "doel" &&
          (paused ? (
            <img src={POSTER_SRC} alt="" aria-hidden="true" />
          ) : (
            <video
              ref={videoRef}
              src={VIDEO_SRC}
              poster={POSTER_SRC}
              aria-hidden="true"
              muted
              loop
              playsInline
              autoPlay
              preload="auto"
            />
          ))}
      </span>
    </a>
  )
})
