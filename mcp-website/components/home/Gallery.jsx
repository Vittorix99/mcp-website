"use client"

import Link from "next/link"
import { routes } from "@/config/routes"
import { useShowcaseImages } from "./useShowcaseImages"

export function Gallery() {
  const images = useShowcaseImages(4, 6)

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
        {[0, 1, 2, 3].map((i) => (
          <figure key={i}>{images[i] && <img src={images[i]} alt="An MCP party" loading="lazy" />}</figure>
        ))}
      </div>
    </section>
  )
}
