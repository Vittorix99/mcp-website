"use client"

const ACC = "#E07800"
const HN = "var(--font-helvetica), Helvetica, Arial, sans-serif"
const CH = "var(--font-charter), Georgia, serif"

export const CHECK_DATA_NOTICE =
  "Controlla bene i dati: all'email indicata verranno inviate la tessera e la partecipazione all'evento. " +
  "Un errore nell'email o nel telefono significa non ricevere nulla."

// Riepilogo mostrato prima del pagamento: il cliente rilegge i dati che riceveranno tessera e biglietto.
export function SelectParticipants({ participants, onEdit }) {
  return (
    <div style={{ marginTop: "8px", marginBottom: "24px" }} data-testid="participants-summary">
      <p
        style={{
          fontFamily: HN,
          fontSize: "8px",
          fontWeight: 700,
          letterSpacing: "0.35em",
          textTransform: "uppercase",
          color: ACC,
          margin: "0 0 12px",
        }}
      >
        Riepilogo partecipanti
      </p>

      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "10px" }}>
        {participants.map((p, i) => (
          <li
            key={i}
            style={{
              border: "1px solid rgba(245,243,239,0.15)",
              padding: "12px 14px",
              fontFamily: CH,
              fontSize: "15px",
              lineHeight: 1.6,
              color: "#F5F3EF",
              wordBreak: "break-word",
            }}
          >
            <strong style={{ fontFamily: HN, fontWeight: 700 }}>
              {p.name} {p.surname}
            </strong>
            <br />
            {p.email}
            <br />
            {p.phone}
          </li>
        ))}
      </ul>

      <p
        role="note"
        style={{
          margin: "14px 0 0",
          padding: "10px 12px",
          borderLeft: `3px solid ${ACC}`,
          fontFamily: CH,
          fontSize: "14px",
          lineHeight: 1.6,
          color: "rgba(245,243,239,0.85)",
        }}
      >
        {CHECK_DATA_NOTICE}
      </p>

      {onEdit && (
        <button
          type="button"
          onClick={onEdit}
          style={{
            marginTop: "12px",
            padding: 0,
            background: "none",
            border: 0,
            borderBottom: `1px solid ${ACC}`,
            color: ACC,
            fontFamily: HN,
            fontSize: "12px",
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            cursor: "pointer",
          }}
        >
          Modifica i dati
        </button>
      )}
    </div>
  )
}
