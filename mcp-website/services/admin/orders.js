import { endpoints } from "@/config/endpoints"
import { safeFetch } from "@/lib/fetch"

export function getActiveOrders(eventId) {
  return safeFetch(`${endpoints.admin.listActiveOrders}?event_id=${encodeURIComponent(eventId)}`, "GET")
}

export function getOrderPayPalStatus(eventId, orderId) {
  const params = new URLSearchParams({ event_id: eventId, order_id: orderId })
  return safeFetch(`${endpoints.admin.listActiveOrders}?${params}`, "GET")
}

export function previewPayPalRefund(purchaseId) {
  return safeFetch(`${endpoints.admin.previewPayPalRefund}?purchase_id=${encodeURIComponent(purchaseId)}`, "GET")
}
