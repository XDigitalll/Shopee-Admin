import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const quoteView = read("components/admin/external-order-quote-view.tsx");
const statusRoute = read("app/api/admin/orders/[id]/status/route.ts");

describe("recusar pedido no ecra de cotacao", () => {
  it("a rota /status recusa CANCELLED, por isso o ecra nao a pode usar para recusar", () => {
    assert.match(statusRoute, /targetStatus === "CANCELLED"/);
    assert.doesNotMatch(quoteView, /status: "CANCELLED"/);
  });

  it("usa /cancel com o motivo, como a lista de cotacoes e o detalhe do pedido", () => {
    assert.match(quoteView, /\/api\/admin\/orders\/\$\{orderId\}\/cancel`/);
    assert.match(quoteView, /body: JSON\.stringify\(\{ reason: refuseReason\.trim\(\) \}\)/);
    assert.match(quoteView, /validateCancelReason\(refuseReason\)/);
    assert.match(quoteView, /<CancelReasonField\s+id="quote-refuse-reason"/);
  });

  it("o erro aparece dentro da janela de recusa", () => {
    assert.match(quoteView, /setRefuseReasonError\(\s*refuseError instanceof Error/);
  });
});
