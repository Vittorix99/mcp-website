const DEFAULT_TAGLINE = "A safe, emotionally immersive way of partying."

// The logo itself (with the video inside it) is the fixed HomeMark owned by
// HomeHeader; this section is the ink stage it sits on.
export function OpeningDoel({ tagline = DEFAULT_TAGLINE }) {
  return (
    <section id="top" className="hero c-ink grain">
      <h1 className="sr-only">Music Connecting People</h1>
      <div className="foot">
        <p>{tagline}</p>
        <a className="btn" href="#next">
          Next event ↓
        </a>
      </div>
    </section>
  )
}
