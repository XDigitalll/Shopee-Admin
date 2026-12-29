import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { test } from "node:test";

// Carregador dos imports "@/..." (o mesmo dos outros testes que correm o order-actions.ts real).
const rootUrl = new URL("../", import.meta.url).href;
register(
  "data:text/javascript," +
    encodeURIComponent(`
      export async function resolve(specifier, context, next) {
        if (specifier.startsWith("@/")) return next(new URL(specifier.slice(2) + ".ts", ${JSON.stringify(rootUrl)}).href, context);
        return next(specifier, context);
      }
    `),
);

const { counterStatus, weightOrderLookupPath, handoverChoiceLabel, handoverSteps, noticeStatus, weightArrivalNoticePath, weightCloseWithoutWeighingPath, weightTotals } = await import("../lib/admin/weight-billing.ts");
const { resolveWeightBackendPath } = await import("../lib/admin/weight-proxy.ts");
const { getAvailableOrderActions, getOrderActionHint } = await import("../lib/admin/order-actions.ts");
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// Fase 3.14 — da chegada à sede até à entrega ou ao levantamento.

const summary = { packageCount: 1, totalWeightKg: 1, totalAmountMzn: 350, toPayMzn: 350, proofUnderReview: false, lines: [] };
const base = {
  weighingComplete: false, paymentSettled: false, choice: null, chosenAt: null, choiceProblem: "falta", advanceProblem: "falta pesar",
  summary, notice: null, noticeProblem: "falta pesar",
};
const view = (status, handover = {}, extra = {}) => ({ delivery: { orderStatus: status }, packageCount: 0, handover: { ...base, ...handover }, ...extra });
const states = (value) => Object.fromEntries(handoverSteps(value).map((step) => [step.key, step.state]));

test("passos: a chegada so abre a pesagem", () => {
  assert.deepEqual(states(view("IN_TRANSIT")), { weigh: "blocked", charge: "blocked", notify: "blocked", choice: "blocked", payment: "blocked", advance: "blocked" });
  assert.deepEqual(states(view("ARRIVED")), { weigh: "todo", charge: "blocked", notify: "blocked", choice: "blocked", payment: "blocked", advance: "blocked" });
});

test("passos: pesada e cobrada, avisa-se e espera-se pelo cliente; escolher nao paga", () => {
  const priced = { weighingComplete: true, choiceProblem: null, noticeProblem: null, advanceProblem: "por pagar" };
  assert.deepEqual(states(view("ARRIVED", priced)), { weigh: "done", charge: "done", notify: "todo", choice: "waiting", payment: "waiting", advance: "blocked" });
  const chosen = { ...priced, choice: "DELIVERY", notice: { upToDate: true, deliveries: [] } };
  assert.deepEqual(states(view("ARRIVED", chosen)), { weigh: "done", charge: "done", notify: "done", choice: "done", payment: "waiting", advance: "blocked" });
  assert.equal(states(view("ARRIVED", { ...chosen, summary: { ...summary, proofUnderReview: true } })).payment, "todo");
  assert.equal(states(view("ARRIVED", { ...chosen, notice: { upToDate: false, deliveries: [] } })).notify, "todo", "valor mudou");
  assert.equal(states(view("ARRIVED", { ...chosen, paymentSettled: true, advanceProblem: null })).advance, "todo");
  assert.equal(states(view("READY_FOR_DELIVERY", { ...chosen, paymentSettled: true, advanceProblem: null, choiceProblem: "x" })).advance, "done");
});

test("passos: nada para cargos sem acesso nem para encomendas canceladas", () => {
  assert.deepEqual(handoverSteps({ handover: null }), []);
  assert.deepEqual(handoverSteps(view("ARRIVED", {}, { orderCancelled: true })), []);
  assert.equal(handoverChoiceLabel(null), "Por escolher");
  assert.equal(noticeStatus("SENT").label, "Enviado");
});

