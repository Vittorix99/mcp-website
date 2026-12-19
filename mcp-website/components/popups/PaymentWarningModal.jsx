"use client"

import { X } from "lucide-react"
import { Button } from "@/components/ui/button"

export default function PaymentWarningModal({ open, onClose, price, iban, intestatario }) {
  if (!open) return null

  return (
    <div className="evm evm-backdrop">
      <div className="evm-panel space-y-4">
        <div className="flex justify-between items-center gap-4">
          <h2 className="evm-title">Attenzione</h2>
          <Button variant="ghost" size="icon" onClick={onClose} className="evm-btn evm-icon">
            <X />
          </Button>
        </div>
        <p>
          PayPal non è attualmente disponibile come metodo di pagamento per motivi esterni a noi.
        </p>
        <p>
          Per garantire il tuo Early Bird, invia <strong>{price}€</strong> all’IBAN:
        </p>
        <pre className="evm-pre">{iban}</pre>
        {intestatario && (
          <p>
            Intestato a <strong>{intestatario}</strong>.
          </p>
        )}
        <p>
          Nella causale inserisci nome, cognome, data di nascita ed email di tutti i partecipanti.
        </p>
        <p className="evm-em">
          Riceverai tessera e ricevuta entro poche ore o appena elaboriamo il pagamento.
        </p>
        <div className="text-right">
          <Button onClick={onClose} className="evm-btn primary">Chiudi</Button>
        </div>
      </div>
    </div>
  )
}