export function SendCheckNote({ check, onRetry }) {
  if (check === "checking") return <p role="status">Aggiorno l&apos;elenco prima di inviare…</p>
  if (check !== "failed") return null
  return <p className="an-note" role="alert">Non riesco ad aggiornare l&apos;elenco: non si può inviare. <button type="button" className="an-btn" onClick={onRetry}>Riprova</button></p>
}
