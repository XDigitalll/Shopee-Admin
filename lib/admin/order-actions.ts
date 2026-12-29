import { canPerform } from "@/lib/admin/permissions";
import { isWeightBilled } from "@/lib/admin/quote-weight";
import type { AdminRole } from "@/lib/admin/roles";

type OrderActionSubject =
  | AdminRole
  | null
  | undefined
  | {
      role?: unknown;
      roles?: unknown;
    };

type OrderLike = {
  id: number;
  type?: "EXTERNAL" | "INTERNAL" | string | null;
  status?: string | null;
  uiStatus?: string | null;
  orderStatus?: string | null;
  fulfillmentStatus?: string | null;
  deliveryMethod?: "DELIVERY" | "STORE_PICKUP" | string | null;
  paymentStatus?: string | null;
  paymentMethod?: string | null;
  allowedActions?: string[];
  billingModel?: string | null;
};

export type AdminOrderAction =
  | { label: string; href: string; key?: string }
  | {
      label: string;
      key?: string;
      action:
        | "focus-tracking"
        | "collect-and-close"
        | "collect-and-deliver"
        | "cod-request-payment"
        | "cancel-order"
        | "start-delivery"
        | "mark-status"
        | "mark-ready-for-delivery"
        | "advance-order"
        | "mark-purchased"
        | "mark-in-transit"
        | "mark-arrived"
        | "validate-payment"
        | "handoff"
        | "purchase-proof";
      targetStatus?: "ORDERED" | "IN_TRANSIT" | "ARRIVED" | "READY_FOR_DELIVERY" | "OUT_FOR_DELIVERY" | "DELIVERED";
      targetQueue?: "PAYMENTS" | "QUOTES" | "DELIVERY" | "EXECUTION" | "SUPPORT";
    };

type OrderActionOptions = {
  surface: "list" | "detail";
  mode?: "orders" | "delivery";
  usePurchaseProof?: boolean;
};

const TERMINAL_STATUSES = new Set(["DELIVERED", "CANCELLED", "FAILED"]);
const PAYMENT_STATUSES = new Set(["APPROVED", "PENDING_PAYMENT", "PAYMENT_SUBMITTED", "PAYMENT_UNDER_REVIEW", "PAYMENT_REJECTED"]);

function canManageOrders(subject: OrderActionSubject) {
  return canPerform(subject, ["ORDER_MANAGER", "ADMIN", "SUPER_ADMIN"]);
}

function canManageDelivery(subject: OrderActionSubject) {
  return canPerform(subject, ["DELIVERY_MANAGER", "ADMIN", "SUPER_ADMIN"]);
}

function canCompleteDelivery(subject: OrderActionSubject) {
  return canPerform(subject, ["DELIVERY_DRIVER", "DELIVERY_MANAGER", "ADMIN", "SUPER_ADMIN"]);
}

function canManageFinance(subject: OrderActionSubject) {
  return canPerform(subject, ["FINANCE_MANAGER", "ADMIN", "SUPER_ADMIN"]);
}

// Must match the backend: PUT /admin/orders/{id}/cancel requires AdminPermissions.CAN_MANAGE_ORDERS.
function canCancelOrders(subject: OrderActionSubject) {
  return canPerform(subject, ["ORDER_MANAGER", "ADMIN", "SUPER_ADMIN"]);
}

function getStatus(order: OrderLike) {
  return String(order.orderStatus || order.fulfillmentStatus || order.status || order.uiStatus || "");
}

function getUiStatus(order: OrderLike) {
  return String(order.uiStatus || order.status || "");
}

function hasAllowedAction(order: OrderLike, action: string) {
  return Boolean(order.allowedActions?.includes(action));
}

function isCashOnDelivery(order: OrderLike) {
  return order.paymentMethod === "CASH_ON_DELIVERY";
}

function isPaymentValidated(order: OrderLike) {
  return ["SUCCESS", "COD_COLLECTED"].includes(String(order.paymentStatus ?? ""));
}

function isPickupOrder(order: OrderLike) {
  return order.type === "INTERNAL" && order.deliveryMethod === "STORE_PICKUP";
}

function isInternalDeliveryOrder(order: OrderLike) {
  return order.type === "INTERNAL" && order.deliveryMethod !== "STORE_PICKUP";
}

function isExternalPickupOrder(order: OrderLike) {
  return order.type === "EXTERNAL" && order.deliveryMethod === "STORE_PICKUP";
}

// Fases que pertencem ao modulo de Entregas (taxa, estafeta, saida, cobranca, conclusao).
// O backend (OrderStateService) so deixa o fluxo de pedidos chegar ate READY_FOR_DELIVERY.
const DELIVERY_STAGE_STATUSES = new Set(["READY_FOR_DELIVERY", "DELIVERY_FAILED", "OUT_FOR_DELIVERY", "AWAITING_DELIVERY_PAYMENT"]);

function canOpenDeliveryModule(subject: OrderActionSubject) {
  return canPerform(subject, ["DELIVERY_DRIVER", "DELIVERY_MANAGER", "ADMIN", "SUPER_ADMIN"]);
}

