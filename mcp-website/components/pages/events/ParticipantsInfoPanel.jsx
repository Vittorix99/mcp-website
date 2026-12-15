"use client"

import { PURCHASE_MODES, resolvePurchaseMode } from "@/config/events-utils"

function PanelBox({ children }) {
  return (
    <div className="evp-panel">
      <p className="evp-label">Informazioni</p>
      <div className="evp-panel-body">{children}</div>
    </div>
  )
}

function PublicPanel() {
  return (
    <PanelBox>
      <p className="evp-p">
        Evento aperto ai soci MCP e a chi desidera tesserarsi. Dopo il pagamento riceverai biglietto e istruzioni via
        email.
      </p>
      <p className="evp-p muted">
        Ti verranno richiesti nome, cognome, numero di telefono, email e data di nascita per ogni partecipante.
      </p>
    </PanelBox>
  )
}

function OnlyMembersPanel() {
  return (
    <PanelBox>
      <p className="evp-p">
        Questo evento è <strong>riservato ai membri già registrati</strong>. L'idoneità viene verificata automaticamente
        al checkout.
      </p>
      <p className="evp-p muted">Inserisci gli stessi dati (nome, cognome, email) usati per il tesseramento MCP.</p>
    </PanelBox>
  )
}

function MembershipIncludedPanel() {
  return (
    <PanelBox>
      <p className="evp-p">
        I partecipanti non ancora membri <strong>diventeranno soci MCP</strong> contestualmente all’acquisto.
      </p>
      <p className="evp-p muted">
        La tessera MCP è già inclusa nel prezzo finale, quindi i nuovi membri non pagano costi aggiuntivi oltre al biglietto.
      </p>
      <p className="evp-p muted">
        Tutti i partecipanti riceveranno biglietto, tessera digitale (se necessaria) e informazioni sulla location.
      </p>
    </PanelBox>
  )
}

export default function ParticipantsInfoPanel({ event, purchaseMode }) {
  const mode = purchaseMode || resolvePurchaseMode(event)

  if (mode === PURCHASE_MODES.ONLY_ALREADY_REGISTERED_MEMBERS) {
    return <OnlyMembersPanel />
  }

  if (mode === PURCHASE_MODES.ONLY_MEMBERS) {
    return <MembershipIncludedPanel />
  }

  if (mode === PURCHASE_MODES.PUBLIC) {
    return <PublicPanel />
  }

  return null
}
