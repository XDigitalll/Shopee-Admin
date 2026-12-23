import type { OrdersStatsResponse } from "./types";

export const RAW_ADMIN_ORDER_STATUSES = [
  "CREATED",
  "UNDER_REVIEW",
  "QUOTED",
  "APPROVED",
  "PENDING_PAYMENT",
  "PAYMENT_SUBMITTED",
  "PAYMENT_UNDER_REVIEW",
  "PAYMENT_REJECTED",
  "PAYMENT_ON_DELIVERY_PENDING",
  "PAID",
  "READY_FOR_FULFILLMENT",
  "PICKING",
  "PREPARING",
  "READY_FOR_DELIVERY",
  "TO_PURCHASE",
  "ORDERED",
  "PURCHASED",
  "IN_TRANSIT",
  "ARRIVED",
  "OUT_FOR_DELIVERY",
  "AWAITING_DELIVERY_PAYMENT",
  "DELIVERY_FAILED",
  "DELIVERED",
  "CANCELLED",
  "FAILED",
] as const;

export const ORDER_QUEUE_STATUSES = [
  "ALL",
  "ANALYSIS",
  "PAYMENT",
  "EXECUTION",
  "DELIVERY",
  "COMPLETED",
  "CANCELLED",
] as const;

export const CUSTOMER_ORDER_STAGES = [
  "RECEIVED",
  "PRICING",
  "AWAITING_PAYMENT",
  "CONFIRMED",
  "PROCESSING",
  "INTERNATIONAL_TRANSIT",
  "AT_HQ",
  "ON_THE_WAY",
  "DELIVERED",
  "CANCELLED",
] as const;

export type RawAdminOrderStatus = (typeof RAW_ADMIN_ORDER_STATUSES)[number];
export type OrderQueueStatus = (typeof ORDER_QUEUE_STATUSES)[number];
export type CustomerOrderStage = (typeof CUSTOMER_ORDER_STAGES)[number];

const RAW_STATUS_SET = new Set<string>(RAW_ADMIN_ORDER_STATUSES);
const QUEUE_STATUS_SET = new Set<string>(ORDER_QUEUE_STATUSES);

export function isRawAdminOrderStatus(value: string | null | undefined): value is RawAdminOrderStatus {
  return Boolean(value && RAW_STATUS_SET.has(value));
}

export function isQueueStatus(value: string | null | undefined): value is OrderQueueStatus {
  return Boolean(value && QUEUE_STATUS_SET.has(value));
}

export function resolveUiOrderStatus(
  status: string | null | undefined,
  type: "EXTERNAL" | "INTERNAL" = "INTERNAL"
): RawAdminOrderStatus {
  if (type === "EXTERNAL" && status === "CREATED") {
    return "UNDER_REVIEW";
  }

  if (isRawAdminOrderStatus(status)) {
    return status;
  }

  return "UNDER_REVIEW";
}

export function resolveOrderQueueStatus(status: string | null | undefined): Exclude<OrderQueueStatus, "ALL"> {
  switch (status) {
    case "CREATED":
    case "UNDER_REVIEW":
    case "QUOTED":
      return "ANALYSIS";
    case "APPROVED":
    case "PENDING_PAYMENT":
    case "PAYMENT_SUBMITTED":
    case "PAYMENT_UNDER_REVIEW":
    case "PAYMENT_REJECTED":
    case "PAYMENT_ON_DELIVERY_PENDING":
      return "PAYMENT";
    case "PAID":
    case "READY_FOR_FULFILLMENT":
    case "PICKING":
    case "PREPARING":
    case "TO_PURCHASE":
    case "ORDERED":
    case "PURCHASED":
    case "IN_TRANSIT":
    case "ARRIVED":
      return "EXECUTION";
    case "READY_FOR_DELIVERY":
    case "OUT_FOR_DELIVERY":
    case "AWAITING_DELIVERY_PAYMENT":
    case "DELIVERY_FAILED":
      return "DELIVERY";
    case "DELIVERED":
      return "COMPLETED";
    case "CANCELLED":
    case "FAILED":
      return "CANCELLED";
    default:
      return "ANALYSIS";
  }
}

export function resolveCustomerOrderStage(status: string | null | undefined): CustomerOrderStage {
  switch (status) {
    case "CREATED":
      return "RECEIVED";
    case "UNDER_REVIEW":
    case "QUOTED":
      return "PRICING";
    case "APPROVED":
    case "PENDING_PAYMENT":
    case "PAYMENT_SUBMITTED":
    case "PAYMENT_UNDER_REVIEW":
    case "PAYMENT_REJECTED":
      return "AWAITING_PAYMENT";
    case "PAYMENT_ON_DELIVERY_PENDING":
      return "AWAITING_PAYMENT";
    case "PAID":
    case "READY_FOR_FULFILLMENT":
    case "PICKING":
    case "PREPARING":
      return "CONFIRMED";
    case "TO_PURCHASE":
    case "ORDERED":
    case "PURCHASED":
      return "PROCESSING";
    case "IN_TRANSIT":
      return "INTERNATIONAL_TRANSIT";
    case "ARRIVED":
    case "READY_FOR_DELIVERY":
      return "AT_HQ";
    case "OUT_FOR_DELIVERY":
    case "DELIVERY_FAILED":
    case "AWAITING_DELIVERY_PAYMENT":
      return "ON_THE_WAY";
    case "DELIVERED":
      return "DELIVERED";
    case "CANCELLED":
    case "FAILED":
      return "CANCELLED";
    default:
      return "RECEIVED";
  }
}

