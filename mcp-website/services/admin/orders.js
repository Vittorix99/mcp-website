import { endpoints } from "@/config/endpoints"
import { safeFetch } from "@/lib/fetch"

function fetchOrderView(parameters) {
  const params = new URLSearchParams(parameters)
  return safeFetch(`${endpoints.admin.recoverOrderEvent}?${params}`, "GET")
}

export function getActiveOrders(eventId) {
  return fetchOrderView({ view: "active_orders", event_id: eventId })
}

export function getOrderPayPalStatus(eventId, orderId) {
  return fetchOrderView({ view: "active_orders", event_id: eventId, order_id: orderId })
}

export function previewPayPalRefund(purchaseId) {
  return fetchOrderView({ view: "refund_preview", purchase_id: purchaseId })
}
