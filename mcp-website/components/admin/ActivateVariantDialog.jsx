"use client"

import { useState } from "react"
import { Loader2 } from "lucide-react"
import { setSetting } from "@/services/admin/settings"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import toast from "react-hot-toast"

/**
 * Shared confirm/activate dialog for the home_theme setting.
 * Controlled by the caller: `open` + `variant` decide what is shown,
 * `onOpenChange` reports close requests (cancel, confirm, outside click),
 * and `onActivated(variant)` fires after a successful activation so the
 * caller can update its own "active variant" UI.
 */
export function ActivateVariantDialog({ open, variant, onOpenChange, onActivated }) {
  const [activating, setActivating] = useState(false)

  const handleConfirm = async () => {
    if (!variant) return
    setActivating(true)
    const result = await setSetting("home_theme", variant)
    if (result.error) {
      toast.error(`Errore attivazione home "${variant}": ${result.error}`)
    } else {
      toast.success(`Home "${variant}" attivata con successo ✅`)
      onActivated?.(variant)
    }
    setActivating(false)
    // Stay open on error so the admin can retry.
    if (!result.error) onOpenChange?.(false)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (activating) return
        onOpenChange?.(next)
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Conferma attivazione</DialogTitle>
          <DialogDescription>
            {`Activate ${variant} on the public home? It will be visible within about 2 minutes.`}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange?.(false)} disabled={activating}>
            Annulla
          </Button>
          <Button onClick={handleConfirm} disabled={activating}>
            {activating ? <Loader2 className="w-4 h-4 animate-spin" /> : "Confirm"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