test("aviso ao cliente: caminho na lista fechada, so POST", () => {
  assert.equal(weightArrivalNoticePath(42), "/api/admin/weight/orders/42/arrival-notice");
  assert.equal(resolveWeightBackendPath("POST", ["orders", "42", "arrival-notice"]), "/admin/weight/orders/42/arrival-notice");
  assert.equal(resolveWeightBackendPath("GET", ["orders", "42", "arrival-notice"]), null);
  assert.equal(resolveWeightBackendPath("POST", ["orders", "abc", "arrival-notice"]), null);
});

test("encomenda por peso na sede: nenhum botao a marca como pronta; as antigas ficam iguais", () => {
  const admin = { roles: ["ORDER_MANAGER"] };
  for (const deliveryMethod of ["DELIVERY", "STORE_PICKUP"]) {
    const order = { id: 7, type: "EXTERNAL", status: "ARRIVED", deliveryMethod, billingModel: "WEIGHT" };
    const actions = getAvailableOrderActions(order, admin, { surface: "detail", mode: "orders" });
    assert.equal(actions[0].href, "/admin/weight/orders/7");
    assert.ok(actions.every((action) => action.targetStatus !== "READY_FOR_DELIVERY"));
    const old = getAvailableOrderActions({ ...order, billingModel: "LEGACY" }, admin, { surface: "detail", mode: "orders" });
    assert.ok(old.some((action) => action.targetStatus === "READY_FOR_DELIVERY"));
  }
  assert.match(getOrderActionHint({ id: 7, status: "ARRIVED", billingModel: "WEIGHT" }), /pesar, avisar o cliente/);
});

