"use client"

import { Suspense, useCallback, useEffect, useMemo, useState } from "react"
import { useSearchParams } from "next/navigation"
import * as Dialog from "@radix-ui/react-dialog"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { DataList } from "@/components/admin-next/DataList"
import { Pager } from "@/components/admin-next/Pager"
import { StatusLabel } from "@/components/admin-next/StatusLabel"
import { EmptyState, ErrorState, LoadingList, StaleNotice } from "@/components/admin-next/States"
import { MembershipForm } from "@/components/admin-next/MembershipForm"
import { MembershipPanel } from "@/components/admin-next/MembershipPanel"
import { MembershipSettings } from "@/components/admin-next/MembershipSettings"
import { useAdminData, useAdminList, useNextEvents } from "@/hooks/use-admin-list"
import { useAdminFilters } from "@/hooks/use-admin-filters"
import { createMembership, getMembershipPrice, getMembershipsReport, getWalletModel, mergeMemberships, updateMembership } from "@/services/admin/memberships"
import { downloadAsExcel } from "@/lib/excel"
import { unwrap } from "@/lib/admin-next/api"
import { mergeWalletNotice } from "@/lib/membership-merge.cjs"
import { formatEuro } from "@/lib/admin-next/format"
import { paginate } from "@/lib/admin-next/list"
import { MEMBERSHIP_FILTER_DEFAULTS, SORT_OPTIONS, filterMemberships, honoraryExportRows, isValid, listExportRows, membershipStats, sortMemberships, walletModelMissing } from "@/lib/admin-next/memberships"

const thisYear = new Date().getFullYear()
const YEARS = Array.from({ length: Math.max(1, thisYear + 1 - 2024 + 1) }, (_, i) => String(thisYear + 1 - i))
const toast = (detail) => window.dispatchEvent(new CustomEvent("errorToast", { detail }))

