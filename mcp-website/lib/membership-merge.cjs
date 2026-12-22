// Logica condivisa dei due pannelli per scegliere i dati finali nel merge di due soci.
// `preview` e' `merge_preview` dal 409 "mergeable": { source, target, email_locked, blocked }.
const MERGE_FIELDS = [
  ["name", "Nome"],
  ["surname", "Cognome"],
  ["email", "Email"],
  ["phone", "Telefono"],
  ["birthdate", "Data di nascita"],
]

// Preselezione: la destinazione (come prima), tranne l'email che l'admin ha appena scritto (= la sorgente)
// o che e' vincolata all'account.
function defaultMergeChoices(preview) {
  const choices = {}
  for (const [field] of MERGE_FIELDS) choices[field] = "target"
  choices.email = preview?.email_locked || "source"
  return choices
}

// Solo le scelte che cambiano qualcosa; l'email vincolata la decide il server.
function mergeChoicesPayload(preview, selected) {
  const out = {}
  for (const [field] of MERGE_FIELDS) {
    const side = selected?.[field]
    if (side !== "source" && side !== "target") continue
    if (field === "email" && preview?.email_locked) continue
    if ((preview?.source?.[field] ?? "") === (preview?.target?.[field] ?? "")) continue
    out[field] = side
  }
  return out
}

// Avviso da mostrare dopo il merge se un wallet non e' stato aggiornato o il vecchio pass non e' stato annullato.
function mergeWalletNotice(result) {
  if (!result) return null
  const notes = []
  if (result.wallet_status && result.wallet_status !== "ok") {
    notes.push(`il wallet non è stato aggiornato: ${result.wallet_error || "errore sconosciuto"}`)
  }
  if (result.source_wallet_voided === false) notes.push("il vecchio wallet non è stato annullato")
  return notes.length ? `Merge completato, ma ${notes.join(" e ")}` : null
}

module.exports = { MERGE_FIELDS, defaultMergeChoices, mergeChoicesPayload, mergeWalletNotice }
