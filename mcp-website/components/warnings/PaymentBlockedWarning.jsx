"use client"

export default function PaymentBlockedWarning({ price, iban, intestatario }) {
  return (
    <div className="evp-blocked">
      <h4 className="evp-blocked-title">Sistemi di pagamento in manutenzione</h4>
      <p>
        Per garantire il tuo Early Bird, invia <strong>{price}€</strong> a:
      </p>
      <pre className="evp-blocked-pre">{iban}</pre>
      <p>
        Intestato a: <strong>{intestatario}</strong>
      </p>
      <p>
        Inserisci in causale: nome, cognome, data nascita ed email di tutti i partecipanti.
      </p>
      <p className="evp-blocked-em">Riceverai tessera/ricevuta appena elaborato.</p>
    </div>
  )
}