"use client"

import { initialOptions, isFakePayment } from "@/config/paypal"
import { PayPalScriptProvider, PayPalButtons } from "@paypal/react-paypal-js"
import { useMemo, useState } from "react"
import { createOrder, onApprove } from "@/services/paypal"
import { toast } from "sonner"
import { PaymentSuccessDialog } from "@/components/pages/modals/PayPalModal"
import { Loader2, AlertCircle } from "lucide-react"
import { analytics } from "@/config/firebase"
import { logEvent } from "firebase/analytics"
import { resolvePurchaseMode } from "@/config/events-utils"

export function PayPalSection({ event, cart, purchaseMode, disabled = false }) {
  const [showSuccess, setShowSuccess] = useState(false)
  const [isProcessing, setProcessing] = useState(false)
  const [orderError, setOrderError] = useState(null)
  const [locked, setLocked] = useState(false)

  const effectiveMode = useMemo(() => purchaseMode || resolvePurchaseMode(event), [purchaseMode, event])
  const extractErrorMessage = (payload, fallback) =>
    Array.isArray(payload?.messages) && payload.messages.length
      ? payload.messages.join(" ")
      : payload?.message || payload?.error || fallback

  const handleCreateOrder = async () => {
    setProcessing(true)
    setOrderError(null)

    if (analytics) {
      logEvent(analytics, "start_payment", {
        method: "unknown",
        event_id: event?.id || "unknown",
        total: cart?.total || 0,
        source: "create_order",
        purchase_mode: effectiveMode,
      })
    }

    try {
      const order = await createOrder({ cart })

      if (order?.error) {
        const message = extractErrorMessage(order, "Errore nella creazione dell'ordine.")
        setOrderError(message)
        toast.error(message)
        throw new Error(message)
      }

      const orderId = order?.id || order?.orderId || order?.result?.id || order?.data?.id
      if (orderId && typeof orderId === "string") {
        return orderId
      }

      const msg = "Risposta inattesa dal server: ID ordine mancante."
      setOrderError(msg)
      toast.error(msg)
      throw new Error(msg)
    } catch (err) {
      console.error("Order creation failed:", err)
      const message = err?.message || "Errore sconosciuto durante la creazione dell'ordine."
      setOrderError(message)
      toast.error(message)
      throw err
    } finally {
      setProcessing(false)
    }
  }

  const handleApprove = async (data, actions) => {
    setProcessing(true)
    try {
      const res = await onApprove(data.orderID)

      if (res?.purchase_id) {
        if (analytics) {
          logEvent(analytics, "payment_successful", {
            method: res.payment_method || data?.fundingSource || "unknown",
            purchase_id: res.purchase_id,
            event_id: event?.id || "unknown",
            total: cart?.total || 0,
            purchase_mode: effectiveMode,
          })
        }
        setShowSuccess(true)
        setLocked(true)
        return
      }

      if (res?.error) {
        const message = extractErrorMessage(res, "Pagamento non completato.")
        toast.error(message)
        if (analytics) {
          logEvent(analytics, "payment_failed", {
            method: data?.fundingSource || "unknown",
            reason: res?.error,
            event_id: event?.id || "unknown",
            total: cart?.total || 0,
            purchase_mode: effectiveMode,
          })
        }
        if (res?.error === "payment_not_completed" && actions?.restart) actions.restart()
        return
      }

      if (res?.details?.[0]) {
        if (analytics) {
          logEvent(analytics, "payment_failed", {
            method: data?.fundingSource || "unknown",
            reason: res.details[0].issue || "unknown",
            event_id: event?.id || "unknown",
            total: cart?.total || 0,
            purchase_mode: effectiveMode,
          })
        }
        toast.error(res.details[0].description || "Errore durante il pagamento.")
        if (res.details[0].issue === "INSTRUMENT_DECLINED" && actions?.restart) actions.restart()
        return
      }

      toast.error("Pagamento non confermato. Riprova.")
    } catch (err) {
      console.error(err)
      toast.error("Si è verificato un errore durante il pagamento. Riprova.")
    } finally {
      setProcessing(false)
    }
  }

  const totalLabel = typeof cart?.total === "number" && !isNaN(cart.total) ? `${cart.total.toFixed(2)}€` : "0.00€"

  const handleFakePayment = async () => {
    if (disabled || isProcessing || locked) return
    try {
      const orderID = await handleCreateOrder()
      await handleApprove({ orderID, fundingSource: "fake" })
    } catch {
      // Existing handlers show creation/capture failures to the user.
    }
  }

  return (
    <div className="evp-pay">
      <div className="evp-total">
        <span className="evp-total-label">Totale</span>
        <span className="evp-total-value">{totalLabel}</span>
      </div>

      {isFakePayment ? (
        <div>
          {orderError && <p role="alert" className="evp-pay-error">{orderError}</p>}
          <button
            type="button"
            onClick={handleFakePayment}
            disabled={disabled || isProcessing || locked}
            className="btn fill evp-pay-fake"
          >
            {isProcessing ? "Elaborazione..." : "Conferma pagamento simulato"}
          </button>
        </div>
      ) : (
      <PayPalScriptProvider options={initialOptions}>
        {isProcessing && (
          <div className="evp-pay-busy">
            <Loader2 style={{ width: 20, height: 20 }} className="animate-spin" />
            <span className="evp-pay-busy-text">
              Elaborazione...
            </span>
          </div>
        )}

        {orderError && (
          <div className="evp-pay-error">
            <AlertCircle style={{ width: 18, height: 18, marginRight: 8 }} />
            <span>{orderError}</span>
          </div>
        )}

        <PayPalButtons
          style={{ shape: "rect", layout: "vertical", color: "blue", label: "pay" }}
          createOrder={handleCreateOrder}
          onApprove={handleApprove}
          onClick={(data, actions) => {
            if (analytics) {
              logEvent(analytics, "start_payment", {
                method: data?.fundingSource || "unknown",
                event_id: event?.id || "unknown",
                total: cart?.total || 0,
                source: "paypal_button",
                purchase_mode: effectiveMode,
              })
            }
            return actions.resolve()
          }}
          disabled={disabled || isProcessing || locked}
        />
      </PayPalScriptProvider>
      )}

      <p className="evp-terms">
        Procedendo con il pagamento, accetti i nostri&nbsp;
        <a
          href="https://www.iubenda.com/termini-e-condizioni/78147975"
          className="evp-link"
        >
          Termini e Condizioni
        </a>
      </p>

      <PaymentSuccessDialog open={showSuccess} onOpenChange={setShowSuccess} purchaseMode={effectiveMode} />
    </div>
  )
}
