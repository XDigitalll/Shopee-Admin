import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { isWeightBilled, quoteShippingLabel, withoutSiteFee } from "../lib/admin/quote-weight.ts";
import { previewRouteGroup } from "../lib/admin/quote-routes.ts";
import {
  WEIGHT_SWITCH_API,
  canRecordCounterPayment,
  canSwitchOn,
  cancellationRefundActions,
  chargeActions,
  parseRefundAmount,
  pickupActions,
  settlementChoices,
  settlementExecutionActions,
  waiverActions,
  weightCancellationRefundPath,
} from "../lib/admin/weight-billing.ts";

// Fase 3.12 — interruptor da cobrança por peso, encomendas canceladas e cotação sem comissão.

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const ops = (...names) => ({ allowedOperations: names.map((operation) => ({ operation, label: operation, exceptional: false })) });

test("interruptor: rota só com GET e PUT, secção só do SUPER_ADMIN, sempre com motivo", () => {
  assert.equal(WEIGHT_SWITCH_API, "/api/super-admin/weight-billing/switch");
  const route = read("app/api/super-admin/weight-billing/switch/route.ts");
  assert.match(route, /const BACKEND_PATH = "\/super-admin\/weight-billing\/switch";/);
  assert.match(route, /export async function GET\(/);
  assert.match(route, /export async function PUT\(/);
  assert.doesNotMatch(route, /export async function (POST|PATCH|DELETE)\(|searchParams/);
  assert.match(read("components/admin/weight/weight-overview-view.tsx"), /\{isSuperAdmin \? <WeightSwitch \/> : null\}/);
  const view = read("components/admin/weight/weight-switch-view.tsx");
  assert.deepEqual(view.match(/billingWrite(<[^>]*>)?\([^;]+/g), [
    'billingWrite<WeightSwitchView>(WEIGHT_SWITCH_API, "PUT", { enabled, reason: reason.value })',
  ]);
  assert.match(view, /requiredReason\(values\.reason/);
});

test("interruptor: só se liga com uma tarifa em vigor", () => {
  assert.equal(canSwitchOn({ currentRatePerKg: 850 }), true);
  assert.equal(canSwitchOn({ currentRatePerKg: "850.00" }), true);
  for (const rate of [null, undefined, "", 0, "0.00"]) assert.equal(canSwitchOn({ currentRatePerKg: rate }), false);
});

test("encomenda cancelada: sem cobranças, dispensas, pagamento ao balcão nem cobrança adicional", () => {
  const pkg = { id: 1, packageNo: 1, physicalStatus: "RECEIVED", billingStatus: "UNBILLED", pickupStatus: "AWAITING_PICKUP" };
  const view = (orderCancelled) => ({
    ...ops("MANAGE_CHARGES", "REGISTER_CHARGE_REQUEST", "REQUEST_PAYMENT_WAIVER", "RECORD_COUNTER_PAYMENT", "EXECUTE_SETTLEMENT"),
    packages: [pkg], waivers: [], requests: [], minimum: null, orderCancelled,
  });
  assert.equal(chargeActions(view(false)).create, true);
  assert.equal(chargeActions(view(true)).create, false);
  assert.equal(chargeActions(view(true)).request, false);
  assert.equal(waiverActions(view(false), null).request, true);
  assert.equal(waiverActions(view(true), null).request, false);
  assert.equal(canRecordCounterPayment(view(false), { status: "AWAITING_PAYMENT" }), true);
  assert.equal(canRecordCounterPayment(view(true), { status: "AWAITING_PAYMENT" }), false);
  assert.deepEqual(settlementChoices(100), ["EXTRA_CHARGE", "ABSORB"]);
  assert.deepEqual(settlementChoices(100, true), ["ABSORB"]);
  assert.deepEqual(settlementChoices(-100, true), ["REFUND", "ABSORB"]);
  const extra = { status: "DECIDED", decision: "EXTRA_CHARGE", executions: [] };
  const refund = { ...extra, decision: "REFUND" };
  assert.equal(settlementExecutionActions(view(false)).execute(extra), true);
  assert.equal(settlementExecutionActions(view(true)).execute(extra), false);
  assert.equal(settlementExecutionActions(view(true)).execute(refund), true);
});

test("devolução do peso: só das Finanças, com dinheiro disponível e uma de cada vez", () => {
  assert.equal(weightCancellationRefundPath(42), "/api/admin/weight/orders/42/cancellation-refunds");
  const view = (extra = {}, names = ["REQUEST_CANCELLATION_REFUND"]) => ({
    ...ops(...names), orderCancelled: true,
    cancellationRefund: { receivedMzn: 1700, availableMzn: 1700, pendingReceipts: 0, refunds: [], ...extra },
  });
  const item = (status, active) => ({ kind: "REFUND", id: 1, number: 1, status, active, amountMzn: 500 });
  assert.equal(cancellationRefundActions(view()).request, true);
  assert.equal(cancellationRefundActions(view({}, [])).request, false);
  assert.equal(cancellationRefundActions({ ...view(), orderCancelled: false }).request, false);
  assert.equal(cancellationRefundActions({ ...view(), cancellationRefund: null }).request, false);
  assert.equal(cancellationRefundActions(view({ availableMzn: 0 })).request, false);
  assert.equal(cancellationRefundActions(view({ refunds: [item("REQUESTED", true)] })).request, false);
  // Uma devolução parcial já paga, ou uma rejeitada, não impede pedir o que falta.
  assert.equal(cancellationRefundActions(view({ refunds: [item("PAID", true)] })).request, true);
  assert.equal(cancellationRefundActions(view({ refunds: [item("REJECTED", false)] })).request, true);
});

test("devolução em curso: a entrega ao balcão fica bloqueada e a página diz porquê", () => {
  const view = {
    ...ops("HAND_OVER_PACKAGES"), orderCancelled: true,
    packages: [{ id: 1, packageNo: 1, readyForPickup: true, pickupStatus: "AWAITING_PICKUP" }],
  };
  assert.equal(pickupActions({ ...view, pickupBlockedByRefund: false }).handOver, true);
  assert.equal(pickupActions({ ...view, pickupBlockedByRefund: true }).handOver, false);
  assert.match(read("components/admin/weight/weight-order-view.tsx"), /view\.pickupBlockedByRefund \? \(/);
});

test("devolução do peso: valor total ou parcial, nunca acima do disponível", () => {
  assert.deepEqual(parseRefundAmount("1700", "1700.00"), { amount: "1700" });
  assert.deepEqual(parseRefundAmount("1 250,50", 1700), { amount: "1250.50" });
  for (const raw of ["1700,01", "0", "", "abc", "-5", "10,555"]) assert.ok("error" in parseRefundAmount(raw, 1700), raw);
  assert.ok("error" in parseRefundAmount("1", null));
});

test("cotação por peso: sem comissão e com a etiqueta da loja oficial; as outras ficam iguais", () => {
  assert.equal(isWeightBilled({ billingModel: "WEIGHT" }), true);
  for (const order of [{ billingModel: "LEGACY" }, { billingModel: null }, {}, null]) assert.equal(isWeightBilled(order), false);
  assert.equal(quoteShippingLabel(true, "Envio"), "Entrega da loja oficial");
  assert.equal(quoteShippingLabel(false, "Envio"), "Envio");
  const route = { id: 1, currencyCode: "ZAR", shippingFee: 100, riskPercent: 5, customsType: "PERCENT", customsValue: 10, sitePercent: 15 };
  const group = { routeId: 1, lines: [{ id: 1, quantity: 1 }] };
  const usual = previewRouteGroup(group, route, { 1: 1000 }, 3.5);
  const weight = previewRouteGroup(group, withoutSiteFee(route, "sitePercent"), { 1: 1000 }, 3.5);
  assert.equal(usual.siteMzn, 525);
  assert.equal(weight.siteMzn, 0);
  // O envio mantém-se na cotação com a mesma conta; só a comissão desaparece do total.
  assert.equal(weight.shippingMzn, usual.shippingMzn);
  assert.equal(usual.totalMzn - weight.totalMzn, 525);
  assert.equal(route.sitePercent, 15);
});

test("cotação: a percentagem do site saiu de todas as cotações e o frete é um interruptor", () => {
  const view = read("components/admin/external-order-quote-view.tsx");
  assert.doesNotMatch(view, /Percentagem do site|Taxa do site|Margem estimada|sitePercent \|\|/);
  assert.match(view, /withoutSiteFee\(found, "sitePercent"\)/);
  assert.match(view, /shippingEnabled: hasFreight\(draft\)/);
  assert.match(view, /Esta compra tem frete/);
  assert.match(read("app/api/admin/orders/[id]/quote/route.ts"), /shippingEnabled: payload\.shippingEnabled/);
  assert.match(view, /persistQuoteDefaults\(draft\)/);
});

test("detalhe da encomenda: indicação de cobrança por peso e ligação à página", () => {
  const detail = read("components/admin/order-detail-view.tsx");
  assert.match(detail, /weightBilled \? \(\s*<Link href=\{weightOrderPagePath\(detail\.id\)\}/);
  assert.match(read("app/api/admin/orders/[id]/_shared.ts"), /billingModel: order\.billingModel \?\? null/);
});
