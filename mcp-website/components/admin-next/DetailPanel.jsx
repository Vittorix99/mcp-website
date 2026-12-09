"use client"

import * as Dialog from "@radix-ui/react-dialog"

// Side panel on desktop, full screen on phone. Focus is trapped and Escape closes.
export function DetailPanel({ open, onOpenChange, title, description, children }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="an-tokens an-overlay" />
        <Dialog.Content className="an-tokens an-panel" aria-describedby={description ? undefined : undefined}>
          <div className="an-sheet-head">
            <Dialog.Title asChild><h2>{title}</h2></Dialog.Title>
            <Dialog.Close className="an-btn">Chiudi</Dialog.Close>
          </div>
          {description ? <Dialog.Description className="an-sr">{description}</Dialog.Description> : null}
          <div className="an-sheet-body">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export function Facts({ items }) {
  return (
    <dl className="an-facts">
      {items.map(([label, value]) => (
        <div key={label} style={{ display: "contents" }}>
          <dt>{label}</dt>
          <dd>{value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  )
}
