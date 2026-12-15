import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Correccoes encontradas ao testar o modulo de Entregas no telemovel (2026-12-15).

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");

const deliveryModule = read("components/admin/delivery-module.tsx");
const shared = read("app/api/admin/delivery/_shared.ts");

function sliceFn(source, start, end) {
  const from = source.indexOf(start);
  assert.ok(from >= 0, `missing ${start}`);
  return source.slice(from, source.indexOf(end, from + start.length));
}

describe("delivery: server errors are shown, never turned into empty lists", () => {
  it("each list falls back to /admin/orders only when the endpoint does not exist", () => {
    assert.match(shared, /const MISSING_ENDPOINT_STATUSES = new Set\(\[404, 405, 501\]\)/);
    for (const fn of [
      "export async function fetchDeliveryStats",
      "export async function fetchPendingDeliveryOrders",
      "export async function fetchActiveDeliveryOrders",
      "export async function fetchDeliveryHistory",
      "export async function fetchDeliveryDrivers",
    ]) {
      const body = sliceFn(shared, fn, "\nexport ");
      assert.match(body, /if \(!MISSING_ENDPOINT_STATUSES\.has\(response\.status\)\) \{\s*return backendFailure\(/, fn);
    }
  });

  it("pages show an error card with retry when the first load fails", () => {
    assert.match(deliveryModule, /title="Nao foi possivel carregar os pedidos"/);
    assert.match(deliveryModule, /title="Nao foi possivel carregar as entregas"/);
    assert.match(deliveryModule, /title="Nao foi possivel carregar o historico"/);
    assert.match(deliveryModule, /title="Nao foi possivel carregar os estafetas"/);
    assert.ok((deliveryModule.match(/Tentar de novo/g) ?? []).length >= 5);
  });

  it("report-issue route no longer pretends success when the backend fails", () => {
    const route = read("app/api/orders/[id]/delivery-issue/route.ts");
    assert.doesNotMatch(route, /\[404, 405, 501\]/);
    assert.doesNotMatch(route, /catch \{\s*\}/);
    assert.match(route, /O problema NAO foi registado/);
    assert.match(route, /if \(!response\.ok\) \{/);
  });

  it("pay-to-accounts distinguishes a server error from 'no account configured'", () => {
    const route = read("app/api/admin/delivery/pay-to-accounts/route.ts");
    assert.match(route, /if \(!response\.ok\) \{\s*\/\/[^\n]*\n\s*return jsonError\(/);
    assert.match(deliveryModule, /payToAccountsFailed \? \(/);
    assert.match(deliveryModule, /Nao foi possivel carregar o numero da empresa/);
  });
});

describe("delivery history: backend list is mapped, filtered and paginated in the BFF", () => {
  it("maps each DeliveryHistoryItemDTO (orderCode, customerFullName) to the screen format", () => {
    const body = sliceFn(shared, "export async function fetchDeliveryHistory", "\nexport ");
    assert.match(body, /\.filter\(isRealDeliveryHistoryRecord\)\s*\.map\(mapHistoryOrder\)/);
    assert.match(body, /return paginateHistory\(items, filters\)/);
  });

  it("paginates and filters by status, driver name, store and day", () => {
    const body = sliceFn(shared, "function paginateHistory", "\nexport ");
    assert.match(body, /filters\.status && item\.status !== filters\.status/);
    assert.match(body, /filters\.driverName && item\.driverName !== filters\.driverName/);
    assert.match(body, /content: filtered\.slice\(start, start \+ filters\.size\)/);
    assert.match(body, /totalElements: filtered\.length/);
    assert.match(deliveryModule, /driverName: filters\.driverId/);
  });

  it("a delivery that succeeded after a failed attempt stays DELIVERED", () => {
    const body = sliceFn(shared, "function mapHistoryOrder", "\nfunction ");
    assert.match(body, /readString\(raw\.status\) === "DELIVERED" \|\| !issueType \? "DELIVERED" : "PROBLEM"/);
  });

  it("null numbers from the backend stay null (fee not set is not 0,00 MZN)", () => {
    const body = sliceFn(shared, "function readNullableNumber", "\n}\n");
    assert.match(body, /if \(value == null \|\| value === ""\) return null;/);
  });
});

describe("delivery estimate is stored in whole hours", () => {
  it("never sends fractions of an hour (Spring rounded 0.5/0.75 down to 0)", () => {
    const defineFee = sliceFn(deliveryModule, "async function defineFee", "async function assignDriver");
    assert.doesNotMatch(defineFee, /\/ 60/);
    assert.match(defineFee, /estimatedDeliveryTime: estimatedDeliveryHours > 0 \? estimatedDeliveryHours : null/);
    assert.match(deliveryModule, /const ESTIMATED_DELIVERY_HOUR_PRESETS = \[1, 2, 3, 4, 6\]/);
    assert.doesNotMatch(deliveryModule, /label: "30 min"/);
  });

  it("legacy fractional values round up to a whole hour", () => {
    const fn = sliceFn(deliveryModule, "function parseEstimatedDeliveryHours", "\n}\n");
    assert.match(fn, /Math\.ceil\(hours\)/);
  });
});

describe("delivery screens on a phone", () => {
  it("tabs wrap to the next line and fill the width, so none is hidden", () => {
    assert.match(deliveryModule, /aria-label="Seccoes de entregas"/);
    assert.match(deliveryModule, /min-h-10 flex-auto items-center justify-center whitespace-nowrap rounded-full border/);
  });

  it("address card has three finger-size actions and folds the field breakdown", () => {
    const card = sliceFn(deliveryModule, "function DeliveryAddressDetails", "function DeliveryAddressSummary");
    assert.match(card, /grid grid-cols-3 gap-2/);
    assert.match(card, /min-h-10/);
    assert.match(card, /aria-label="Ligar cliente"/);
    assert.match(card, /aria-label="Informar chegada por WhatsApp"/);
    assert.match(card, /aria-label="Abrir Google Maps"/);
    assert.match(card, /<details className="group mt-3">/);
  });

  it("overview cards show a one-line address summary instead of the full card", () => {
    const dashboard = sliceFn(deliveryModule, "export function DeliveryDashboardView", "function OrderItemsTable");
    assert.doesNotMatch(dashboard, /<DeliveryAddressDetails/);
    assert.match(dashboard, /<DeliveryAddressSummary address=\{order\.address\} \/>/);
  });

  it("order items render as a list on phones and a table from sm up", () => {
    const items = sliceFn(deliveryModule, "function OrderItemsTable", "function DeliveryAddressDetails");
    assert.match(items, /<ul className="[^"]*sm:hidden">/);
    assert.match(items, /hidden overflow-hidden rounded-\[20px\] border border-\[var\(--color-border\)\] sm:block/);
    assert.match(deliveryModule, /EXTERNAL_ORDER: "Compra externa"/);
  });

  it("success rate is an absolute percentage without a plus sign", () => {
    assert.doesNotMatch(deliveryModule, /formatRelativePercent/);
    assert.match(deliveryModule, /function formatSuccessRate/);
  });
});

describe("drivers page permissions follow the backend", () => {
  it("delivery managers can see the list; only SUPER_ADMIN can create accounts", () => {
    const view = sliceFn(deliveryModule, "export function DeliveryDriversView", "\n}\n\n");
    assert.match(view, /const allowed = canManageDelivery\(profile\);/);
    assert.match(view, /const canCreateDrivers = effectiveRole === "SUPER_ADMIN";/);
    assert.doesNotMatch(view, /"ORDER_MANAGER", "ADMIN", "SUPER_ADMIN"/);
    assert.match(deliveryModule, /\{canCreateDrivers \? \(\s*<aside/);
  });

  it("availability is not invented when the backend does not send it", () => {
    const fn = sliceFn(shared, "function toAvailability", "\n}\n");
    assert.match(fn, /return null;/);
    assert.match(deliveryModule, /\{driver\.availability \? \(/);
  });
});
