import { namesFor } from "@/lib/admin-next/email-job"

const counts = (v) => `${v.sent} inviati su ${v.total}${v.failed ? `, ${v.failed} non riusciti` : ""}${v.uncertain ? `, ${v.uncertain} con esito incerto` : ""}${v.inProgress ? `, ${v.inProgress} in invio altrove` : ""}${v.skipped ? `, ${v.skipped} saltati` : ""}`

function Names({ title, ids, participants }) {
  if (!ids?.length) return null
  return (
    <div>
      <p><b>{title}</b></p>
      <ul>{namesFor(ids, participants).map((name, i) => <li key={`${ids[i]}`}>{name}</li>)}</ul>
    </div>
  )
}

// Progress and final summary of one "send to everyone" job.
export function EmailJobBox({ title, job, participants, onResume, unreadable }) {
  const { view, dismiss } = job
  if (unreadable && view.state !== "completed") {
    return <p className="an-note" role="alert">{title}: non riesco a leggere l&apos;avanzamento. Se hai avviato un invio, continua sul server: non rimandare finché non lo vedi concluso.</p>
  }
  if (view.state === "idle") return null
  const running = view.state === "running"
  const interrupted = view.state === "interrupted"
  const warn = interrupted || view.failed > 0 || view.uncertain > 0 || view.inProgress > 0
  return (
    <section className="an-note" aria-label={title} style={warn ? { border: "2px solid var(--an-red)", background: "var(--an-white)" } : undefined}>
      <p role="status"><b>{title}: {running ? "invio in corso" : interrupted ? "invio interrotto" : "invio concluso"}.</b> {counts(view)}.</p>
      {running ? (
        <>
          <progress value={view.done} max={view.total || 1} aria-label="Avanzamento dell'invio" />
          <p>{view.done} di {view.total}. Puoi lasciare la pagina e tornare: l&apos;invio continua.</p>
        </>
      ) : null}
      {interrupted && view.error ? <p>{view.error}</p> : null}
      <Names title="Non riusciti" ids={view.failedIds} participants={participants} />
      <Names title="Esito incerto: l'email potrebbe essere arrivata, rimanda solo dopo aver controllato" ids={view.uncertainIds} participants={participants} />
      <Names title="Invio già in corso altrove: controlla la riga" ids={view.inProgressIds} participants={participants} />
      {running ? null : (
        <div className="an-actions" style={{ marginTop: 8 }}>
          {interrupted && onResume ? <button type="button" className="an-btn primary" onClick={onResume}>Riprendi</button> : null}
          <button type="button" className="an-btn" onClick={dismiss}>Chiudi il riepilogo</button>
        </div>
      )}
    </section>
  )
}
