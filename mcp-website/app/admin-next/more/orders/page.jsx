"use client"

import { Suspense, useEffect, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { useNextEvents } from "@/hooks/use-admin-list"
import { unwrap } from "@/lib/admin-next/api"
import { formatDateTime } from "@/lib/admin-next/format"
import { getActiveOrders, getOrderPayPalStatus, previewPayPalRefund } from "@/services/admin/orders"
import { recoverOrderEvent } from "@/services/admin/purchases"

function RefundPreview({ initialId }) {
  const [purchase, setPurchase] = useState(initialId)
  const [preview, setPreview] = useState(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)

  async function load(event) {
    event.preventDefault()
    if (!purchase.trim() || loading) return
    setLoading(true)
    setPreview(null)
    setError("")
    try {
      setPreview(unwrap(await previewPayPalRefund(purchase.trim())))
    } catch (problem) {
      setError(problem.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="an-box" id="refund-preview">
      <h2>Anteprima rimborso PayPal</h2>
      <p>Controlla importo, biglietti e tessere coinvolte. L’anteprima non avvia il rimborso.</p>
      <form className="an-actions" onSubmit={load}>
        <label>ID acquisto <input value={purchase} required maxLength={128} disabled={loading}
          onChange={event => { setPurchase(event.target.value); setPreview(null); setError("") }} /></label>
        <button type="submit" className="an-btn" disabled={loading || !purchase.trim()}>
          {loading ? "Verifica in corso…" : "Verifica rimborso"}
        </button>
      </form>
      {error && <p role="alert" className="an-err">{error}</p>}
      {preview && (
        <>
          <dl>
            <dt>Importo</dt><dd>{preview.amount ? `${preview.amount} ${preview.currency}` : "Da verificare"}</dd>
            <dt>Stato PayPal</dt><dd>{preview.paypal_status === "COMPLETED" ? "Cattura verificata" : "Da verificare"}</dd>
            <dt>Biglietti associati</dt><dd>{preview.participants_count}</dd>
            <dt>Ingressi registrati</dt><dd>{preview.checked_in_count}</dd>
            <dt>Tessere collegate all’acquisto</dt><dd>{preview.membership_count}</dd>
          </dl>
          {preview.blockers.length > 0 && <ul>{preview.blockers.map(reason => <li key={reason}>{reason}</li>)}</ul>}
        </>
      )}
    </section>
  )
}

function LinkedRefundPreview() {
  const purchaseId = useSearchParams().get("purchase") || ""
  return <RefundPreview key={purchaseId} initialId={purchaseId} />
}

export default function OrdersPage() {
  const { events, failed: eventsFailed, loading: eventsLoading } = useNextEvents()
  const [eventId, setEventId] = useState("")
  const [orders, setOrders] = useState(null)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [refresh, setRefresh] = useState(0)
  const [recovering, setRecovering] = useState(null)
  const [reading, setReading] = useState(null)
  const [statuses, setStatuses] = useState({})
  const busy = Boolean(recovering || reading)

  useEffect(() => {
    if (!eventId) return
    let cancelled = false
    getActiveOrders(eventId).then(response => {
      if (!cancelled) setOrders(unwrap(response))
    }).catch(problem => {
      if (!cancelled) setError(problem.message)
    })
    return () => { cancelled = true }
  }, [eventId, refresh])

  function reload() {
    setOrders(null)
    setError("")
    setRefresh(value => value + 1)
  }

  async function readPayPal(orderId) {
    if (busy) return
    setReading(orderId)
    setError("")
    try {
      const result = unwrap(await getOrderPayPalStatus(eventId, orderId))
      setStatuses(previous => ({ ...previous, [orderId]: result }))
    } catch (problem) {
      setError(problem.message)
    } finally {
      setReading(null)
    }
  }

  async function recover(orderId) {
    if (busy || !window.confirm("Verificare il pagamento su PayPal e recuperare l’ordine se risulta già pagato?")) return
    setRecovering(orderId)
    setNotice("")
    setError("")
    try {
      const result = unwrap(await recoverOrderEvent(orderId))
      if (!result?.purchase_id) throw new Error("Il server non ha restituito un acquisto.")
      setNotice("Ordine verificato e recuperato.")
      reload()
    } catch (problem) {
      setError(problem.message)
    } finally {
      setRecovering(null)
    }
  }

  return (
    <>
      <PageHeader title="Ordini" description="Prenotazioni attive e pagamenti da verificare."
        back={{ href: "/admin-next/more", label: "Altro" }} />
      <section className="an-box">
        <h2>Ordini attivi</h2>
        <div className="an-actions">
          <label>Evento <select value={eventId} disabled={eventsLoading || busy}
            onChange={event => { setOrders(null); setError(""); setNotice(""); setStatuses({}); setEventId(event.target.value) }}>
            <option value="">Scegli un evento</option>
            {events.map(event => <option key={event.id} value={event.id}>{event.title}</option>)}
          </select></label>
          <button type="button" className="an-btn" disabled={!eventId || busy} onClick={reload}>Aggiorna</button>
        </div>
        {eventsFailed && <p role="alert" className="an-err">Impossibile caricare gli eventi.</p>}
        {error && <p role="alert" className="an-err">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {eventId && !orders && !error && <p>Caricamento ordini…</p>}
        {orders && !orders.truncated && orders.orders.length === 0 && <p>Nessun ordine attivo per questo evento.</p>}
        {orders?.truncated && <p>Elenco limitato alle prime prenotazioni trovate.</p>}
        {orders?.orders.length > 0 && (
          <ul className="an-more">
            {orders.orders.map(order => (
              <li key={order.order_id}>
                <p><b>{order.order_id}</b> · {order.count ?? "—"} posti · {formatDateTime(order.created_at)}</p>
                <p>Stato registrato {order.order_status} · {order.hold_state === "capturing" ? "Pagamento in verifica" : "Posti riservati"}</p>
                {statuses[order.order_id] && (
                  <p role="status">PayPal {statuses[order.order_id].paypal_status}
                    {statuses[order.order_id].capture_statuses.length ? ` · Catture ${statuses[order.order_id].capture_statuses.join(", ")}` : " · Nessuna cattura visibile"}
                  </p>
                )}
                <div className="an-actions">
                  <button type="button" className="an-btn" disabled={busy} onClick={() => readPayPal(order.order_id)}>
                    {reading === order.order_id ? "Lettura in corso…" : "Leggi stato PayPal"}
                  </button>
                  {order.purchase_id && <Link className="an-btn" href={`/admin-next/purchases?q=${encodeURIComponent(order.purchase_id)}`}>Apri acquisto</Link>}
                  {order.hold_state === "capturing" && (
                    <button className="an-btn" type="button" disabled={busy} onClick={() => recover(order.order_id)}>
                      {recovering === order.order_id ? "Verifica in corso…" : "Verifica e recupera"}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Suspense><LinkedRefundPreview /></Suspense>
    </>
  )
}
