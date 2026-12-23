import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import { resolveOrderQueueStatus, resolveTrackerView, statsFromOrders, statsFromStatusCounts, statusCountsErrorAction } from "../lib/admin/order-status.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

/** A conta da rota /api/admin/orders/stats antes da Fase D, copiada tal como estava. */
function oldStats(orders) {
  const isInternalCodOrder = (order) => order.type === "INTERNAL"
    && (order.payment?.method === "CASH_ON_DELIVERY" || order.payment?.status === "COD_PENDING");
  return orders.reduce((stats, order) => {
    const status = order.status ?? "UNDER_REVIEW";
    const queueStatus = isInternalCodOrder(order) && ["CREATED", "PAYMENT_ON_DELIVERY_PENDING", "READY_FOR_FULFILLMENT"].includes(status)
      ? "EXECUTION"
      : resolveOrderQueueStatus(status);
    stats.total += 1;
    if (queueStatus === "ANALYSIS") stats.analysis += 1;
    if (queueStatus === "PAYMENT") stats.payment += 1;
    if (queueStatus === "EXECUTION") stats.execution += 1;
    if (queueStatus === "COMPLETED") stats.completed += 1;
    if (queueStatus === "CANCELLED") stats.cancelled += 1;
    return stats;
  }, { total: 0, analysis: 0, payment: 0, execution: 0, completed: 0, cancelled: 0 });
}

/** Agrupa a lista como o backend faz em /admin/orders/status-counts (tipo, estado, pagamento). */
function asStatusCounts(orders) {
  const rows = new Map();
  for (const order of orders) {
    const row = {
      type: order.type ?? null,
      status: order.status ?? null,
      paymentMethod: order.payment?.method ?? null,
      paymentStatus: order.payment?.status ?? null,
    };
    const key = JSON.stringify(row);
    rows.set(key, { ...row, count: (rows.get(key)?.count ?? 0) + 1 });
  }
  return [...rows.values()];
}

const STATUSES = [
  "CREATED", "UNDER_REVIEW", "QUOTED", "APPROVED", "PENDING_PAYMENT", "PAYMENT_SUBMITTED", "PAYMENT_UNDER_REVIEW",
  "PAYMENT_REJECTED", "PAID", "TO_PURCHASE", "READY_FOR_FULFILLMENT", "PAYMENT_ON_DELIVERY_PENDING", "ORDERED",
  "IN_TRANSIT", "ARRIVED", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED", "REFUNDED", "SOMETHING_NEW",
];
const PAYMENTS = [
  null,
  { method: "CASH_ON_DELIVERY", status: "COD_PENDING" },
  { method: "CASH_ON_DELIVERY", status: "COD_COLLECTED" },
  { method: "MPESA", status: "COD_PENDING" },
  { method: "MPESA", status: "SUCCESS" },
  { method: "BANK_TRANSFER", status: "PENDING" },
  { method: null, status: null },
];

