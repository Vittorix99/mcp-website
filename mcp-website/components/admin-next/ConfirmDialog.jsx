"use client"

import { useEffect, useState } from "react"
import * as Dialog from "@radix-ui/react-dialog"
import { confirmationMatches } from "@/lib/admin-next/confirm"

// Confirmation for risky actions. `requireText` makes the user type it first.
// The confirm button is disabled while the action runs, so it cannot fire twice.
export function ConfirmDialog({ open, onOpenChange, title, children, confirmLabel = "Conferma", danger = false, requireText, disabled = false, onConfirm }) {
  const [typed, setTyped] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const allowed = !disabled && (!requireText || confirmationMatches(requireText, typed))

  // Also when the screen closes it (event change): nothing typed or failed carries over.
  useEffect(() => { if (!open) { setTyped(""); setError("") } }, [open])

  async function run() {
    if (!allowed || busy) return
    setBusy(true)
    setError("")
    try {
      await onConfirm()
      onOpenChange(false)
      setTyped("")
    } catch (e) {
      setError(e?.message || "Operazione non riuscita. Riprova.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!busy) { onOpenChange(next); if (!next) { setTyped(""); setError("") } } }}>
      <Dialog.Portal>
        <Dialog.Overlay className="an-tokens an-overlay" />
        <Dialog.Content className="an-tokens an-modal">
          <div className="an-sheet-head"><Dialog.Title asChild><h2>{title}</h2></Dialog.Title></div>
          <div className="an-sheet-body">
            <Dialog.Description asChild><div>{children}</div></Dialog.Description>
            {requireText ? (
              <label className="an-field">
                <span>Scrivi «{requireText}» per confermare</span>
                <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
              </label>
            ) : null}
            {error ? <p className="an-err" role="alert" style={{ color: "var(--an-red)", fontWeight: 700 }}>{error}</p> : null}
            <div className="an-actions">
              <button type="button" className={`an-btn ${danger ? "danger" : "primary"}`} disabled={!allowed || busy} onClick={run}>
                {busy ? "Attendi…" : confirmLabel}
              </button>
              <button type="button" className="an-btn" disabled={busy} onClick={() => onOpenChange(false)}>Annulla</button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