function deliveryModuleLink(): AdminOrderAction {
  return { key: "open-delivery", label: "Abrir em Entregas", href: "/admin/delivery" };
}

function paymentQueueForOrder(status: string) {
  if (status === "PAYMENT_UNDER_REVIEW") return "UNDER_REVIEW";
  if (status === "PAYMENT_REJECTED") return "REJECTED";
  if (status === "PAYMENT_SUBMITTED") return "SUBMITTED";
  return "AWAITING_SUBMISSION";
}

function paymentAction(order: OrderLike, subject: OrderActionSubject): AdminOrderAction {
  const uiStatus = getUiStatus(order);
  if (canManageFinance(subject)) {
    return {
      key: "view-payment",
      label: uiStatus === "PAYMENT_REJECTED" ? "Ver submissao financeira" : "Ver em pagamentos",
      href: `/admin/payments?orderId=${order.id}&queue=${paymentQueueForOrder(uiStatus)}`,
    };
  }

  return {
    key: "handoff-payments",
    label: "Enviar para equipa de pagamentos",
    action: "handoff",
    targetQueue: "PAYMENTS",
  };
}

export function getAvailableOrderActions(
  order: OrderLike | null | undefined,
  currentUser: OrderActionSubject,
  options: OrderActionOptions
): AdminOrderAction[] {
  if (!order) return [];

  const status = getStatus(order);
  const uiStatus = getUiStatus(order);
  const actions: AdminOrderAction[] = [];
  const pickupOrder = isPickupOrder(order);
  const internalDeliveryOrder = isInternalDeliveryOrder(order);
  const detailSurface = options.surface === "detail";

  if (TERMINAL_STATUSES.has(status) || TERMINAL_STATUSES.has(uiStatus)) {
    // A failed PaySuite payment is displayed as FAILED while the backend order is still
    // e.g. PENDING_PAYMENT; that order can still be cancelled (addCancelAction checks the real status).
    return addCancelAction(actions, order, currentUser, detailSurface);
  }

  if (pickupOrder) {
    if (hasAllowedAction(order, "MARK_READY_FOR_PICKUP") && canManageOrders(currentUser)) {
      actions.push({ key: "ready-for-pickup", label: "Marcar pronto para levantamento", action: "mark-ready-for-delivery" });
    }
    if (hasAllowedAction(order, "CONFIRM_PICKUP") && canCompleteDelivery(currentUser)) {
      actions.push({
        key: "confirm-pickup",
        label: isCashOnDelivery(order) && !isPaymentValidated(order) ? "Confirmar cobranca e levantamento" : "Confirmar levantamento",
        action: isCashOnDelivery(order) && !isPaymentValidated(order) ? "collect-and-close" : "mark-status",
        targetStatus: "DELIVERED",
      });
    }
    return addCancelAction(actions, order, currentUser, detailSurface);
  }

  // Cobranca por peso: chegar a sede nao basta. Pesar, avisar, esperar pela escolha e so depois avancar, na pagina do peso.
  if (isWeightBilled(order) && status === "ARRIVED") {
    if (canManageOrders(currentUser)) {
      actions.push({ key: "weight-arrival", label: "Pesar e avisar o cliente", href: `/admin/weight/orders/${order.id}` });
    }
    return addCancelAction(actions, order, currentUser, detailSurface);
  }

  // Levantamento na loja de um pedido por link: nao passa pelo delivery, fecha-se aqui.
  if (isExternalPickupOrder(order) && ["ARRIVED", "READY_FOR_DELIVERY"].includes(status)) {
    if (status === "ARRIVED" && canManageOrders(currentUser)) {
      actions.push({ key: "external-ready-pickup", label: "Marcar pronto para levantamento", action: "mark-status", targetStatus: "READY_FOR_DELIVERY" });
    }
    if (status === "READY_FOR_DELIVERY" && canCompleteDelivery(currentUser)) {
      actions.push({ key: "external-confirm-pickup", label: "Confirmar levantamento", action: "mark-status", targetStatus: "DELIVERED" });
    }
    return addCancelAction(actions, order, currentUser, detailSurface);
  }

  // Em "Encomendas", depois de "Pronto para entrega" o pedido e da equipa de Entregas: so um atalho para la.
  if (options.mode !== "delivery" && DELIVERY_STAGE_STATUSES.has(status)) {
    if (canOpenDeliveryModule(currentUser)) {
      actions.push(deliveryModuleLink());
    }
    return addCancelAction(actions, order, currentUser, detailSurface);
  }

  if (options.mode !== "delivery") {
    if ((status === "UNDER_REVIEW" || (order.type === "EXTERNAL" && status === "CREATED")) && canManageOrders(currentUser)) {
      actions.push({ key: "quote", label: "Analisar e cotar", href: `/admin/orders/${order.id}/quote` });
    }

    if (status === "QUOTED") {
      actions.push({ key: "view-quote", label: "Ver cotacao enviada", href: `/admin/orders/${order.id}/quote` });
    }

    if (PAYMENT_STATUSES.has(uiStatus) || PAYMENT_STATUSES.has(status)) {
      actions.push(paymentAction(order, currentUser));
    }
  }

  if (internalDeliveryOrder) {
    if (["CREATED", "PAID", "PAYMENT_ON_DELIVERY_PENDING", "READY_FOR_FULFILLMENT"].includes(status) && canManageOrders(currentUser)) {
      actions.push({ key: "prepare-internal", label: "Preparar produto", action: "advance-order" });
    }
    if (["PICKING", "PREPARING"].includes(status) && canManageOrders(currentUser)) {
      actions.push({ key: "ready-internal-delivery", label: "Marcar pronto para entrega", action: "mark-ready-for-delivery" });
    }
    if (status === "READY_FOR_DELIVERY" && canManageDelivery(currentUser)) {
      actions.push({ key: "start-internal-delivery", label: "Mandar para entrega", action: "start-delivery" });
    }
    if (status === "OUT_FOR_DELIVERY" && canCompleteDelivery(currentUser)) {
      if (isCashOnDelivery(order) && !isPaymentValidated(order)) {
        actions.push({ key: "cod-arrive", label: "Cobrar cliente", action: "cod-request-payment" });
      } else {
        actions.push({ key: "deliver-internal", label: "Confirmar entrega", action: "mark-status", targetStatus: "DELIVERED" });
      }
    }
    if (status === "AWAITING_DELIVERY_PAYMENT" && isCashOnDelivery(order) && canCompleteDelivery(currentUser)) {
      actions.push({ key: "confirm-cod-cash", label: "Confirmar dinheiro recebido", action: "collect-and-close" });
    }
    return addCancelAction(actions, order, currentUser, detailSurface);
  }

  if (order.type === "EXTERNAL") {
    if (["PAID", "TO_PURCHASE"].includes(status) || ["PAID", "TO_PURCHASE"].includes(uiStatus)) {
      if (canManageOrders(currentUser)) {
        actions.push({
          key: "purchase-external",
          label: detailSurface || options.usePurchaseProof ? "Confirmar compra no fornecedor" : "Marcar como comprado",
          action: detailSurface || options.usePurchaseProof ? "purchase-proof" : "mark-purchased",
        });
      }
    }
    if (["ORDERED", "PURCHASED"].includes(status) && canManageOrders(currentUser)) {
      actions.push({ key: "external-in-transit", label: "Marcar em transito", action: options.surface === "list" ? "mark-in-transit" : "mark-status", targetStatus: "IN_TRANSIT" });
    }
    if (status === "IN_TRANSIT" && canManageOrders(currentUser)) {
      actions.push({ key: "external-arrived", label: "Marcar como chegado a sede", action: options.surface === "list" ? "mark-arrived" : "mark-status", targetStatus: "ARRIVED" });
    }
    if (status === "ARRIVED" && canManageOrders(currentUser)) {
      actions.push({ key: "external-ready-delivery", label: "Marcar pronto para entrega", action: "mark-status", targetStatus: "READY_FOR_DELIVERY" });
    }
    // Daqui em diante (so no modo Entregas): sair usa o mesmo endpoint dos internos, que exige taxa e estafeta;
    // a conclusao e a cobranca fazem-se no modulo de Entregas.
    if (status === "READY_FOR_DELIVERY" && canManageDelivery(currentUser)) {
      actions.push({ key: "send-external-delivery", label: "Sair para entrega", action: "start-delivery" });
    }
    if (["OUT_FOR_DELIVERY", "AWAITING_DELIVERY_PAYMENT", "DELIVERY_FAILED"].includes(status) && canOpenDeliveryModule(currentUser)) {
      actions.push(deliveryModuleLink());
    }
  }

  return addCancelAction(actions, order, currentUser, detailSurface);
}

