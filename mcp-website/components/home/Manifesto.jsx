"use client"

import Link from "next/link"
import { routes } from "@/config/routes"
import { useShowcaseImages } from "./useShowcaseImages"

// No photo (loading or empty showcase) → no chip, so no empty dark boxes.
function Chip({ src }) {
  return src ? (
    <span className="chip">
      <img src={src} alt="" />
    </span>
  ) : null
}

export function Manifesto() {
  const { images: [first, second] } = useShowcaseImages(2, 4)

  return (
    <section className="manifesto c-ink">
      <h2 className="sr-only">Manifesto</h2>
      <p className="d">
        Through music <Chip src={first} /> we reconnect with who we are <Chip src={second} /> and share it in real
        life.
      </p>
      <div className="sub">
        <p>
          Electronic music is not only the best journey when celebrating, but also a way of self-reconciliation and
          embracing new horizons.
        </p>
        <Link className="btn" href={routes.about}>
          Our story →
        </Link>
      </div>
    </section>
  )
}
