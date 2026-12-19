// Horizontal bars in plain HTML: length is the row total against the largest row.
export function StackedBars({ label, rows, series }) {
  const total = (row) => series.reduce((sum, s) => sum + (row.values[s.key] || 0), 0)
  const max = Math.max(1, ...rows.map(total))
  const shown = series.filter((s) => rows.some((row) => row.values[s.key] > 0))
  return (
    <div className="an-bars">
      {series.length > 1 ? (
        <p className="an-bars-legend">{shown.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}</p>
      ) : null}
      <ul aria-label={label}>
        {rows.map((row) => (
          <li key={row.label}>
            <span>{row.label}</span>
            <div className="an-bar-track" role="img" aria-label={series.map((s) => `${s.label} ${s.format?.(row.values[s.key] || 0) ?? row.values[s.key] ?? 0}`).join(", ")}>
              <div className="an-bar-fill" style={{ width: `${(total(row) / max) * 100}%` }}>
                {series.filter((s) => row.values[s.key] > 0).map((s) => (
                  <span key={s.key} title={`${row.label} · ${s.label}: ${s.format?.(row.values[s.key]) ?? row.values[s.key]}`} style={{ flexGrow: row.values[s.key], background: row.color ?? s.color }} />
                ))}
              </div>
            </div>
            <span className="an-bar-note">{row.note}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
