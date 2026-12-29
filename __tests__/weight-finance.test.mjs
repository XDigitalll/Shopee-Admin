import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { financePeriod, financePeriodLabel, financePeriodTitle, financePeriodTotals } from "../lib/admin/finance-period.ts";
import { financeTransactionLabel, financeTransactionStatus } from "../lib/admin/finance-transactions.ts";
import {
  weightCurrentRows,
  weightMethodLabel,
  weightMovementAmount,
  weightPeriodRows,
} from "../lib/admin/weight-finance.ts";

// Fase 3.13 — dinheiro do peso na página Finanças, à parte da receita.

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const report = {
  visible: true, enabled: true, receivedMzn: 1700, receivedCount: 2, refundedMzn: 300, refundedCount: 1, balanceMzn: 1400,
  unreconciledMzn: 850, unreconciledCount: 1, receivableMzn: 500, receivableCount: 2, proofsMzn: 200, proofsCount: 1,
  refundsDueMzn: 100, refundsDueCount: 1, methods: [], movements: [], movementsTotal: 3,
};

test("linhas do período e da situação actual", () => {
  assert.deepEqual(weightPeriodRows(report).map((r) => [r.label, r.amount]), [
    ["Recebido e conferido", 1700], ["Devolvido", 300], ["Saldo do peso", 1400],
  ]);
  assert.deepEqual(weightCurrentRows(report).map((r) => [r.label, r.amount]), [
    ["Recebido, por conferir", 850], ["Por receber", 500], ["Devoluções por pagar", 100],
  ]);
  assert.match(weightCurrentRows(report)[1].hint, /1 com comprovativo por validar/);
  assert.doesNotMatch(weightCurrentRows({ ...report, proofsCount: 0 })[1].hint, /comprovativo/);
});

test("etiquetas, sinal e período", () => {
  assert.equal(weightMovementAmount({ type: "REFUNDED", amountMzn: 300 }), -300);
  assert.equal(weightMovementAmount({ type: "RECEIVED", amountMzn: 300 }), 300);
  assert.equal(weightMethodLabel("COUNTER"), "Balcão");
  assert.equal(weightMethodLabel(null), "Outro");
  assert.equal(financePeriod("week"), "week");
  for (const bad of [null, "", "x&a=1", "toString"]) assert.equal(financePeriod(bad), "month");
  assert.equal(financePeriodLabel("year"), "último ano");
});

test("estado das transacções: confirmado aparece como pago", () => {
  for (const s of ["SUCCESS", "COD_COLLECTED"]) assert.equal(financeTransactionStatus(s), "PAID");
  for (const s of ["PENDING", "COD_PENDING", "COD_PROOF_SUBMITTED", "toString", undefined]) assert.equal(financeTransactionStatus(s), "PENDING");
  for (const [s, label] of [["FAILED", "Falhado"], ["COD_NOT_COLLECTED", "Falhado"], ["CANCELLED", "Cancelado"], ["AMOUNT_MISMATCH", "Por rever"], ["LATE_PAYMENT", "Por rever"]]) {
    assert.equal(financeTransactionLabel(financeTransactionStatus(s)), label);
  }
  assert.match(read("app/api/admin/finance/overview/route.ts"), /status: financeTransactionStatus\(tx\.status\)/);
});

test("encomendas canceladas não são pagamentos pendentes", () => {
  const source = read("app/api/admin/finance/overview/route.ts");
  assert.match(source, /cancelledOrders: Number\(kpis\.cancelledOrdersCount \?\? 0\)/);
  assert.doesNotMatch(source, /pendingPaymentsCount/);
});

test("só consulta, e um peso ilegível nunca é omitido em silêncio", () => {
  const route = read("app/api/admin/finance/weight/route.ts");
  assert.doesNotMatch(route, /export async function (POST|PUT|PATCH|DELETE)\(/);
  for (const name of ["export", "statement"]) {
    const source = read(`app/api/admin/finance/${name}/route.ts`);
    assert.match(source, /!weight\.visible/);
    assert.match(source, /N[aã]o foi poss[ií]vel obter estes valores/);
  }
  assert.match(read("components/admin/weight/weight-finance-section.tsx"), /if \(data && !data\.visible\) return null;/);
});

test("período: totais do bloco do backend, nunca os totais desde o início", () => {
  assert.equal(financePeriodTitle("quarter"), "Últimos 3 meses");
  assert.equal(financePeriodTotals(undefined), null);
  const raw = { revenue: "1000.00", providerFees: 20, refunds: 100, netRevenue: 880, weightReceived: 500, weightRefunded: 50, weightBalance: 450, totalNet: 1330 };
  const totals = financePeriodTotals(raw);
  assert.deepEqual([totals.revenue, totals.netRevenue, totals.orders], [1000, 880, 0]);
  assert.deepEqual([totals.weightBalance, totals.totalNet], [450, 1330]);
  assert.equal(financePeriodTotals({ ...raw, totalNet: undefined }), null, "um backend antigo não dá um total sem o peso");
  for (const name of ["export", "statement"]) {
    const source = read(`app/api/admin/finance/${name}/route.ts`);
    assert.doesNotMatch(source, /totalRevenue|totalCommission|totalDelivery|admin\/dashboard/);
    assert.match(source, /totals\.netRevenue/);
  }
  assert.match(read("components/admin/finance-view.tsx"), /<MetricCards data=\{periodTotals\}/);
});

test("a taxa do site e a margem estimada já não existem em Finanças nem no painel", () => {
  const files = [
    "components/admin/finance-view.tsx",
    "components/admin/dashboard-view.tsx",
    "app/api/admin/stats/today/route.ts",
    "lib/admin/finance-period.ts",
    ...["overview", "statement", "export"].map((name) => `app/api/admin/finance/${name}/route.ts`),
  ];
  for (const file of files) {
    assert.doesNotMatch(read(file), /comiss|commission|taxa do site|siteTax|margem|margin(?!-)\b(?!:)/i, file);
  }
});
