import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  WEIGHT_NOTIFICATIONS_API,
  describeReminderDays,
  formatReminderDays,
  parseReminderDays,
} from "../lib/admin/weight-billing.ts";

// Fase 3.10 — controlo das mensagens ao cliente e dos lembretes da cobrança por peso.

test("parseReminderDays aceita a lista por omissão e separadores comuns", () => {
  assert.deepEqual(parseReminderDays("3, 7"), { days: [3, 7] });
  assert.deepEqual(parseReminderDays(" 3;7 "), { days: [3, 7] });
  assert.deepEqual(parseReminderDays("1 2 5 30 90"), { days: [1, 2, 5, 30, 90] });
});

test("parseReminderDays recusa o que o backend recusaria, sem reordenar", () => {
  for (const input of ["", "   ", "0", "91", "7, 3", "3, 3", "3.5", "-3", "abc", "1,2,3,4,5,6"]) {
    assert.ok("error" in parseReminderDays(input), `devia recusar «${input}»`);
  }
});

test("formatReminderDays e describeReminderDays", () => {
  assert.equal(formatReminderDays([3, 7]), "3, 7");
  assert.equal(formatReminderDays(null), "");
  assert.equal(describeReminderDays([3, 7]), "3 e 7 dias");
  assert.equal(describeReminderDays([1]), "1 dia");
  assert.equal(describeReminderDays([2, 5, 9]), "2, 5 e 9 dias");
  assert.equal(describeReminderDays([]), "sem lembretes");
});

test("a rota BFF só encaminha GET e PUT para o endpoint do SUPER_ADMIN", () => {
  assert.equal(WEIGHT_NOTIFICATIONS_API, "/api/super-admin/weight-billing/notifications");
  const source = readFileSync(new URL("../app/api/super-admin/weight-billing/notifications/route.ts", import.meta.url), "utf8");
  assert.match(source, /const BACKEND_PATH = "\/super-admin\/weight-billing\/notifications";/);
  assert.match(source, /export async function GET\(/);
  assert.match(source, /export async function PUT\(/);
  assert.doesNotMatch(source, /export async function (POST|PATCH|DELETE)\(/);
  assert.doesNotMatch(source, /searchParams/);
});

test("a secção só aparece ao SUPER_ADMIN e envia sempre o motivo", () => {
  const source = readFileSync(new URL("../components/admin/weight/weight-notifications-view.tsx", import.meta.url), "utf8");
  const overview = readFileSync(new URL("../components/admin/weight/weight-overview-view.tsx", import.meta.url), "utf8");
  assert.match(overview, /const isSuperAdmin = canPerform\(profile, \["SUPER_ADMIN"\]\);/);
  assert.match(overview, /\{isSuperAdmin \? <WeightCustomerMessages \/> : null\}/);
  assert.deepEqual(source.match(/billingWrite(<[^>]*>)?\([^,]+/g), ["billingWrite<WeightNotificationSettingsView>(WEIGHT_NOTIFICATIONS_API"]);
  assert.match(source, /billingWrite<WeightNotificationSettingsView>\(WEIGHT_NOTIFICATIONS_API, "PUT", \{\s*enabled,\s*reminderDays: parsed\.days,\s*reason,/);
});
