import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  WEIGHT_OVERDUE_READERS,
  WEIGHT_OPEN_STAGES,
  remindersLabel,
  waitingLabel,
  weightOpenOrdersPath,
  weightOrdersNeedingTeam,
  weightOverdueChargesPath,
  weightPendingPaymentsPath,
} from "../lib/admin/weight-billing.ts";
import { increasedNews } from "../lib/admin/news.ts";
import { resolveWeightBackendPath } from "../lib/admin/weight-proxy.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// Fase 3.11 — comprovativos por validar e cobranças por pagar há mais de 7 dias.

test("fase 3.11: caminhos das filas, so GET e sem variantes", () => {
  assert.equal(weightOverdueChargesPath, "/api/admin/weight/charges/overdue");
  assert.equal(weightPendingPaymentsPath, "/api/admin/weight/payments/pending");
  for (const path of ["charges/overdue", "payments/pending"]) {
    assert.equal(resolveWeightBackendPath("GET", path.split("/")), `/admin/weight/${path}`);
    assert.equal(resolveWeightBackendPath("POST", path.split("/")), null);
    assert.equal(resolveWeightBackendPath("GET", `${path}/all`.split("/")), null);
  }
});

test("fase 3.11: textos da espera e dos lembretes", () => {
  assert.equal(waitingLabel(0), "há menos de 1 dia");
  assert.equal(waitingLabel(1), "há 1 dia");
  assert.equal(waitingLabel(12), "há 12 dias");
  assert.equal(remindersLabel(0), "sem lembretes enviados");
  assert.equal(remindersLabel(null), "sem lembretes enviados");
  assert.equal(remindersLabel(1), "1 lembrete enviado");
  assert.equal(remindersLabel(2), "2 lembretes enviados");
});

test("fase 3.11: cada fila so aparece aos cargos aprovados e o valor em falta nao se mostra", () => {
  assert.deepEqual([...WEIGHT_OVERDUE_READERS].sort(), ["ADMIN", "CUSTOMER_SUPPORT", "FINANCE_MANAGER", "ORDER_MANAGER", "SUPER_ADMIN"]);
  const overview = read("components/admin/weight/weight-overview-view.tsx");
  assert.match(overview, /\{canSeeFinanceQueues \? <PendingPayments \/> : null\}/);
  assert.match(overview, /canSeeOverdue = canPerform\(profile, WEIGHT_OVERDUE_READERS\)/);
  assert.match(overview, /\{canSeeOverdue \? <OverdueCharges \/> : null\}/);
  assert.match(read("components/admin/weight/weight-queues.tsx"), /row\.totalAmountMzn !== null \?/);
});

test("encomendas por peso em curso: contador so com o que precisa da equipa e lista na pagina", () => {
  assert.equal(weightOpenOrdersPath, "/api/admin/weight/open-orders");
  assert.equal(weightOrdersNeedingTeam(Object.keys(WEIGHT_OPEN_STAGES).map((stage) => ({ stage }))), 2);
  assert.equal(weightOrdersNeedingTeam([{ stage: "ON_THE_WAY" }, { stage: "WAITING_CUSTOMER" }, { stage: "DESCONHECIDO" }]), 0);
  assert.match(read("components/admin/weight/weight-overview-view.tsx"), /\{canSeeOverdue \? <OpenWeightOrders \/> : null\}/);
  assert.match(read("components/admin/admin-sidebar/index.tsx"), /href: "\/admin\/weight", icon: BoxIcon, counterKey: "weight"/);
});

test("avisos do painel: so quando um contador sobe, sem repetir o mesmo pedido", () => {
  const zero = { payments: 0, weight: 0, quotes: 0, internalCodPrepareCount: 0, orders: 0 };
  assert.deepEqual(increasedNews(null, { ...zero, weight: 3 }), [], "ao abrir o painel so aparece o numero");
  assert.deepEqual(increasedNews(zero, { ...zero, quotes: 1 }), ["quotes"]);
  assert.deepEqual(increasedNews(zero, { ...zero, weight: 1, orders: 1 }), ["weight"]);
  assert.deepEqual(increasedNews(zero, { ...zero, orders: 1 }), ["orders"]);
  assert.deepEqual(increasedNews({ ...zero, orders: 2 }, { ...zero, orders: 1 }), []);
  assert.deepEqual(increasedNews({ ...zero, weight: Number.NaN }, { ...zero, weight: 2 }), [], "valor anterior desconhecido");
  const layout = read("components/admin/admin-layout-client.tsx");
  assert.match(layout, /useAdminLiveRefresh\(loadCounters, \{ fast: true, enabled: Boolean\(effectiveRole\) \}\)/);
  assert.match(read("hooks/use-admin-live-refresh.ts"), /fast \? 15_000 : Math\.max\(intervalMs, 45_000\)/);
});