// ---- Estatísticas da lista de pedidos (filas) ----

/** O que a contagem das filas usa de cada encomenda (da lista do backend ou de uma linha de /status-counts). */
export type QueueStatsOrder = {
  status?: string | null;
  type?: "EXTERNAL" | "INTERNAL" | null;
  payment?: {
    status?: string | null;
    method?: string | null;
  } | null;
};

/** Uma linha de GET /admin/orders/status-counts: quantas encomendas têm este tipo, estado e pagamento. */
export type BackendStatusCount = {
  type?: "EXTERNAL" | "INTERNAL" | null;
  status?: string | null;
  paymentMethod?: string | null;
  paymentStatus?: string | null;
  count?: number | null;
};

function isInternalCodOrder(order: QueueStatsOrder) {
  return order.type === "INTERNAL"
    && (order.payment?.method === "CASH_ON_DELIVERY" || order.payment?.status === "COD_PENDING");
}

export function emptyOrdersStats(): OrdersStatsResponse {
  return {
    total: 0,
    analysis: 0,
    payment: 0,
    execution: 0,
    completed: 0,
    cancelled: 0,
  };
}

/** A regra de sempre das estatísticas de pedidos: soma `count` encomendas iguais a `order` à sua fila. */
export function addToOrdersStats(stats: OrdersStatsResponse, order: QueueStatsOrder, count = 1) {
  const status = order.status ?? "UNDER_REVIEW";
  const queueStatus = isInternalCodOrder(order) && ["CREATED", "PAYMENT_ON_DELIVERY_PENDING", "READY_FOR_FULFILLMENT"].includes(status)
    ? "EXECUTION"
    : resolveOrderQueueStatus(status);
  stats.total += count;

  if (queueStatus === "ANALYSIS") stats.analysis += count;
  if (queueStatus === "PAYMENT") stats.payment += count;
  if (queueStatus === "EXECUTION") stats.execution += count;
  if (queueStatus === "COMPLETED") stats.completed += count;
  if (queueStatus === "CANCELLED") stats.cancelled += count;

  return stats;
}

export function statsFromOrders(orders: QueueStatsOrder[]) {
  return orders.reduce<OrdersStatsResponse>((stats, order) => addToOrdersStats(stats, order, 1), emptyOrdersStats());
}

/** As mesmas filas, a partir das contagens feitas na base de dados. */
export function statsFromStatusCounts(rows: BackendStatusCount[]) {
  return rows.reduce<OrdersStatsResponse>((stats, row) => addToOrdersStats(stats, {
    status: row.status ?? null,
    type: row.type ?? null,
    payment: row.paymentMethod == null && row.paymentStatus == null
      ? null
      : { method: row.paymentMethod ?? null, status: row.paymentStatus ?? null },
  }, Number(row.count ?? 0)), emptyOrdersStats());
}

/**
 * O que fazer com uma resposta de erro de /admin/orders/status-counts:
 * - "fallback": o servidor ainda não tem este endereço (404/405/501; um servidor antigo responde 400/500 porque
 *   lê "status-counts" como o id de uma encomenda) → contar as 250 encomendas mais recentes, como antes;
 * - "relay": erro verdadeiro → devolver o erro.
 * Um 400/500 só conta como "servidor antigo" enquanto o endereço nunca respondeu bem nesta instância.
 */
export function statusCountsErrorAction(status: number, endpointKnownToWork: boolean): "fallback" | "relay" {
  if (status === 404 || status === 405 || status === 501) {
    return "fallback";
  }
  if ((status === 400 || status === 500) && !endpointKnownToWork) {
    return "fallback";
  }
  return "relay";
}

export type TrackerLoadResult<Step> = { orderId: number; steps: Step[]; failed: boolean };
export type TrackerViewState = "loading" | "ready" | "empty" | "failed";

/**
 * O que a gaveta mostra no Rastreador. A lista leve vem sem etapas (`embeddedSteps` nulo), por isso a
 * gaveta pede-as à parte; um resultado de outra encomenda nunca é usado, e enquanto não houver resposta
 * para esta encomenda mostra-se o carregamento, não um rastreador vazio.
 */
export function resolveTrackerView<Step>(
  orderId: number | null | undefined,
  embeddedSteps: Step[] | null | undefined,
  loaded: TrackerLoadResult<Step> | null,
): { state: TrackerViewState; steps: Step[] } {
  if (orderId == null) return { state: "loading", steps: [] };
  if (embeddedSteps != null) return { state: embeddedSteps.length ? "ready" : "empty", steps: embeddedSteps };
  if (!loaded || loaded.orderId !== orderId) return { state: "loading", steps: [] };
  if (loaded.failed) return { state: "failed", steps: loaded.steps };
  return { state: loaded.steps.length ? "ready" : "empty", steps: loaded.steps };
}
