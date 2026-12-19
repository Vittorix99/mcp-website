export function EmptyState({ title, children, action }) {
  return (
    <div className="an-state">
      <h2>{title}</h2>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  )
}

export function ErrorState({ title = "Non riesco a caricare i dati", children, onRetry }) {
  return (
    <div className="an-state error" role="alert">
      <h2>{title}</h2>
      {children ? <p>{children}</p> : null}
      {onRetry ? <button type="button" className="an-btn" onClick={onRetry}>Riprova</button> : null}
    </div>
  )
}

export function LoadingList({ rows = 6 }) {
  return (
    <div className="an-list" aria-busy="true" aria-live="polite">
      <span className="an-sr">Caricamento…</span>
      {Array.from({ length: rows }, (_, i) => (
        <div className="an-skel-row" key={i}><span className="an-skel" style={{ width: `${60 + ((i * 13) % 35)}%` }} /></div>
      ))}
    </div>
  )
}

// Shown above a list that is still on screen but whose last refresh failed: the numbers may be old.
export function StaleNotice({ onRetry, busy = false }) {
  return (
    <div className="an-note" role="alert" style={{ marginBottom: 12 }}>
      <p><b>Dati non aggiornati.</b> Non sono riuscito ad aggiornare l&apos;elenco: quello che vedi può essere vecchio.</p>
      {onRetry ? <button type="button" className="an-btn" disabled={busy} onClick={onRetry}>{busy ? "Riprovo…" : "Riprova"}</button> : null}
    </div>
  )
}
