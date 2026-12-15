import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Etapa 1 (fluxo A): na porta, o normal e o cliente transferir para o numero da empresa.
// Dinheiro vivo e excepcao e exige motivo.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");

const deliveryModule = read("components/admin/delivery-module.tsx");
const modal = deliveryModule.slice(
  deliveryModule.indexOf("collectionModal ? ("),
  deliveryModule.indexOf("AdminConfirmDialog", deliveryModule.indexOf("collectionModal ? (")),
);

describe("delivery collection: transfer to the company number is the default", () => {
  it("shows the company transfer block before the client link and the cash option", () => {
    const transferIdx = modal.indexOf("Cliente transfere para o numero da empresa");
    const linkIdx = modal.indexOf("sendPaySuiteDeliveryCharge(collectionModal.order)");
    const cashIdx = modal.indexOf("confirmCodCash(collectionModal.order)");

    assert.ok(transferIdx > 0, "transfer block must exist");
    assert.ok(transferIdx < linkIdx, "transfer comes before the client link");
    assert.ok(linkIdx < cashIdx, "cash comes last");
  });

  it("lists the company accounts loaded from the delivery pay-to-accounts route", () => {
    assert.match(deliveryModule, /"\/api\/admin\/delivery\/pay-to-accounts"/);
    assert.match(modal, /payToAccounts\.map/);
    assert.match(modal, /account\.accountNumber/);
    assert.match(modal, /Nenhuma conta da empresa configurada/);
  });

  it("cash is hidden behind an explicit exception toggle", () => {
    assert.match(modal, /collectionModal\.cashExceptionOpen \?/);
    assert.match(modal, /Cliente so tem dinheiro vivo\? \(excepcao\)/);
    assert.match(modal, /transferir para o numero da empresa/);
  });

  it("cash requires a reason in the UI and sends it to the backend", () => {
    const cashHandler = deliveryModule.slice(
      deliveryModule.indexOf("async function confirmCodCash"),
      deliveryModule.indexOf("if (loading)", deliveryModule.indexOf("async function confirmCodCash")),
    );
    assert.match(cashHandler, /cashReason\.length < 3/);
    assert.match(cashHandler, /cashReason,\n/);
    assert.match(modal, /collectionModal\.cashReason\.trim\(\)\.length < 3/);
  });

  it("modal opens with the cash exception closed and no reason", () => {
    assert.match(deliveryModule, /cashExceptionOpen: false,\s*cashReason: "",/);
  });

  it("pay-to-accounts route uses the public settings endpoint and keeps only door transfer methods", () => {
    const route = read("app/api/admin/delivery/pay-to-accounts/route.ts");
    assert.match(route, /"\/api\/payment-settings\/public"/);
    assert.match(route, /"MPESA", "EMOLA", "BANK_TRANSFER"/);
    assert.match(route, /item\.accountNumber/);
  });

  it("backend refuses cash collection without a reason", () => {
    const service = fs.readFileSync(
      path.resolve(root, "../Xdigital/src/main/java/xdigital/shopee/Service/OrderStateService.java"),
      "utf8",
    );
    const cashBranch = service.slice(
      service.indexOf('if ("CASH".equals(method)'),
      service.indexOf("AdminOrderResponseDTO updated = confirmCodCashCollected"),
    );
    assert.match(cashBranch, /getCashReason\(\)/);
    assert.match(cashBranch, /Indica o motivo/);
  });
});
