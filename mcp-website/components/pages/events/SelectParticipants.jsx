"use client"

export const CHECK_DATA_NOTICE =
  "Controlla bene i dati: all'email indicata verranno inviate la tessera e la partecipazione all'evento. " +
  "Un errore nell'email o nel telefono significa non ricevere nulla."

// Riepilogo mostrato prima del pagamento: il cliente rilegge i dati che riceveranno tessera e biglietto.
export function SelectParticipants({ participants, onEdit }) {
  return (
    <div className="evp-summary" data-testid="participants-summary">
      <p className="evp-label">Riepilogo partecipanti</p>

      <ul className="evp-summary-list">
        {participants.map((p, i) => (
          <li key={i} className="evp-summary-item">
            <strong>
              {p.name} {p.surname}
            </strong>
            <br />
            {p.email}
            <br />
            {p.phone}
          </li>
        ))}
      </ul>

      <p role="note" className="evp-notice">
        {CHECK_DATA_NOTICE}
      </p>

      {onEdit && (
        <button type="button" onClick={onEdit} className="btn evp-edit">
          Modifica i dati
        </button>
      )}
    </div>
  )
}
