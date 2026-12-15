import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Corre o lib/admin/order-actions.ts real (mesmo carregador do order-cancel-action.test.mjs).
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

// Cada modulo com a sua funcao: "Encomendas" leva o pedido ate "Pronto para entrega";
// a partir dai (taxa, estafeta, saida, cobranca, conclusao) e o modulo de Entregas.
const { getAvailableOrderActions, getOrderActionHint } = await import(
  pathToFileURL(path.join(root, "lib/admin/order-actions.ts")).href
);

const ADMIN = { roles: ["ADMIN"] };
const ORDER_MANAGER = { roles: ["ORDER_MANAGER"] };
const DRIVER = { roles: ["DELIVERY_DRIVER"] };

function actions(order, user, mode = "orders") {
  return getAvailableOrderActions({ id: 1, ...order }, user, { surface: "detail", mode });
}

const deliveryStages = ["READY_FOR_DELIVERY", "DELIVERY_FAILED", "OUT_FOR_DELIVERY", "AWAITING_DELIVERY_PAYMENT"];

describe("Encomendas → Entregas", () => {
  for (const type of ["EXTERNAL", "INTERNAL"]) {
    for (const status of deliveryStages) {
      it(`${type} ${status}: Encomendas only links to Entregas (no delivery buttons)`, () => {
        const list = actions({ type, status, deliveryMethod: "DELIVERY", paymentMethod: "CASH_ON_DELIVERY" }, ADMIN);
        const keys = list.map((action) => action.key);
        assert.ok(keys.includes("open-delivery"), keys.join(","));
        assert.equal(list.find((action) => action.key === "open-delivery").href, "/admin/delivery");
        for (const action of list) {
          assert.ok(!("targetStatus" in action) || !["OUT_FOR_DELIVERY", "DELIVERED"].includes(action.targetStatus), `${action.key} changes delivery status`);
          assert.ok(!("action" in action) || !["start-delivery", "cod-request-payment", "collect-and-close"].includes(action.action), `${action.key} is a delivery action`);
        }
        assert.match(getOrderActionHint({ id: 1, type, status, deliveryMethod: "DELIVERY" }) ?? "", /equipa de Entregas/);
      });
    }
  }

  it("order manager (no access to Entregas) sees no delivery link and no delivery buttons", () => {
    const keys = actions({ type: "EXTERNAL", status: "READY_FOR_DELIVERY", deliveryMethod: "DELIVERY" }, ORDER_MANAGER).map((action) => action.key);
    assert.deepEqual(keys.filter((key) => key !== "cancel-order"), []);
  });

  it("external ARRIVED is still marked ready for delivery in Encomendas", () => {
    const keys = actions({ type: "EXTERNAL", status: "ARRIVED", deliveryMethod: "DELIVERY" }, ORDER_MANAGER).map((action) => action.key);
    assert.ok(keys.includes("external-ready-delivery"));
  });

  it("external store pickup is closed in Encomendas (it never goes to the delivery team)", () => {
    const arrived = actions({ type: "EXTERNAL", status: "ARRIVED", deliveryMethod: "STORE_PICKUP" }, ORDER_MANAGER);
    assert.equal(arrived[0].key, "external-ready-pickup");
    assert.equal(arrived[0].targetStatus, "READY_FOR_DELIVERY");

    const ready = actions({ type: "EXTERNAL", status: "READY_FOR_DELIVERY", deliveryMethod: "STORE_PICKUP" }, DRIVER);
    assert.equal(ready[0].key, "external-confirm-pickup");
    assert.equal(ready[0].targetStatus, "DELIVERED");
    assert.ok(!ready.some((action) => action.targetStatus === "OUT_FOR_DELIVERY"));
  });

  it("delivery mode starts an external route through the delivery endpoint (fee + driver required)", () => {
    const list = actions({ type: "EXTERNAL", status: "READY_FOR_DELIVERY", deliveryMethod: "DELIVERY" }, ADMIN, "delivery");
    const start = list.find((action) => action.key === "send-external-delivery");
    assert.equal(start.action, "start-delivery");
    assert.ok(!list.some((action) => action.targetStatus === "OUT_FOR_DELIVERY"));
  });
});
