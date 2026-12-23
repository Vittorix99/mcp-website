"use client"

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { DataList } from "@/components/admin-next/DataList"
import { Pager } from "@/components/admin-next/Pager"
import { StatusLabel } from "@/components/admin-next/StatusLabel"
import { EmptyState, ErrorState, LoadingList, StaleNotice } from "@/components/admin-next/States"
import { DetailPanel, Facts } from "@/components/admin-next/DetailPanel"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { ManualPurchaseSheet, RecoverOrderSheet } from "@/components/admin-next/PurchaseForms"
import { useAdminData, useAdminList, useNextEvents } from "@/hooks/use-admin-list"
import { useAdminFilters } from "@/hooks/use-admin-filters"
import { updatePurchaseStatus } from "@/services/admin/purchases"
import { unwrap } from "@/lib/admin-next/api"
import { formatDateTime, formatEuro } from "@/lib/admin-next/format"
import { paginate } from "@/lib/admin-next/list"
import { isManualPurchase } from "@/lib/admin-next/manual-purchase"
import { PURCHASE_STATUSES, purchaseStatus } from "@/lib/admin-next/purchase-status"
import { PURCHASE_FILTER_DEFAULTS, filterPurchases, findById, totals } from "@/lib/admin-next/purchases"

const num = (v) => (v == null || v === "" || !Number.isFinite(parseFloat(v)) ? null : parseFloat(v))
const eur = (v) => (num(v) == null ? "—" : formatEuro(num(v)))

