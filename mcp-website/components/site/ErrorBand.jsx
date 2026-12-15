import Link from "next/link"
import { routes } from "@/config/routes"
import "./error-band.css"

/**
 * Single paper band used by the error pages: optional big code, title (h1),
 * one line of copy and a button back to the home. `data-ws9` is repeated on
 * the root so the page also works on routes that keep legacy chrome
 * (e.g. a 404 under /admin); nested inside the site shell it is harmless.
 */
export function ErrorBand({ code, title, text, cta = "Return to Home" }) {
  return (
    <div data-ws9 data-ws9-reset className="err-page">
      <section className="c-paper err">
        {code && (
          <p className="err-code d" aria-hidden="true">
            {code}
          </p>
        )}
        <h1 className="err-title d">{title}</h1>
        <p className="err-text">{text}</p>
        <Link href={routes.home} className="btn fill">
          {cta}
        </Link>
      </section>
    </div>
  )
}

export default ErrorBand
