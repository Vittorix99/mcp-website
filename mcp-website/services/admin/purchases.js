// services/admin/purchases.js

import { safeFetch } from "@/lib/fetch";
import { endpoints } from "@/config/endpoints";

export async function getAllPurchases(eventId) {
  const url = eventId
    ? `${endpoints.admin.getAllPurchases}?event_id=${encodeURIComponent(eventId)}`
    : endpoints.admin.getAllPurchases;
  return safeFetch(url, "GET");
}

export async function getPurchase() {
  return safeFetch(endpoints.admin.getPurchase, "GET");
}
export async function getPurchaseById(purchase_id) {
  const url = `${endpoints.admin.getPurchase}?id=${purchase_id}`;
  return safeFetch(url, "GET");
}

export async function createPurchase(data) {
  return safeFetch(endpoints.admin.createPurchase, "POST", data);
}

export async function updatePurchaseStatus(purchase_id, status) {
  return safeFetch(endpoints.admin.updatePurchaseStatus, "POST", { purchase_id, status });
}

export async function deletePurchase(purchase_id) {
  return safeFetch(endpoints.admin.deletePurchase, "DELETE", { purchase_id });
}

// Verifies a PayPal order that was already paid and saves it. It never charges or refunds.
export async function recoverOrderEvent(order_id) {
  return safeFetch(endpoints.admin.recoverOrderEvent, "POST", { order_id });
}
