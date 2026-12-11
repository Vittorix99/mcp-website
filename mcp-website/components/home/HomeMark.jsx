"use client"

import { usePauseMotion } from "@/hooks/usePauseMotion"

const MASK_URL = "url(/bimi-logo.svg)"
const MASK_ASPECT_RATIO = "1835 / 824"

export function HomeMark({ variant = "mix", shrunk = false, asHeading = true }) {
  const { paused } = usePauseMotion()
  const Tag = asHeading ? "h1" : "div"

  const wrapperStyle = {
    display: "block",
    width: shrunk ? "96px" : "min(90vw, 62vh * 2.227)",
    transition: paused ? "none" : "width 0.3s cubic-bezier(0,0,0.2,1)",
  }

  const maskStyle = {
    display: "block",
    width: "100%",
    aspectRatio: MASK_ASPECT_RATIO,
    maskImage: MASK_URL,
    WebkitMaskImage: MASK_URL,
    maskSize: "contain",
    WebkitMaskSize: "contain",
    maskRepeat: "no-repeat",
    WebkitMaskRepeat: "no-repeat",
    maskPosition: "center",
    WebkitMaskPosition: "center",
    overflow: "hidden",
    background: variant === "mix" ? "var(--ink)" : undefined,
  }

  return (
    <Tag style={{ margin: 0 }}>
      <a href="#top" aria-label="Music Connecting People" style={wrapperStyle}>
        <span style={maskStyle}>
          {variant === "doel" ? (
            paused ? (
              <img
                src="/videos/oneshot-home-poster.jpg"
                alt=""
                aria-hidden="true"
                style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
              />
            ) : (
              <video
                src="/videos/oneshot-home.mp4"
                poster="/videos/oneshot-home-poster.jpg"
                aria-hidden="true"
                muted
                loop
                playsInline
                autoPlay
                style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
              />
            )
          ) : null}
        </span>
      </a>
    </Tag>
  )
}
