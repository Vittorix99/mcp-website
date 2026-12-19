"use client"

import Link from "next/link"
import { routes } from "@/config/routes"
import { useShowcaseImages } from "./useShowcaseImages"

export function Gallery() {
  const { status, images } = useShowcaseImages(4, 6)

  if (status === "empty") return null

  return (
    <section className="gallery c-paper" id="photos">
      <div className="head">
        <h2 className="d">
          Seen on
          <br />
          the floor
        </h2>
        <Link className="btn" href={routes.events.foto.gallery}>
          All galleries →
        </Link>
      </div>
      <div className="strip">
        {images.map((src, i) => (
          <figure key={i}>
            <img src={src} alt="An MCP party" loading="lazy" />
          </figure>
        ))}
      </div>
    </section>
  )
}
