"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { DetailPanel, Facts } from "@/components/admin-next/DetailPanel"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { StatusLabel } from "@/components/admin-next/StatusLabel"
import { ErrorState } from "@/components/admin-next/States"
import { createWalletPass, deleteMembership, getMembershipById, getMembershipEvents, getMembershipPurchases, invalidateWalletPass, renewMembership, sendMembershipCard } from "@/services/admin/memberships"
import { listOrFailed, unwrap } from "@/lib/admin-next/api"
import { formatEuro } from "@/lib/admin-next/format"
import { isValid, memberPurchases } from "@/lib/admin-next/memberships"

const day = (iso) => {
  const d = new Date(iso)
  return iso && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("it-IT") : "—"
}
const TYPE = { membership: "Tessera", event: "Evento", event_and_membership: "Tessera ed evento" }

// Detail of one card: facts, actions, renewals, purchases and events attended.
export function MembershipPanel({ id, refreshKey = 0, updated = null, onUpdatedUsed, onClose, onEdit, onChanged }) {
  const [member, setMember] = useState(null)
  const [purchases, setPurchases] = useState([])
  const [purchasesFailed, setPurchasesFailed] = useState(false)
  const [events, setEvents] = useState([])
  const [eventsFailed, setEventsFailed] = useState(false)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState("")
  const [note, setNote] = useState("")
  const [confirm, setConfirm] = useState("") // "renew" | "delete"
  const [purchaseType, setPurchaseType] = useState("")
  const [newestFirst, setNewestFirst] = useState(true)

  const load = useCallback(async () => {
    if (!id) return null
    setFailed(false)
    try {
      const [base, p, e] = await Promise.all([getMembershipById(id), getMembershipPurchases(id), getMembershipEvents(id)])
      unwrap(base)
      setMember(base)
      const purchasesRes = listOrFailed(p)
      setPurchasesFailed(purchasesRes.failed)
      setPurchases(purchasesRes.items)
      const eventsRes = listOrFailed(e)
      setEventsFailed(eventsRes.failed)
      setEvents(eventsRes.items)
      return base
    } catch {
      setFailed(true)
      return null
    }
  }, [id])

  useEffect(() => { setMember(null); setNote(""); setPurchaseType(""); setNewestFirst(true) }, [id])
  // `updated` = the card was edited elsewhere and `{ id, member }` is its fresh state: only the card is replaced,
  // its renewals, purchases and events did not change. `refreshKey` changes when more than that changed (a merge).
  // Used once: left in place it would overwrite a newer read when the card is reopened.
  useEffect(() => {
    if (!updated) return
    if (updated.member && updated.id === id) setMember(updated.member)
    onUpdatedUsed?.()
  }, [updated, id, onUpdatedUsed])

  useEffect(() => { load() }, [load, refreshKey])

  async function run(key, fn, okText) {
    setBusy(key)
    setNote("")
    try { await fn(); setNote(okText); const fresh = await load(); await onChanged?.({ id, member: fresh }) } catch (e) { setNote(e.message) } finally { setBusy("") }
  }

  const sorted = [...(member?.renewals ?? [])].sort((a, b) => b.year - a.year)
  const valid = member ? isValid(member) : false
  const shownPurchases = memberPurchases(purchases, { type: purchaseType, newestFirst })

  return (
    <>
      <DetailPanel open={Boolean(id)} onOpenChange={(o) => !o && onClose()} title={member ? `${member.name ?? ""} ${member.surname ?? ""}`.trim() : "Socio"} description="Scheda socio">
        {failed ? <ErrorState onRetry={load}>La scheda non si è caricata.</ErrorState> : !member ? <p aria-busy="true">Caricamento…</p> : (
          <div className="an-stack">
            <Facts items={[
              ["Email", member.email],
              ["Telefono", member.phone || "—"],
              ["Data di nascita", member.birthdate || "—"],
              ["Iscrizione", day(member.start_date)],
              ["Validità", valid ? <StatusLabel key="v" tone="ok">Fino al {member.end_date}</StatusLabel> : <StatusLabel key="v" tone="bad">Scaduta</StatusLabel>],
              ["Tessera inviata", member.membership_sent ? <StatusLabel key="s" tone="ok">Sì</StatusLabel> : <StatusLabel key="s" tone="todo">No</StatusLabel>],
              ["ID", member.id],
            ]} />
            <div className="an-actions">
              <button type="button" className="an-btn" onClick={() => onEdit(member)}>Modifica</button>
              <button type="button" className="an-btn" disabled={Boolean(busy)} onClick={() => run("send", async () => unwrap(await sendMembershipCard({ membership_id: id })), "Tessera inviata.")}>{busy === "send" ? "Invio…" : "Invia tessera"}</button>
              <button type="button" className="an-btn primary" disabled={Boolean(busy)} onClick={() => setConfirm("renew")}>Rinnova per quest&apos;anno</button>
              {member.purchase_id ? <Link className="an-btn" href={`/admin-next/purchases?q=${encodeURIComponent(member.purchase_id)}`}>Vai all&apos;acquisto</Link> : null}
            </div>
            {member.wallet_url ? (
              <p><a href={member.wallet_url} target="_blank" rel="noreferrer">Apri il wallet</a>{member.wallet_pass_id ? <small> ({member.wallet_pass_id})</small> : null}{" "}
                <button type="button" className="an-btn danger" disabled={Boolean(busy)} onClick={() => setConfirm("wallet-off")}>Invalida wallet pass</button></p>
            ) : (
              <div className="an-note">
                <b>Wallet pass non creato.</b>{" "}
                <button type="button" className="an-btn" disabled={Boolean(busy)} onClick={() => run("wallet", async () => unwrap(await createWalletPass(id)), "Wallet pass creato.")}>{busy === "wallet" ? "Creo…" : "Crea wallet pass"}</button>
              </div>
            )}
            {note ? <p role="status" className="an-note">{note}</p> : null}

            <section className="an-box" aria-label="Storico rinnovi">
              <h3 style={{ fontSize: "1rem" }}>Storico rinnovi ({sorted.length})</h3>
              {sorted.length ? sorted.map((r, i) => (
                <p key={`${r.year}-${i}`}><b>{r.year}</b> · dal {day(r.start_date)} al {r.end_date || "—"} · {r.fee != null ? formatEuro(r.fee) : "—"}{" "}
                  {r.purchase_id ? <Link href={`/admin-next/purchases?q=${encodeURIComponent(r.purchase_id)}`}>acquisto</Link> : null}</p>
              )) : <p>Nessun rinnovo registrato.</p>}
            </section>
            <section className="an-box" aria-label="Acquisti">
              <h3 style={{ fontSize: "1rem" }}>Acquisti ({shownPurchases.length})</h3>
              {purchases.length ? (
                <div className="an-toolbar">
                  <label className="an-field grow"><span>Tipo di acquisto</span><select value={purchaseType} onChange={(e) => setPurchaseType(e.target.value)}><option value="">Tutti</option>{Object.entries(TYPE).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                  <button type="button" className="an-btn" onClick={() => setNewestFirst((v) => !v)}>{newestFirst ? "Prima i più recenti" : "Prima i più vecchi"}</button>
                </div>
              ) : null}
              {purchasesFailed ? <p className="an-note" role="alert">Acquisti: non disponibili, riprova.</p> : shownPurchases.length ? shownPurchases.map((p) => (
                <p key={p.id ?? p.transaction_id}>{TYPE[p.type] ?? p.type ?? "—"} · {p.amount_total != null ? formatEuro(Number(p.amount_total)) : "—"} · {day(p.timestamp)}{" "}
                  {p.id ? <Link href={`/admin-next/purchases?q=${encodeURIComponent(p.id)}`}>apri</Link> : null}</p>
              )) : <p>{purchases.length ? "Nessun acquisto di questo tipo." : "Nessun acquisto."}</p>}
            </section>
            <section className="an-box" aria-label="Eventi partecipati">
              <h3 style={{ fontSize: "1rem" }}>Eventi partecipati ({events.length})</h3>
              {eventsFailed ? <p className="an-note" role="alert">Eventi: non disponibili, riprova.</p> : events.length ? events.map((e) => (
                <p key={e.id}><Link href={`/admin-next/events/${e.id}`}>{e.title}</Link> · {e.date ?? "—"}</p>
              )) : <p>Nessun evento.</p>}
            </section>
            <div className="an-actions"><button type="button" className="an-btn danger" disabled={Boolean(busy)} onClick={() => setConfirm("delete")}>Elimina socio</button></div>
          </div>
        )}
      </DetailPanel>
      <ConfirmDialog open={confirm === "renew"} onOpenChange={(o) => !o && setConfirm("")} title="Rinnovare il tesseramento?" confirmLabel="Rinnova"
        onConfirm={async () => { unwrap(await renewMembership(id)); setNote("Rinnovo completato."); const fresh = await load(); await onChanged?.({ id, member: fresh }) }}>
        Il socio viene rinnovato per l&apos;anno corrente.
      </ConfirmDialog>
      <ConfirmDialog open={confirm === "wallet-off"} onOpenChange={(o) => !o && setConfirm("")} title="Invalidare il wallet pass?" danger confirmLabel="Invalida pass"
        onConfirm={async () => { const res = unwrap(await invalidateWalletPass(id)); setNote(res?.message || "Wallet pass invalidato."); const fresh = await load(); await onChanged?.({ id, member: fresh }) }}>
        Il pass nel wallet del socio smette di funzionare e il link viene tolto dalla scheda. Puoi crearne uno nuovo dopo.
      </ConfirmDialog>
      <ConfirmDialog open={confirm === "delete"} onOpenChange={(o) => !o && setConfirm("")} title="Eliminare il socio?" danger confirmLabel="Elimina socio"
        onConfirm={async () => { unwrap(await deleteMembership(id)); await onChanged?.({ id, removed: true }); onClose() }}>
        Stai per eliminare {member ? `${member.name ?? ""} ${member.surname ?? ""}`.trim() : "il socio"}. Il server può rifiutare se ci sono dati da conservare.
      </ConfirmDialog>
    </>
  )
}
