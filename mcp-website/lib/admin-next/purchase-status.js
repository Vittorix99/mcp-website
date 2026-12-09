// Real purchase states only (backend: COMPLETED, REFUNDED, CANCELLED, VOIDED,
// FAILED, DECLINED, ERROR). Nothing is invented for participants.
const STATUS = {
  COMPLETED: { label: "Completato", tone: "ok" },
  REFUNDED: { label: "Rimborsato", tone: "info" },
  CANCELLED: { label: "Annullato", tone: "off" },
  VOIDED: { label: "Invalidato", tone: "off" },
  FAILED: { label: "Fallito", tone: "bad" },
  DECLINED: { label: "Rifiutato", tone: "bad" },
  ERROR: { label: "Errore", tone: "bad" },
}

export const PURCHASE_STATUSES = Object.keys(STATUS)

export function purchaseStatus(value) {
  const key = typeof value === "string" ? value.trim().toUpperCase() : ""
  if (STATUS[key]) return { key, ...STATUS[key] }
  return { key, label: key || "Sconosciuto", tone: "off" }
}
