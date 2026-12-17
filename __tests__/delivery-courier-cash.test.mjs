import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  COURIER_CASH_ALERT_HOURS,
  cashReasonFromNote,
  formatHeldFor,
  hoursHeld,
  sumSelected,
  cashItemKey,
  splitSelection,
  isDeliveryFeeItem,
  isWeightChargeItem,
  handoverHasWeightCash,
  cashKindLabel,
  transferChannelLabel,
} from "../lib/admin/courier-cash.ts";

// Etapa 2 (fluxo B): dinheiro vivo com o estafeta -> transferencia para a empresa -> financeiro confirma.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");

const view = read("components/admin/courier-cash-view.tsx");
const reminder = read("components/admin/courier-cash-reminder.tsx");
const deliveryModule = read("components/admin/delivery-module.tsx");

describe("courier cash helpers", () => {
  const now = new Date("2026-12-15T12:00:00");

  it("counts whole hours held and never goes negative", () => {
    assert.equal(hoursHeld("2026-12-15T09:30:00", now), 2);
    assert.equal(hoursHeld("2026-12-15T13:00:00", now), 0);
    assert.equal(hoursHeld(null, now), null);
    assert.equal(hoursHeld("not a date", now), null);
  });

  it("formats the time held in hours, then days", () => {
    assert.equal(formatHeldFor("2026-12-15T11:30:00", now), "ha menos de 1 h");
    assert.equal(formatHeldFor("2026-12-14T11:00:00", now), "ha 25 h");
    assert.equal(formatHeldFor("2026-12-12T12:00:00", now), "ha 3 dias");
  });

  it("sums only the selected payments", () => {
    const payments = [
      { paymentId: 1, amount: 500 },
      { paymentId: 2, amount: 250.5 },
      { paymentId: 3, amount: 100 },
      { paymentId: null, receiptId: 1, kind: "DELIVERY_FEE", amount: 150 },
    ];
    assert.equal(sumSelected(payments, new Set(["p1", "p2"])), 750.5);
    assert.equal(sumSelected(payments, new Set(["p1", "r1"])), 650);
    assert.equal(sumSelected(payments, new Set()), 0);
  });

  it("keeps COD payments and delivery-fee receipts apart even with the same id", () => {
    const cod = { paymentId: 7, amount: 500 };
    const fee = { paymentId: null, receiptId: 7, kind: "DELIVERY_FEE", amount: 150 };
    assert.equal(cashItemKey(cod), "p7");
    assert.equal(cashItemKey(fee), "r7");
    assert.equal(isDeliveryFeeItem(fee), true);
    assert.equal(isDeliveryFeeItem(cod), false);
    assert.deepEqual(splitSelection([cod, fee], new Set(["p7", "r7"])), { paymentIds: [7], receiptIds: [7] });
    assert.deepEqual(splitSelection([cod, fee], new Set(["r7"])), { paymentIds: [], receiptIds: [7] });
  });

  it("labels weight-charge receipts and never assumes a receipt is a delivery fee", () => {
    const cod = { paymentId: 7, kind: "COD", amount: 500 };
    const fee = { paymentId: null, receiptId: 8, kind: "DELIVERY_FEE", amount: 150 };
    const weight = { paymentId: null, receiptId: 9, kind: "WEIGHT_CHARGE", amount: 850 };
    const unknown = { paymentId: null, receiptId: 10, amount: 90 };

    assert.equal(isWeightChargeItem(weight), true);
    assert.equal(isDeliveryFeeItem(weight), false);
    assert.equal(cashKindLabel(weight), "Cobrança por peso");
    assert.equal(cashKindLabel(fee), "Taxa de entrega (encomenda ja paga)");
    assert.equal(cashKindLabel(cod), null);
    // Recibo sem tipo indicado pelo backend: nao e classificado como taxa de entrega.
    assert.equal(isDeliveryFeeItem(unknown), false);
    assert.equal(cashKindLabel(unknown), null);

    assert.equal(cashItemKey(weight), "r9");
    assert.equal(sumSelected([cod, fee, weight], new Set(["p7", "r9"])), 1350);
    assert.deepEqual(splitSelection([cod, fee, weight], new Set(["r8", "r9"])), { paymentIds: [], receiptIds: [8, 9] });
  });

  it("shows the kind label from the helper instead of a fixed delivery-fee text", () => {
    assert.match(view, /const kindLabel = cashKindLabel\(payment\);/);
    assert.match(view, /\{kindLabel \? <p [^>]*>\{kindLabel\}<\/p> : null\}/);
    assert.doesNotMatch(view, /isDeliveryFeeItem/);
  });

  it("extracts the cash reason written by the collection modal", () => {
    assert.equal(
      cashReasonFromNote("Pagamento em mao recebido na entrega. Nota: DELIVERY_CASH_RECEIVED (excepcao): Cliente sem rede"),
      "Cliente sem rede",
    );
    assert.equal(cashReasonFromNote("Pagamento em mao recebido na entrega."), null);
    assert.equal(cashReasonFromNote(null), null);
  });

  it("labels transfer channels and uses a 24h warning", () => {
    assert.equal(transferChannelLabel("MPESA"), "M-Pesa");
    assert.equal(transferChannelLabel(null), "Transferencia");
    assert.equal(COURIER_CASH_ALERT_HOURS, 24);
  });
});

