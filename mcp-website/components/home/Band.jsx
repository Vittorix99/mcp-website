"use client"

import { usePauseMotion } from "@/hooks/usePauseMotion"

const BAND_TEXT = "Music connecting people ✳ Since 2022 ✳ Events ✳ Radio ✳ Community ✳ "

export function Band() {
  const { paused } = usePauseMotion()

  return (
    <div className={`marquee c-orange${paused ? " is-paused" : ""}`} aria-hidden="true">
      <div className="track d">
        {BAND_TEXT}
        {BAND_TEXT}
      </div>
    </div>
  )
}