describe("Fase D — estatísticas de pedidos contadas no servidor", () => {
  test("todas as combinações de tipo, estado e pagamento dão as mesmas filas que antes", () => {
    const orders = [];
    for (const type of ["INTERNAL", "EXTERNAL", null]) {
      for (const status of STATUSES) {
        for (const payment of PAYMENTS) {
          orders.push({ type, status, payment });
          if (status === "PAID") orders.push({ type, status, payment }); // repetidas: count > 1
        }
      }
    }
    assert.deepEqual(statsFromStatusCounts(asStatusCounts(orders)), oldStats(orders));
    assert.deepEqual(statsFromOrders(orders), oldStats(orders));
    assert.deepEqual(statsFromStatusCounts([]), oldStats([]));
  });

  test("só recua para as 250 encomendas quando o servidor ainda não tem as contagens", () => {
    for (const status of [404, 405, 501]) {
      assert.equal(statusCountsErrorAction(status, false), "fallback", String(status));
      assert.equal(statusCountsErrorAction(status, true), "fallback", String(status));
    }
    // servidor antigo: lê "status-counts" como id de encomenda e responde 400/500
    assert.equal(statusCountsErrorAction(500, false), "fallback");
    assert.equal(statusCountsErrorAction(400, false), "fallback");
    // depois de as contagens responderem bem, um 500 é erro verdadeiro: sem o pedido pesado
    assert.equal(statusCountsErrorAction(500, true), "relay");
    assert.equal(statusCountsErrorAction(400, true), "relay");
    for (const status of [401, 403, 429, 503]) {
      assert.equal(statusCountsErrorAction(status, false), "relay", String(status));
    }
  });

  test("a rota pede as contagens e deixa de insistir num servidor antigo durante 10 minutos", () => {
    const route = read("app/api/admin/orders/stats/route.ts");
    assert.match(route, /fetchBackend\(request, "\/admin\/orders\/status-counts"\)/);
    assert.match(route, /statusCountsErrorAction\(response\.status, endpointKnownToWork\) === "fallback"/);
    assert.match(route, /const MISSING_RETRY_MS = 10 \* 60_000;/);
    assert.match(route, /if \(Date\.now\(\) < endpointMissingUntil\)/);
    assert.match(route, /endpointKnownToWork = true;/);
    assert.match(route, /"\/admin\/orders\?page=0&size=250&view=summary"/);
  });

  test("as listas que não mostram linhas do tempo pedem a versão leve", () => {
    assert.match(read("app/api/admin/quotes/_shared.ts"), /"\/admin\/orders\?page=0&size=250&view=summary"/);
    assert.match(read("app/api/admin/payments/overview/route.ts"), /"\/admin\/orders\?page=0&size=250&view=summary"/);
    assert.match(read("app/api/admin/delivery/_shared.ts"), /"\/admin\/orders\?page=0&size=250&view=summary"/);
    const list = read("app/api/admin/orders/route.ts");
    assert.match(list, /`\/admin\/orders\?page=\$\{page\}&size=\$\{size\}&view=summary`/);
    assert.match(list, /&page=\$\{page\}&size=\$\{size\}&view=summary`/);
  });

  test("o detalhe de um pedido continua completo", () => {
    for (const path of ["app/api/admin/orders/[id]/_shared.ts", "app/api/admin/orders/[id]/status/route.ts", "app/api/admin/orders/[id]/quote/route.ts"]) {
      assert.doesNotMatch(read(path), /view=summary/, path);
    }
  });

  test("a gaveta carrega o rastreador quando a lista vem sem ele", () => {
    const view = read("components/admin/orders-management-view.tsx");
    assert.match(view, /`\/api\/admin\/orders\/\$\{orderId\}\/timeline-steps`/);
    assert.match(view, /resolveTrackerView\(order\?\.id, order\?\.trackingDetailSteps, loadedTrackingSteps\)/);
    assert.match(view, /\}, \[order, trackingRetryKey\]\);/);
    assert.match(view, /A carregar o rastreador…/);
    assert.match(view, /Não foi possível carregar o rastreador\./);
    assert.match(view, /onClick=\{retryTrackingSteps\}[^>]*>\s*Tentar novamente/);
    assert.match(view, /Ainda não há etapas registadas para este pedido\./);
    assert.match(view, /hidden=\{trackerView\.state === "loading" \|\| backendTrackingSteps\.length === 0\}/);
    const route = read("app/api/admin/orders/[id]/timeline-steps/route.ts");
    assert.match(route, /fetchBackend\(request, `\/admin\/orders\/\$\{encodeURIComponent\(id\)\}`\)/);
    assert.match(route, /relayAuthFailure\(response\)/);
  });

  describe("estado do Rastreador na gaveta", () => {
    const steps = [{ key: "a", label: "Recebido", state: "COMPLETED" }];

    test("sem resposta ainda: mostra carregamento e não um rastreador vazio", () => {
      assert.deepEqual(resolveTrackerView(7, null, null), { state: "loading", steps: [] });
    });

    test("dados chegados: mostra a linha do tempo", () => {
      assert.deepEqual(resolveTrackerView(7, null, { orderId: 7, steps, failed: false }), { state: "ready", steps });
    });

    test("sem etapas: estado de histórico vazio", () => {
      assert.equal(resolveTrackerView(7, null, { orderId: 7, steps: [], failed: false }).state, "empty");
      assert.equal(resolveTrackerView(7, [], null).state, "empty");
    });

    test("erro: estado de falha (com tentar novamente)", () => {
      assert.deepEqual(resolveTrackerView(7, null, { orderId: 7, steps: [], failed: true }), { state: "failed", steps: [] });
    });

    test("resultado de outra encomenda nunca aparece: volta a carregar", () => {
      assert.deepEqual(resolveTrackerView(8, null, { orderId: 7, steps, failed: false }), { state: "loading", steps: [] });
      assert.deepEqual(resolveTrackerView(8, null, { orderId: 7, steps, failed: true }), { state: "loading", steps: [] });
    });

    test("etapas que já vêm com o pedido são usadas tal como estão", () => {
      assert.deepEqual(resolveTrackerView(7, steps, { orderId: 7, steps: [], failed: true }), { state: "ready", steps });
    });
  });
});