function PurchasesScreen() {
  const params = useSearchParams()
  const { events, failed: eventsFailed, refresh: refreshEvents } = useNextEvents()
  const data = useAdminData()
  const { filters, update, reset, ready } = useAdminFilters("purchases", PURCHASE_FILTER_DEFAULTS)
  const [selectedId, setSelectedId] = useState(null)
  const [nextStatus, setNextStatus] = useState("")
  const [confirm, setConfirm] = useState(false)
  const [showFilters, setShowFilters] = useState(false)
  const [manualOpen, setManualOpen] = useState(false)
  const [recoverOpen, setRecoverOpen] = useState(false)

  // A link such as /purchases?q=<id> (from a participant) filters to that purchase and opens
  // it, for this page load only: it must not overwrite the remembered filters, or the next
  // normal visit to Acquisti would open pre-filtered to that one old purchase.
  const [linkOverride, setLinkOverride] = useState(null)
  const q = params.get("q")
  useEffect(() => {
    if (ready && q) setLinkOverride({ query: q, page: 1, event: "all", status: "all", from: "", to: "" })
  }, [ready, q])

  const effective = useMemo(() => (linkOverride ? { ...filters, ...linkOverride } : filters), [filters, linkOverride])
  // The server is asked for one event only when the event filter is set; "all" asks for every event.
  const list = useAdminList("purchases", ready ? effective.event || "all" : "")
  const purchases = list.data
  const load = list.refresh

  // Opens the purchase of the link once a list that holds it is there. A cached list without it is
  // not the answer: the read made after the link was applied may still bring it.
  const opened = useRef(null)
  useEffect(() => {
    if (!q || !linkOverride || !purchases || opened.current === q) return
    const found = findById(purchases, q)
    if (found) { setSelectedId(found.id); opened.current = q }
  }, [q, linkOverride, purchases])

  // Any manual filter change drops the one-time deep-link override and persists normally.
  const change = useCallback((patch) => { setLinkOverride(null); update(patch) }, [update])
  const clearFilters = useCallback(() => { setLinkOverride(null); reset() }, [reset])

  const titles = useMemo(() => Object.fromEntries(events.map((e) => [e.id, e.title])), [events])
  const filtered = useMemo(() => (purchases ? filterPurchases(purchases, effective) : []), [purchases, effective])
  const sum = useMemo(() => totals(filtered), [filtered])
  const activeFilters = [effective.event !== "all", effective.status !== "all", Boolean(effective.from), Boolean(effective.to)].filter(Boolean).length
  const page = paginate(filtered, effective.page, effective.pageSize)
  const current = purchases?.find((p) => p.id === selectedId) ?? null

  // The people of the purchase's event come from the shared participants cache.
  const people = useAdminList("participants", current?.ref_id || "")
  const linked = current && people.data ? people.data.filter((p) => p.purchase_id === current.id) : null
  const linkedFailed = Boolean(current?.ref_id) && people.failed && people.data == null
  useEffect(() => { setNextStatus(current?.status ?? "") }, [current?.id, current?.status])

  const columns = [
    { key: "payer", label: "Cliente", primary: true, render: (p) => (<>{`${p.payer_name ?? ""} ${p.payer_surname ?? ""}`.trim() || "—"}{isManualPurchase(p) ? <> <StatusLabel tone="info">A mano</StatusLabel></> : null}</>) },
    { key: "event", label: "Evento", render: (p) => titles[p.ref_id] ?? p.ref_id ?? "—" },
    { key: "when", label: "Data", render: (p) => formatDateTime(p.timestamp) },
    { key: "status", label: "Stato", render: (p) => { const s = purchaseStatus(p.status); return <StatusLabel tone={s.tone}>{s.label}</StatusLabel> } },
    { key: "amount", label: "Importo", money: true, render: (p) => eur(p.amount_total) },
  ]

  return (
    <>
      <PageHeader title="Acquisti" description={!purchases ? " " : effective.event === "all" ? `${purchases.length} acquisti in tutto` : `${purchases.length} acquisti di questo evento`} actions={<>
        <button type="button" className="an-btn" onClick={() => setRecoverOpen(true)}>Recupera ordine</button>
        <button type="button" className="an-btn primary" onClick={() => setManualOpen(true)}>Nuovo acquisto</button>
      </>} />

      {(list.failed && purchases) || eventsFailed ? <StaleNotice onRetry={() => { load(); refreshEvents() }} busy={list.refreshing} /> : null}
      <dl hidden={!purchases} className="an-figures" aria-label="Totali dell'elenco filtrato (solo acquisti validi)">
        <div><dt>Lordo</dt><dd>{formatEuro(sum.gross)}</dd></div>
        <div><dt>Commissioni</dt><dd>{formatEuro(sum.fees)}</dd></div>
        <div><dt>Netto</dt><dd>{formatEuro(sum.net)}</dd></div>
        <div><dt>Acquisti validi</dt><dd>{sum.count}</dd></div>
      </dl>

      <div className="an-toolbar">
        <label className="an-field grow">
          <span>Cerca per nome, email o ID</span>
          <input type="search" value={effective.query} onChange={(e) => change({ query: e.target.value, page: 1 })} placeholder="Nome, email, ID acquisto, transazione o ordine" />
        </label>
        <button type="button" className="an-btn" aria-expanded={showFilters} onClick={() => setShowFilters((v) => !v)}>
          Filtri{activeFilters ? ` (${activeFilters})` : ""}
        </button>
        <button type="button" className="an-btn" onClick={clearFilters}>Azzera filtri</button>
      </div>
      <div className="an-filters" hidden={!showFilters}>
        <label className="an-field"><span>Evento</span>
          <select value={effective.event} onChange={(e) => change({ event: e.target.value, page: 1 })}>
            <option value="all">Tutti gli eventi</option>
            {events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
          </select>
        </label>
        <label className="an-field"><span>Stato</span>
          <select value={effective.status} onChange={(e) => change({ status: e.target.value, page: 1 })}>
            <option value="all">Tutti gli stati</option>
            <option value="valid">Validi (completati e incassati)</option>
            <option value="invalid">Non validi</option>
            {PURCHASE_STATUSES.map((s) => <option key={s} value={s}>{purchaseStatus(s).label}</option>)}
          </select>
        </label>
        <label className="an-field"><span>Dal</span><input type="date" value={effective.from} onChange={(e) => change({ from: e.target.value, page: 1 })} /></label>
        <label className="an-field"><span>Al</span><input type="date" value={effective.to} onChange={(e) => change({ to: e.target.value, page: 1 })} /></label>
        <label className="an-field"><span>Ordine</span>
          <select value={effective.sort} onChange={(e) => change({ sort: e.target.value })}>
            <option value="desc">Dal più recente</option><option value="asc">Dal meno recente</option>
          </select>
        </label>
      </div>

      {!purchases ? (
        list.failed ? <ErrorState onRetry={load}>Non sono riuscito a leggere gli acquisti.</ErrorState> : <LoadingList />
      ) : page.total === 0 ? (
        <EmptyState title={purchases.length ? "Nessun acquisto trovato" : "Ancora nessun acquisto"} action={purchases.length ? <button type="button" className="an-btn" onClick={clearFilters}>Azzera filtri</button> : null}>
          {purchases.length ? (effective.query ? `Nessun risultato per «${effective.query}».` : "Nessun acquisto corrisponde ai filtri.") : "Gli acquisti compariranno qui appena arrivano."}
        </EmptyState>
      ) : (
        <>
          <DataList caption="Acquisti" columns={columns} rows={page.rows} getKey={(p) => p.id} secondary={(p) => p.payer_email} onRowClick={(p) => setSelectedId(p.id)} />
          <Pager page={page} onPage={(n) => change({ page: n })} pageSize={effective.pageSize} onPageSize={(n) => change({ pageSize: n, page: 1 })} />
        </>
      )}

      <DetailPanel open={Boolean(current)} onOpenChange={(o) => !o && setSelectedId(null)} title={current ? `${current.payer_name ?? ""} ${current.payer_surname ?? ""}` : ""} description="Dettaglio acquisto">
        {current ? (
          <>
            <Facts items={[
              ["Stato", purchaseStatus(current.status).label], ["Pagamento", current.capture_status ? `Incasso: ${current.capture_status}` : "—"],
              ["Email", current.payer_email], ["Data", formatDateTime(current.timestamp)],
              ["Importo lordo", eur(current.amount_total)], ["Commissione PayPal", eur(current.paypal_fee)], ["Netto", eur(current.net_amount)],
              ["Evento", titles[current.ref_id] ?? current.ref_id], ["Metodo", current.payment_method], ["Tipo", current.type],
              ["Origine", isManualPurchase(current) ? "Inserito a mano" : "Sito / PayPal"], ["ID acquisto", current.id], ["ID transazione", current.transaction_id], ["ID ordine", current.order_id],
            ]} />
            <div className="an-link-row">
              {current.ref_id ? <Link href={`/admin-next/events?event=${encodeURIComponent(current.ref_id)}`}>Vai all&apos;evento</Link> : null}
              {current.ref_id ? <Link href={`/admin-next/participants?event=${encodeURIComponent(current.ref_id)}`}>Partecipanti dell&apos;evento</Link> : null}
              {current.order_id && !isManualPurchase(current) ? <Link href={`/admin-next/more/orders?purchase=${encodeURIComponent(current.id)}#refund-preview`}>Anteprima rimborso PayPal</Link> : null}
            </div>
            <section aria-labelledby="an-linked-h">
              <h2 id="an-linked-h">Partecipanti collegati</h2>
              {people.failed && people.data != null ? <StaleNotice onRetry={people.refresh} busy={people.refreshing} /> : null}
              {linkedFailed ? (
                <p className="an-note" role="alert">Non sono riuscito a leggere i partecipanti collegati. <button type="button" className="an-btn" onClick={() => people.refresh()}>Riprova</button></p>
              ) : linked === null ? <p>Carico…</p> : linked.length === 0 ? <p>Nessun partecipante collegato a questo acquisto.</p> : (
                <ul className="an-list">{linked.map((p) => <li key={p.id} className="an-card"><span className="an-card-main an-cell-main"><b>{p.name} {p.surname}</b><small>{p.email}</small></span></li>)}</ul>
              )}
            </section>
            <section className="an-box" aria-labelledby="an-status-h">
              <h2 id="an-status-h">Cambia lo stato</h2>
              <p>Il cambio è solo registrato qui: non rimborsa né incassa su PayPal e non modifica i partecipanti.</p>
              <label className="an-field"><span>Nuovo stato</span>
                <select value={nextStatus} onChange={(e) => setNextStatus(e.target.value)}>
                  {PURCHASE_STATUSES.map((s) => <option key={s} value={s}>{purchaseStatus(s).label}</option>)}
                </select>
              </label>
              <div className="an-actions"><button type="button" className="an-btn primary" disabled={!nextStatus || nextStatus === String(current.status).toUpperCase()} onClick={() => setConfirm(true)}>Cambia stato…</button></div>
            </section>
          </>
        ) : null}
      </DetailPanel>

      <ManualPurchaseSheet open={manualOpen} onOpenChange={setManualOpen} events={events} onCreated={async () => { data.purchasesChanged(); await load() }} />
      <RecoverOrderSheet open={recoverOpen} onOpenChange={setRecoverOpen} onRecovered={async () => { data.purchasesChanged({ alsoPeople: true }); await load() }} />

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Cambiare lo stato dell'acquisto?"
        confirmLabel="Cambia stato"
        onConfirm={async () => { const id = current.id; unwrap(await updatePurchaseStatus(id, nextStatus)); data.patchPurchaseStatus(id, nextStatus) }}
      >
        <p>{current ? `Da «${purchaseStatus(current.status).label}» a «${purchaseStatus(nextStatus).label}». ` : ""}Non rimborsa né incassa su PayPal e non cambia i partecipanti.</p>
      </ConfirmDialog>
    </>
  )
}

export default function PurchasesPage() {
  return <Suspense fallback={<LoadingList />}><PurchasesScreen /></Suspense>
}
