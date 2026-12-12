"use client"

import Link from "next/link"
import { routes } from "@/config/routes"
import { useShowcaseImages } from "./useShowcaseImages"

function Chip({ src }) {
  return <span className="chip">{src && <img src={src} alt="" />}</span>
}

export function Manifesto() {
  const [first, second] = useShowcaseImages(2, 4)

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
