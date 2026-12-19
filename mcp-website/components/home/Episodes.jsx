import Link from "next/link"
import { routes } from "@/config/routes"

// Album dates are stored as "dd-mm-yyyy".
function albumMonth(dateStr) {
  const [, month, year] = String(dateStr || "").split("-").map(Number)
  if (!month || !year) return "MCP"
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  })
}

// Past events as posters. Hidden entirely when there are no albums.
export function Episodes({ albums }) {
  const items = Array.isArray(albums) ? albums.slice(0, 6) : []
  if (items.length === 0) return null

  return (
    <section className="events c-green" id="events">
      <div className="head">
        <h2 className="d">Episodes</h2>
        <Link className="btn" href={routes.events.allevents}>
          All events →
        </Link>
      </div>
      <div className="posters">
        {items.map((album, i) => (
          <Link key={album.slug || i} className="card" href={routes.events.foto.details(album.slug)}>
            <div className="ph">
              <img src={album.coverPhoto} alt={album.title || "MCP event"} loading="lazy" />
            </div>
            <h3 className="d">{album.title}</h3>
            <small>
              <span>{albumMonth(album.date)}</span>
              <span>PHOTOS →</span>
            </small>
          </Link>
        ))}
      </div>
    </section>
  )
}
