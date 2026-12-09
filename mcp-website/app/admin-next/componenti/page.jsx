"use client"

import { useMemo, useState } from "react"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { DataList } from "@/components/admin-next/DataList"
import { Pager } from "@/components/admin-next/Pager"
import { StatusLabel } from "@/components/admin-next/StatusLabel"
import { EmptyState, ErrorState, LoadingList } from "@/components/admin-next/States"
import { DetailPanel, Facts } from "@/components/admin-next/DetailPanel"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { useAdminFilters } from "@/hooks/use-admin-filters"
import { matchesQuery, paginate } from "@/lib/admin-next/list"
import { formatEuro } from "@/lib/admin-next/format"
import { PURCHASE_STATUSES, purchaseStatus } from "@/lib/admin-next/purchase-status"

// Internal page to review the shared components with invented data.
// Removed at the final swap (slice 8).
const NAMES = ["Giulia Rossi", "Marco Bianchi", "Sara Conti", "Luca Ferri", "Elena Gallo", "Paolo Riva", "Chiara Neri"]
const DEMO = Array.from({ length: 58 }, (_, i) => ({
  id: `DEMO-${1000 + i}`,
  name: `${NAMES[i % NAMES.length]} ${i + 1}`,
  email: `persona${i + 1}@example.test`,
  status: PURCHASE_STATUSES[i % PURCHASE_STATUSES.length],
  total: 10 + (i % 5) * 7.5 + (i % 9 === 0 ? 1488 : 0),
}))

const COLUMNS = [
  { key: "name", label: "Nome", primary: true },
  { key: "status", label: "Stato", render: (r) => { const s = purchaseStatus(r.status); return <StatusLabel tone={s.tone}>{s.label}</StatusLabel> } },
  { key: "total", label: "Importo", money: true, render: (r) => formatEuro(r.total) },
]

export default function ComponentsPage() {
  const { filters, update, reset } = useAdminFilters("componenti", { query: "", page: 1, pageSize: 10 })
  const [view, setView] = useState("list")
  const [selected, setSelected] = useState(null)
  const [confirm, setConfirm] = useState(false)

  const filtered = useMemo(() => DEMO.filter((r) => matchesQuery(r, filters.query, ["name", "email", "id"])), [filters.query])
  const page = paginate(filtered, filters.page, filters.pageSize)

  return (
    <>
      <PageHeader
        title="Componenti"
        description="Pagina interna con dati inventati. Serve a rivedere i componenti condivisi."
        actions={["list", "empty", "loading", "error"].map((v) => (
          <button key={v} type="button" className={`an-btn ${view === v ? "primary" : ""}`} onClick={() => setView(v)}>{v}</button>
        ))}
      />

      {view === "loading" ? <LoadingList /> : null}
      {view === "error" ? <ErrorState onRetry={() => setView("list")}>Controlla la connessione e riprova.</ErrorState> : null}
      {view === "empty" ? <EmptyState title="Nessun risultato" action={<button type="button" className="an-btn" onClick={() => { reset(); setView("list") }}>Azzera i filtri</button>}>Nessuna riga corrisponde alla ricerca.</EmptyState> : null}

      {view === "list" ? (
        <>
          <div className="an-toolbar">
            <label className="an-field grow">
              <span>Cerca</span>
              <input type="search" value={filters.query} onChange={(e) => update({ query: e.target.value, page: 1 })} placeholder="Nome, email o ID" />
            </label>
            <button type="button" className="an-btn" onClick={reset}>Azzera</button>
          </div>
          {page.total === 0 ? (
            <EmptyState title="Nessun risultato">Prova a cambiare la ricerca.</EmptyState>
          ) : (
            <DataList caption="Righe di esempio" columns={COLUMNS} rows={page.rows} getKey={(r) => r.id} secondary={(r) => r.email} onRowClick={setSelected} />
          )}
          <Pager page={page} onPage={(p) => update({ page: p })} pageSize={filters.pageSize} onPageSize={(n) => update({ pageSize: n, page: 1 })} />
        </>
      ) : null}

      <DetailPanel open={Boolean(selected)} onOpenChange={(o) => !o && setSelected(null)} title={selected?.name ?? ""} description="Dettaglio di esempio">
        {selected ? (
          <>
            <Facts items={[["ID", selected.id], ["Email", selected.email], ["Stato", purchaseStatus(selected.status).label], ["Importo", formatEuro(selected.total)]]} />
            <div className="an-actions">
              <button type="button" className="an-btn danger" onClick={() => setConfirm(true)}>Elimina…</button>
            </div>
          </>
        ) : null}
      </DetailPanel>

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Eliminare questa riga?"
        danger
        confirmLabel="Elimina"
        requireText={selected?.id}
        onConfirm={async () => { await new Promise((r) => setTimeout(r, 400)); setSelected(null) }}
      >
        <p>Azione di esempio: non cancella nulla.</p>
      </ConfirmDialog>
    </>
  )
}