test("painel: escritas so por billingWrite e presente nas duas paginas", () => {
  const panel = read("components/admin/weight/weight-handover-panel.tsx");
  assert.doesNotMatch(panel, /adminApiFetch|Idempotency-Key/);
  assert.equal((panel.match(/billingWrite(<[^>]*>)?\(/g) ?? []).length, 3);
  assert.match(read("components/admin/weight/weight-order-view.tsx"), /<WeightHandoverPanel\s+view=\{view\}/);
  assert.match(read("components/admin/order-detail-view.tsx"), /weightBilled \? <OrderWeightHandover/);
});

test("fecho excepcional sem pesagem: caminho fechado, so com autorizacao do backend e com motivo", () => {
  assert.equal(weightCloseWithoutWeighingPath(66), "/api/admin/weight/orders/66/close-without-weighing");
  assert.equal(resolveWeightBackendPath("POST", ["orders", "66", "close-without-weighing"]), "/admin/weight/orders/66/close-without-weighing");
  assert.equal(resolveWeightBackendPath("GET", ["orders", "66", "close-without-weighing"]), null);
  const closed = { exceptionalClose: { available: false, closedAt: "2026-12-29T15:00:00", closedBy: "x", reason: "motivo" } };
  assert.deepEqual(handoverSteps(view("DELIVERED", {}, closed)), [], "fechada sem pesagem: ja nao pede a pesagem");
  assert.equal(states(view("OUT_FOR_DELIVERY", {}, { exceptionalClose: { available: true, closedAt: null } })).weigh, "todo");
  const panel = read("components/admin/weight/weight-handover-panel.tsx");
  assert.match(panel, /exceptional\?\.available \? \(/);
  assert.match(panel, /name: "reason", label: "Motivo", kind: "textarea", required: true/);
});

test("pesagem registada sem cobranca: o valor ja aparece e o passo seguinte e cobrar", () => {
  const pkg = { id: 1, packageNo: 1, physicalStatus: "RECEIVED", billingStatus: "UNBILLED", pickupStatus: "AWAITING_PICKUP", correctionPending: false, weightKg: 1.5, ratePerKg: 300, amountMzn: 450 };
  const empty = { ...summary, totalWeightKg: 1.5, totalAmountMzn: 0, toPayMzn: 0 };
  const registered = view("ARRIVED", { summary: empty }, { packageCount: 1, packages: [pkg], charges: [], waivers: [], minimum: null });
  const totals = weightTotals(registered);
  assert.deepEqual([totals.count, totals.weightKg, totals.unbilledCount, totals.toChargeMzn, totals.totalMzn], [1, 1.5, 1, 450, 450]);
  assert.equal(handoverSteps(registered)[0].title, "Fechar a pesagem");
  assert.match(handoverSteps(registered)[0].detail, /1 pacote pesado\. Já chegaram todos/);
  assert.equal(states(registered).charge, "blocked", "primeiro fecha-se a pesagem");
  const closed = { ...registered, handover: { ...registered.handover, weighingComplete: true } };
  assert.equal(states(closed).charge, "todo");
  assert.equal(states({ ...closed, packages: [{ ...pkg, billingStatus: "IN_CHARGE" }] }).charge, "done");
});

test("pagina do peso: fechar a pesagem tambem cobra, e o raro fica em Outras opcoes", () => {
  const page = read("components/admin/weight/weight-order-view.tsx");
  const finish = page.slice(page.indexOf("function finishWeighingRequest"), page.indexOf("function reopenReceptionRequest"));
  assert.ok(finish.indexOf('weightReceptionPath(view.orderId, "complete")') < finish.indexOf("weightChargesPath(view.orderId)"));
  assert.match(finish, /A pesagem ficou fechada, mas a cobrança não foi criada/);
  assert.match(finish, /exceptional\s+\? \[\{ name: "reason"[^\]]*required: true/);
  assert.match(page, /Outras opções/);
});

test("balcao: so sai o que esta pago, e diz porque e que o resto nao sai", () => {
  const paid = { id: 1, packageNo: 1, physicalStatus: "RECEIVED", billingStatus: "PAID", pickupStatus: "AWAITING_PICKUP", readyForPickup: true, weightKg: 1.5, ratePerKg: 300, amountMzn: 450 };
  const unpaid = { ...paid, id: 2, packageNo: 2, billingStatus: "UNBILLED", readyForPickup: false };
  const allowed = [{ operation: "HAND_OVER_PACKAGES", label: "x", exceptional: false }];
  const order = (packages, extra = {}) => view("ARRIVED", { summary: { ...summary, totalAmountMzn: 0, toPayMzn: 0 } }, { orderId: 7, packages, packageCount: packages.length, charges: [], waivers: [], minimum: null, allowedOperations: allowed, ...extra });
  const ids = (value) => counterStatus(value).ready.map((pkg) => pkg.id);
  assert.deepEqual([ids(order([paid])), counterStatus(order([paid])).problem], [[1], null]);
  assert.deepEqual(ids(order([unpaid])), []);
  assert.match(counterStatus(order([unpaid])).problem, /Falta pagar 450,00/);
  assert.deepEqual(ids(order([paid, unpaid])), [1]);
  assert.match(counterStatus(order([paid, unpaid])).problem, /1 pacote fica na sede/);
  assert.match(counterStatus(order([])).problem, /ainda não foi pesada/);
  assert.match(counterStatus(order([{ ...paid, pickupStatus: "PICKED_UP" }])).problem, /já foram entregues/);
  assert.deepEqual(ids(order([paid], { pickupBlockedByRefund: true })), []);
  assert.deepEqual(ids(order([paid], { allowedOperations: [] })), []);
  assert.match(counterStatus(order([paid], { allowedOperations: [] })).problem, /cargo não entrega/);
});

test("balcao: o codigo do cliente segue no corpo do pedido, nunca no endereco", () => {
  assert.equal(weightOrderLookupPath, "/api/admin/weight/order-lookup");
  assert.equal(resolveWeightBackendPath("POST", ["order-lookup"]), "/admin/weight/order-lookup");
  assert.equal(resolveWeightBackendPath("GET", ["order-lookup"]), null);
  assert.equal(resolveWeightBackendPath("POST", ["order-lookup", "1"]), null);
  const desk = read("components/admin/weight/weight-counter-desk.tsx");
  assert.deepEqual(desk.match(/billingWrite(<[^>]*>)?\([^,]+/g), ["billingWrite<WeightOrderLookup>(weightOrderLookupPath"]);
  assert.doesNotMatch(desk, /localStorage|sessionStorage|searchParams|console\./);
  assert.match(read("components/admin/weight/weight-overview-view.tsx"), /<CounterDesk canHandOver=/);
});