function ReportDialog({ open, onOpenChange, events }) {
  const [eventId, setEventId] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => { if (open) { setError(""); setEventId((id) => id || events[0]?.id || "") } }, [open, events])

  async function run() {
    setBusy(true)
    setError("")
    try {
      const res = unwrap(await getMembershipsReport(eventId))
      const ev = events.find((e) => e.id === eventId)
      const label = ev ? (ev.date ? `${ev.title} (${ev.date})` : ev.title) : eventId
      const rows = (res?.rows || []).map((r) => ({
        "Data iscrizione": r.data_iscrizione || "", Nome: r.name || "", Cognome: r.surname || "", Email: r.email || "",
        Associato: r.associato || "", "Netto pagato": r.netto_pagato ?? "", "Quota variabile": r.quota_variabile ?? "",
      }))
      const summary = [{ Evento: label, "Nuovi associati": res?.new_associates_count ?? 0, "Associati gia registrati": res?.existing_associates_count ?? 0, "Totale netto incassato": res?.total_net_collected ?? 0 }]
      await downloadAsExcel(`associati_evento_${label.replace(/\s+/g, "_").replace(/[^a-zA-Z0-9_-]/g, "")}.xlsx`, [{ name: "Riepilogo", rows: summary }, { name: "Associati", rows }])
      onOpenChange(false)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <Dialog.Portal>
        <Dialog.Overlay className="an-tokens an-overlay" />
        <Dialog.Content className="an-tokens an-modal" aria-describedby={undefined}>
          <div className="an-sheet-head"><Dialog.Title asChild><h2>Report soci per evento</h2></Dialog.Title><Dialog.Close className="an-btn" disabled={busy}>Chiudi</Dialog.Close></div>
          <div className="an-sheet-body">
            <label className="an-field"><span>Evento</span>
              <select value={eventId} onChange={(e) => setEventId(e.target.value)}>{events.map((e) => <option key={e.id} value={e.id}>{e.title}{e.date ? ` (${e.date})` : ""}</option>)}</select>
            </label>
            {error ? <p className="an-err" role="alert" style={{ color: "var(--an-red)", fontWeight: 700 }}>{error}</p> : null}
            <div className="an-actions">
              <button type="button" className="an-btn primary" disabled={!eventId || busy} onClick={run}>{busy ? "Preparo…" : "Scarica Excel"}</button>
              <button type="button" className="an-btn" disabled={busy} onClick={() => onOpenChange(false)}>Annulla</button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function MembershipsScreen() {
  const params = useSearchParams()
  const { events } = useNextEvents()
  const data = useAdminData()
  const { filters, update, reset, ready } = useAdminFilters("memberships", { ...MEMBERSHIP_FILTER_DEFAULTS, year: String(thisYear) })
  const [price, setPrice] = useState(null)
  const [selectedId, setSelectedId] = useState(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [updated, setUpdated] = useState(null)
  const clearUpdated = useCallback(() => setUpdated(null), [])
  const [form, setForm] = useState({ open: false, member: null })
  const [settings, setSettings] = useState(false)
  const [noWalletModel, setNoWalletModel] = useState(false)
  // On opening, and again after the settings close (the model may have just been set).
  useEffect(() => {
    if (settings) return undefined
    let live = true
    getWalletModel().then((res) => { if (live) setNoWalletModel(walletModelMissing(res)) }).catch(() => {})
    return () => { live = false }
  }, [settings])
  const [report, setReport] = useState(false)

  const year = filters.year || String(thisYear)

  const list = useAdminList("memberships", ready ? year : "")
  const members = list.data
  const load = list.refresh

  useEffect(() => {
    if (!ready) return
    getMembershipPrice(year).then((res) => setPrice(!res?.error && Number.isFinite(Number(res?.price)) ? Number(res.price) : null)).catch(() => setPrice(null))
  }, [ready, year])

  // /memberships?id=<id> (from a participant) opens that card, even if it is not in this year's list.
  const wanted = params.get("id")
  useEffect(() => { if (wanted) setSelectedId(wanted) }, [wanted])

  const filtered = useMemo(() => (members ? sortMemberships(filterMemberships(members, filters), filters.sort) : []), [members, filters])
  const stats = useMemo(() => membershipStats(filtered, price), [filtered, price])
  const page = paginate(filtered, filters.page, filters.pageSize)
  const active = filters.status !== "all" || filters.notSent || filters.query.trim() !== ""
  // A card changed in the detail panel (it already holds the fresh card): update that row only.
  const panelChanged = async (info) => {
    if (info?.removed) data.dropMembership(info.id)
    else if (info?.member) data.applyMembership(info.member)
    else await data.syncMembership(info?.id)
  }

  async function save(payload) {
    if (form.member) {
      const res = await updateMembership(form.member.id, payload)
      if (res?.status === 409 && res?.mergeable) {
        const err = new Error(res.error)
        err.conflict = { sourceId: res.conflicting_id, targetId: form.member.id, name: res.conflicting_name, preview: res.merge_preview }
        throw err
      }
      unwrap(res)
      const row = await data.syncMembership(form.member.id)
      if (row) setUpdated({ id: row.id, member: row })
      else setRefreshKey((k) => k + 1) // the card could not be re-read: the panel reloads it
    } else {
      const created = unwrap(await createMembership(payload))
      if (created?.id) await data.syncMembership(created.id)
      else await load()
    }
  }

  async function merge(conflict, choices = {}) {
    const result = unwrap(await mergeMemberships(conflict.sourceId, conflict.targetId, choices))
    const notice = mergeWalletNotice(result)
    if (notice) toast(notice)
    data.dropMembership(conflict.sourceId)
    data.purchasesChanged({ alsoPeople: true }) // the merge moves purchases and participants to the kept card
    await data.syncMembership(conflict.targetId)
    setRefreshKey((k) => k + 1)
  }

  const columns = [
    { key: "name", label: "Socio", primary: true, render: (m) => `${m.name ?? ""} ${m.surname ?? ""}`.trim() || "—" },
    { key: "years", label: "Anni", render: (m) => ((m.membership_years || []).length ? (m.membership_years || []).join(", ") : "—"), phoneLabel: "Anni" },
    { key: "valid", label: "Validità", render: (m) => (isValid(m) ? <StatusLabel tone="ok">Fino al {m.end_date}</StatusLabel> : <StatusLabel tone="bad">Scaduta</StatusLabel>) },
    { key: "events", label: "Eventi", render: (m) => String((m.attended_events || []).length), phoneLabel: "Eventi" },
    { key: "sent", label: "Tessera", render: (m) => (m.membership_sent ? <StatusLabel tone="ok">Inviata</StatusLabel> : <StatusLabel tone="todo">Non inviata</StatusLabel>) },
  ]

  const exportMenu = (
    <details className="an-menu">
      <summary className="an-btn">Esporta</summary>
      <div role="menu">
        <button type="button" disabled={!filtered.length} onClick={() => downloadAsExcel(`membri_${Date.now()}.xlsx`, [{ name: "Membri", rows: listExportRows(filtered) }])}>Excel (elenco filtrato)</button>
        <button type="button" disabled={!(members ?? []).some((m) => !m.purchase_id)} onClick={() => downloadAsExcel("membri_onorari.xlsx", [{ name: "Membri onorari", rows: honoraryExportRows(members ?? [], events) }])}>Excel soci onorari</button>
        <button type="button" onClick={() => setReport(true)}>Report soci per evento…</button>
      </div>
    </details>
  )

  return (
    <>
      <PageHeader
        title="Tessere"
        description="Soci, validità, rinnovi e wallet."
        actions={
          <>
            <label className="an-field an-picker"><span className="an-sr">Anno</span>
              <select aria-label="Anno" value={year} onChange={(e) => update({ year: e.target.value, page: 1 })}>{YEARS.map((y) => <option key={y} value={y}>{y}</option>)}</select>
            </label>
            <button type="button" className="an-btn" onClick={() => setSettings(true)}>Impostazioni</button>
            <button type="button" className="an-btn primary" onClick={() => setForm({ open: true, member: null })}>Nuovo socio</button>
          </>
        }
      />
      {noWalletModel ? <p className="an-note" role="alert">Modello Wallet Pass2U non configurato: i wallet pass non si possono creare. <button type="button" className="an-btn" onClick={() => setSettings(true)}>Apri le impostazioni</button></p> : null}
      <dl className="an-figures" aria-label="Riepilogo dell'elenco">
        <div><dt>Soci</dt><dd>{stats.total}</dd></div>
        <div><dt>Validi</dt><dd>{stats.valid}</dd></div>
        <div><dt>Onorari</dt><dd>{stats.honorary}</dd></div>
        <div><dt>Stima tesseramenti</dt><dd>{stats.estimated != null ? formatEuro(stats.estimated) : "—"}</dd></div>
      </dl>
      <div className="an-toolbar">
        <label className="an-field grow"><span>Cerca</span><input type="search" value={filters.query} onChange={(e) => update({ query: e.target.value, page: 1 })} placeholder="Nome, cognome, email o telefono" /></label>
        <label className="an-field"><span>Stato</span>
          <select value={filters.status} onChange={(e) => update({ status: e.target.value, page: 1 })}>
            <option value="all">Tutti</option><option value="valid">Validi</option><option value="expired">Scaduti</option><option value="honorary">Onorari</option>
          </select>
        </label>
        <label className="an-field"><span>Ordine</span>
          <select value={filters.sort} onChange={(e) => update({ sort: e.target.value })}>{SORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
        </label>
        <label className="an-check"><input type="checkbox" checked={filters.notSent} onChange={(e) => update({ notSent: e.target.checked, page: 1 })} /> Solo senza tessera inviata</label>
        {exportMenu}
        {active ? <button type="button" className="an-btn" onClick={reset}>Azzera filtri</button> : null}
      </div>

      {list.failed && members ? <StaleNotice onRetry={load} busy={list.refreshing} /> : null}
      {list.failed && !members ? <ErrorState onRetry={load}>I soci non si sono caricati.</ErrorState>
        : !members || !ready ? <LoadingList />
        : page.total === 0 ? <EmptyState title={members.length ? "Nessun socio trovato" : `Nessun socio nel ${year}`} action={active ? <button type="button" className="an-btn" onClick={reset}>Azzera filtri</button> : null}>{members.length ? "Cambia la ricerca o i filtri." : "Cambia anno o aggiungi un socio."}</EmptyState>
        : (
          <>
            <DataList caption="Soci" columns={columns} rows={page.rows} getKey={(m) => m.id} secondary={(m) => m.email} onRowClick={(m) => setSelectedId(m.id)} />
            <Pager page={page} onPage={(n) => update({ page: n })} pageSize={filters.pageSize} onPageSize={(n) => update({ pageSize: n, page: 1 })} />
          </>
        )}

      <MembershipPanel id={selectedId} refreshKey={refreshKey} updated={updated} onUpdatedUsed={clearUpdated} onClose={() => setSelectedId(null)} onEdit={(m) => setForm({ open: true, member: m })} onChanged={panelChanged} />
      <MembershipForm open={form.open} onOpenChange={(o) => setForm((f) => ({ ...f, open: o }))} member={form.member} onSubmit={save} onMerge={merge} />
      <MembershipSettings open={settings} onOpenChange={setSettings} year={year} onPriceChange={setPrice} />
      <ReportDialog open={report} onOpenChange={setReport} events={events} />
    </>
  )
}

export default function MembershipsPage() {
  return <Suspense fallback={<LoadingList />}><MembershipsScreen /></Suspense>
}
