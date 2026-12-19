import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  WEIGHT_OVERDUE_READERS,
  remindersLabel,
  waitingLabel,
  weightOverdueChargesPath,
  weightPendingPaymentsPath,
} from "../lib/admin/weight-billing.ts";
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