describe("courier cash: courier page", () => {
  it("is a delivery tab visible to drivers", () => {
    assert.match(deliveryModule, /\{ href: "\/admin\/delivery\/cash", label: "Dinheiro em mao" \}/);
    assert.match(deliveryModule, /DELIVERY_TABS\.filter\(\(tab\) => tab\.href !== "\/admin\/delivery"\)/);
    assert.ok(fs.existsSync(path.join(root, "app/admin/(protected)/delivery/cash/page.tsx")));
  });

  it("loads own cash and submits the handover with reference and selected payments", () => {
    assert.match(view, /"\/api\/admin\/delivery\/cash\/me"/);
    assert.match(view, /"\/api\/admin\/delivery\/cash\/handovers", \{\s*method: "POST"/);
    assert.match(view, /\.\.\.splitSelection\(inHand, selected\)/);
    // O rótulo (taxa de entrega / cobrança por peso) vem do tipo indicado pelo backend.
    assert.match(view, /cashKindLabel\(payment\)/);
    assert.match(view, /transferReference: cleanReference/);
  });

  it("refuses an empty reference before calling the backend", () => {
    const submit = view.slice(view.indexOf("async function submit"), view.indexOf('"/api/admin/delivery/cash/handovers"'));
    assert.match(submit, /cleanReference\.length < MIN_REFERENCE_LENGTH/);
    assert.match(submit, /selected\.size === 0/);
  });

  it("shows the company accounts, an honest load error and the 24h warning", () => {
    assert.match(view, /"\/api\/admin\/delivery\/pay-to-accounts"/);
    assert.match(view, /Nao foi possivel carregar o numero da empresa/);
    assert.match(view, /O valor pode nao ser zero: tenta de novo/);
    assert.match(view, /summary\.overdue \? <OverdueNotice/);
  });

  it("reminds the courier on the active deliveries page only when there is cash in hand", () => {
    assert.match(deliveryModule, /<CourierCashReminder \/>/);
    assert.match(reminder, /Number\(summary\.cashInHand\) > 0/);
    assert.match(reminder, /href="\/admin\/delivery\/cash"/);
  });

  it("limits the cash reason to what the backend stores", () => {
    assert.match(deliveryModule, /maxLength=\{300\}\s*aria-label="Motivo do dinheiro vivo"/);
  });
});

describe("courier cash: finance page", () => {
  const roles = read("lib/admin/roles.ts");
  const sidebar = read("components/admin/admin-sidebar/index.tsx");

  it("is a finance route listed in the sidebar for finance roles", () => {
    assert.match(roles, /\/\^\\\/admin\\\/finance\\\/courier-cash\$\/, module: "finance"/);
    assert.match(sidebar, /label: "Dinheiro com estafetas", href: "\/admin\/finance\/courier-cash"/);
    assert.ok(fs.existsSync(path.join(root, "app/admin/(protected)/finance/courier-cash/page.tsx")));
  });

  it("checks finance permission and confirms or rejects through PATCH", () => {
    assert.match(view, /const allowed = canManageFinance\(profile\)/);
    assert.match(view, /\/api\/admin\/finance\/cod-cash\/handovers\/\$\{handover\.id\}\/\$\{action\}`, \{\s*method: "PATCH"/);
  });

  it("requires a rejection reason", () => {
    assert.match(view, /action === "reject" && reason\.length < 3/);
  });

  it("proxies to the backend finance and delivery endpoints", () => {
    assert.match(read("app/api/admin/finance/cod-cash/holders/route.ts"), /"\/admin\/finance\/cod-cash\/holders"/);
    assert.match(read("app/api/admin/finance/cod-cash/handovers/[id]/confirm/route.ts"), /handovers\/\$\{id\}\/confirm/);
    assert.match(read("app/api/admin/finance/cod-cash/handovers/[id]/reject/route.ts"), /handovers\/\$\{id\}\/reject/);
    assert.match(read("app/api/admin/delivery/cash/me/route.ts"), /"\/admin\/delivery\/cash\/me"/);
    assert.match(read("app/api/admin/delivery/cash/handovers/route.ts"), /"\/admin\/delivery\/cash\/handovers"/);
  });

  it("rejects a non-numeric handover id before calling the backend", () => {
    for (const action of ["confirm", "reject"]) {
      assert.match(read(`app/api/admin/finance/cod-cash/handovers/[id]/${action}/route.ts`), /if \(!\/\^\\d\+\$\/\.test\(id\)\)/);
    }
  });
});

describe("prepaid order: door collection charges only the delivery fee", () => {
  const moduleSource = fs.readFileSync(path.join(root, "components/admin/delivery-module.tsx"), "utf8");
  const shared = fs.readFileSync(path.join(root, "app/api/admin/delivery/_shared.ts"), "utf8");

  it("maps deliveryFeePrepaid from the backend", () => {
    assert.match(shared, /deliveryFeePrepaid: readBoolean\(raw\.deliveryFeePrepaid, false\)/);
  });

  it("does not treat the paid main payment as the delivery fee being paid", () => {
    assert.match(moduleSource, /if \(order\.deliveryFeePrepaid\) return \["RECEIVED", "WAIVED"\]\.includes\(deliveryPaymentStatus\);/);
  });

  it("explains the fee-only charge and hides the client link for prepaid orders", () => {
    assert.match(moduleSource, /Encomenda ja paga\. O cliente paga so a taxa de entrega\./);
    assert.match(moduleSource, /collectionModal\.order\.deliveryFeePrepaid \? null : \(\s*<button/);
  });
});

describe("delivery tabs on mobile", () => {
  const moduleSource = fs.readFileSync(path.join(root, "components/admin/delivery-module.tsx"), "utf8");
  it("wraps the tabs instead of hiding them in a sideways scroll", () => {
    const nav = moduleSource.slice(moduleSource.indexOf('aria-label="Seccoes de entregas"'), moduleSource.indexOf("</nav>"));
    assert.match(nav, /className="flex flex-wrap gap-2"/);
    assert.doesNotMatch(nav, /overflow-x-auto/);
  });
});

describe("Fase 3.0 — transferencias com dinheiro da cobranca por peso", () => {
  const item = (kind) => ({ kind, paymentId: null, receiptId: 1 });

  it("detects weight cash in a handover", () => {
    assert.equal(handoverHasWeightCash({ payments: [item("COD"), item("WEIGHT_CHARGE")] }), true);
    assert.equal(handoverHasWeightCash({ payments: [item("COD"), item("DELIVERY_FEE")] }), false);
    assert.equal(handoverHasWeightCash({ payments: [] }), false);
  });

  it("the view hides confirmation when the weight rules refuse it and asks SUPER_ADMIN for a reason", () => {
    assert.match(view, /handoverHasWeightCash\(handover\)/);
    assert.match(view, /weightReconcileMode\(roles, actorEmail, \[handover\.holderEmail, handover\.submittedBy\]\)/);
    assert.match(view, /so outra pessoa das Financas pode confirmar/);
    assert.match(view, /Motivo da intervencao/);
    assert.match(view, /action === "reject" \|\| intervention \? \{ reason \} : \{\}/);
  });
});