export function getPrimaryOrderAction(
  order: OrderLike | null | undefined,
  currentUser: OrderActionSubject,
  options: OrderActionOptions
) {
  return getAvailableOrderActions(order, currentUser, options).find((action) => "href" in action || action.action !== "cancel-order") ?? null;
}

export function getOrderActionHint(order: OrderLike | null | undefined) {
  if (!order) return null;
  const status = getStatus(order);
  if (status === "ARRIVED" && isWeightBilled(order)) {
    return "Falta pesar, avisar o cliente e esperar pela escolha entre entrega e levantamento.";
  }
  if (status === "ARRIVED" && order.deliveryMethod !== "STORE_PICKUP") {
    return "Este pedido ainda precisa ser marcado como pronto para entrega.";
  }
  if (DELIVERY_STAGE_STATUSES.has(status) && order.deliveryMethod !== "STORE_PICKUP") {
    return "Este pedido esta com a equipa de Entregas: taxa, estafeta, saida, cobranca e confirmacao fazem-se em Entregas.";
  }
  return null;
}

function addCancelAction(
  actions: AdminOrderAction[],
  order: OrderLike,
  currentUser: OrderActionSubject,
  includeCancel: boolean
) {
  const status = getStatus(order);
  if (includeCancel && !TERMINAL_STATUSES.has(status) && canCancelOrders(currentUser)) {
    actions.push({ key: "cancel-order", label: "Cancelar pedido", action: "cancel-order" });
  }
  return actions;
}
