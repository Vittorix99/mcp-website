"use client"

import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { Button } from "@/components/ui/button"
import { detectEmailTypo } from "@/lib/emailValidation"
import { useEffect, useState } from "react"
import { MERGE_FIELDS, defaultMergeChoices, mergeChoicesPayload } from "@/lib/membership-merge.cjs"

// Una riga per dato: si sceglie quale dei due profili vince (mai un valore nuovo).
function MergeChoices({ preview, choices, onChange }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xs text-muted-foreground">
          <th className="py-1">Dato</th>
          <th>Profilo trovato</th>
          <th>Profilo che stai modificando</th>
        </tr>
      </thead>
      <tbody>
        {MERGE_FIELDS.map(([field, label]) => {
          const lockedSide = field === "email" ? preview.email_locked : null
          return (
            <tr key={field} className="border-t">
              <td className="py-2 pr-2 font-medium">{label}</td>
              {["source", "target"].map((side) => (
                <td key={side} className="py-2 pr-2">
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      name={`merge-${field}`}
                      checked={choices[field] === side}
                      disabled={!!lockedSide && lockedSide !== side}
                      onChange={() => onChange(field, side)}
                    />
                    <span>{preview[side]?.[field] || "—"}</span>
                  </label>
                </td>
              ))}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export function MembershipModal({
  isOpen,
  onClose,
  form = {},
  isEditMode = false,
  loading = false,
  onSubmit,
  onInput,
  onCheckbox,
  mergeConflict = null,
  onConfirmMerge,
  onCancelMerge,
}) {
  const mergePreview = mergeConflict?.preview || null
  const [mergeChoices, setMergeChoices] = useState({})
  useEffect(() => {
    setMergeChoices(mergePreview ? defaultMergeChoices(mergePreview) : {})
  }, [mergePreview])
  const defaultSendCard = form.send_card_on_create === true
  const defaultSubscriptionValid = form.subscription_valid ?? true
  const emailTypo = detectEmailTypo(form.email || "")
  const startDateValue = (() => {
    if (!form.start_date) return ""
    const parsed = new Date(form.start_date)
    if (Number.isNaN(parsed.getTime())) return form.start_date
    return parsed.toISOString().slice(0, 10)
  })()

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-center">
            {isEditMode ? "Modifica membro" : "Nuovo membro"}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={onSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="name">Nome</Label>
              <Input
                id="name"
                name="name"
                value={form.name || ""}
                onChange={onInput}
                required
              />
            </div>
            <div>
              <Label htmlFor="surname">Cognome</Label>
              <Input
                id="surname"
                name="surname"
                value={form.surname || ""}
                onChange={onInput}
                required
              />
            </div>
          </div>

          <div>
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              name="email"
              type="email"
              value={form.email || ""}
              onChange={onInput}
              required
            />
            {emailTypo && (
              <p className="mt-1 text-xs text-amber-400">
                Hai scritto '{emailTypo.typedDomain}'. Intendevi '{emailTypo.suggestedDomain}'?
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="phone">Telefono</Label>
              <Input
                id="phone"
                name="phone"
                value={form.phone || ""}
                onChange={onInput}
              />
            </div>
            <div>
              <Label htmlFor="birthdate">Data di nascita</Label>
              <Input
                id="birthdate"
                name="birthdate"
                placeholder="DD-MM-YYYY"
                value={form.birthdate || ""}
                onChange={onInput}
              />
            </div>
          </div>

          {!isEditMode && (
            <div className="space-y-2 pt-2">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="send_card_on_create"
                  name="send_card_on_create"
                  checked={defaultSendCard}
                  onCheckedChange={(val) => onCheckbox("send_card_on_create", val === true)}
                />
                <Label htmlFor="send_card_on_create">Invia tessera al salvataggio</Label>
              </div>
            </div>
          )}

          {isEditMode && (
            <>
              <div className="grid grid-cols-2 gap-4 pt-2">
                <div>
                  <Label htmlFor="start_date">Data iscrizione</Label>
                  <Input
                    id="start_date"
                    name="start_date"
                    type="date"
                    value={startDateValue}
                    onChange={onInput}
                  />
                </div>
                <div className="flex items-center gap-2 pt-6">
                  <Checkbox
                    id="subscription_valid"
                    name="subscription_valid"
                    checked={defaultSubscriptionValid}
                    onCheckedChange={(val) => onCheckbox("subscription_valid", val)}
                  />
                  <Label htmlFor="subscription_valid">Tessera valida</Label>
                </div>
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Annulla
            </Button>
            <Button type="submit" disabled={loading}>
              {isEditMode ? "Aggiorna" : "Crea"}
            </Button>
          </div>
        </form>
      </DialogContent>

      <Dialog open={!!mergeConflict} onOpenChange={(open) => { if (!open) onCancelMerge?.() }}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Unire i due profili?</DialogTitle>
            <DialogDescription>
              Esiste già un membro con questa email
              {mergeConflict?.conflicting_name ? ` (${mergeConflict.conflicting_name})` : ""}.
              Confermando, acquisti ed eventi partecipati verranno unificati. Scegli quali dati restano.
            </DialogDescription>
          </DialogHeader>
          {mergePreview ? (
            <>
              <MergeChoices
                preview={mergePreview}
                choices={mergeChoices}
                onChange={(field, side) => setMergeChoices((c) => ({ ...c, [field]: side }))}
              />
              {mergePreview.email_locked ? (
                <p className="text-xs text-muted-foreground">
                  L&apos;email resta quella del profilo con l&apos;account: serve per il login.
                </p>
              ) : null}
              {mergePreview.blocked ? (
                <p className="text-sm text-red-500">
                  Tutti e due i profili hanno un account diverso: serve una verifica manuale.
                </p>
              ) : null}
            </>
          ) : null}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => onCancelMerge?.()}>
              Annulla
            </Button>
            <Button
              disabled={!!mergePreview?.blocked}
              onClick={() => {
                if (!mergeConflict) return
                onConfirmMerge?.(mergeConflict, mergePreview ? mergeChoicesPayload(mergePreview, mergeChoices) : {})
              }}
            >
              Conferma merge
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Dialog>
  )
}
