import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PAYSUITE_ENABLED } from "../lib/admin/payment-config.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8").replace(/\r\n/g, "\n");

describe("PaySuite desligada no admin", () => {
  it("interruptor desligado por omissão e igual ao da loja", () => {
    assert.equal(PAYSUITE_ENABLED, false);
    assert.match(read("lib/admin/payment-config.ts"), /process\.env\.NEXT_PUBLIC_PAYSUITE_ENABLED === "true"/);
  });

  it("cobrança da entrega: pede transferência + comprovativo em vez de link PaySuite", () => {
    const delivery = read("components/admin/delivery-module.tsx");
    assert.match(delivery, /PAYSUITE_ENABLED \? "Enviar link PaySuite ao cliente" : "Pedir ao cliente: transferencia \+ comprovativo"/);
    assert.match(delivery, /const CLIENT_PAYMENT_MODE = PAYSUITE_ENABLED \? "paysuite" : "manual";/);
    assert.doesNotMatch(delivery, /payment\?mode=paysuite&purpose=delivery/);
    assert.match(delivery, /"Aguardando comprovativo do cliente"/);
    assert.doesNotMatch(delivery, /message: "Ja existe uma cobranca PaySuite em curso para este pedido\."/);
    // Transferência registada pelo estafeta e dinheiro em mãos continuam disponíveis.
    assert.match(delivery, /method: "MANUAL_TRANSFER"/);
    assert.match(delivery, /Receber em dinheiro/);
  });

  it("transações: sem reenviar/recriar cobranças online; sincronização mantém-se", () => {
    const view = read("components/admin/paysuite-transactions-view.tsx");
    const resend = view.indexOf('label="Reenviar link de pagamento"');
    const recreate = view.indexOf('label="Recriar pagamento"');
    const gate = view.indexOf("{PAYSUITE_ENABLED ? (");
    assert.ok(gate > 0 && gate < resend && gate < recreate, "acções dentro do interruptor");
    assert.match(view, /A PaySuite está desligada/);
    assert.match(view, /label="Sincronizar estado com PaySuite"/);
  });

  it("detalhe do pedido aponta para a fila de pagamentos manuais", () => {
    const detail = read("components/admin/order-detail-view.tsx");
    assert.equal(detail.split('{ label: "Ver pagamento", href: `/admin/payments?orderId=${detail.id}` }').length - 1, 2);
  });
});
