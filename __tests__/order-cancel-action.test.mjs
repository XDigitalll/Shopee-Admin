import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Runs the real lib/admin/order-actions.ts (Node strips the TypeScript types).
// The hook maps the "@/..." alias to the project root and adds the ".ts" extension.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rootUrl = pathToFileURL(root + path.sep).href;
register(
  "data:text/javascript," +
    encodeURIComponent(`
      export async function resolve(specifier, context, next) {
        if (specifier.startsWith("@/")) {
          return next(new URL(specifier.slice(2) + ".ts", ${JSON.stringify(rootUrl)}).href, context);
        }
        return next(specifier, context);
      }
    `),
);

const { getAvailableOrderActions, getPrimaryOrderAction } = await import(
  pathToFileURL(path.join(root, "lib/admin/order-actions.ts")).href
);

const detail = { surface: "detail", mode: "orders", usePurchaseProof: true };
const hasCancel = (order, role) =>
  getAvailableOrderActions(order, { role, roles: [role] }, detail).some((action) => action.action === "cancel-order");
const internalOrder = (overrides = {}) => ({ id: 81, type: "INTERNAL", deliveryMethod: "DELIVERY", ...overrides });

describe("admin cancel action", () => {
  it("is offered to ORDER_MANAGER, ADMIN and SUPER_ADMIN for an active order", () => {
    for (const role of ["ORDER_MANAGER", "ADMIN", "SUPER_ADMIN"]) {
      assert.equal(hasCancel(internalOrder({ status: "PENDING_PAYMENT", orderStatus: "PENDING_PAYMENT" }), role), true, role);
      assert.equal(hasCancel(internalOrder({ status: "PAID", orderStatus: "PAID" }), role), true, role);
    }
  });

  it("is not offered to roles the backend rejects (CAN_MANAGE_ORDERS)", () => {
    for (const role of ["CUSTOMER_SUPPORT", "FINANCE_MANAGER", "DELIVERY_MANAGER", "DELIVERY_DRIVER", "CATALOG_MANAGER"]) {
      assert.equal(hasCancel(internalOrder({ status: "PENDING_PAYMENT", orderStatus: "PENDING_PAYMENT" }), role), false, role);
    }
  });

  it("stays available when only the last PaySuite payment failed (shown FAILED, order still PENDING_PAYMENT)", () => {
    assert.equal(hasCancel(internalOrder({ status: "FAILED", orderStatus: "PENDING_PAYMENT" }), "ADMIN"), true);
    assert.equal(hasCancel(internalOrder({ type: "EXTERNAL", status: "FAILED", orderStatus: "PENDING_PAYMENT" }), "ADMIN"), true);
  });

  it("is never offered for orders that are really closed", () => {
    for (const closed of ["DELIVERED", "CANCELLED", "FAILED"]) {
      assert.equal(hasCancel(internalOrder({ status: closed, orderStatus: closed }), "SUPER_ADMIN"), false, closed);
      assert.equal(hasCancel(internalOrder({ status: closed }), "SUPER_ADMIN"), false, `${closed} without orderStatus`);
    }
  });

  it("a failed-payment order offers only cancel, never as the primary action", () => {
    const order = internalOrder({ status: "FAILED", orderStatus: "PENDING_PAYMENT" });
    const actions = getAvailableOrderActions(order, { role: "ADMIN", roles: ["ADMIN"] }, detail);
    assert.deepEqual(actions.map((action) => action.key), ["cancel-order"]);
    assert.equal(getPrimaryOrderAction(order, { role: "ADMIN", roles: ["ADMIN"] }, detail), null);
  });
});
