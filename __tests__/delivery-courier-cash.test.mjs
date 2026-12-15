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
    ];
    assert.equal(sumSelected(payments, new Set([1, 2])), 750.5);
    assert.equal(sumSelected(payments, new Set()), 0);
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
    assert.match(view, /paymentIds: Array\.from\(selected\)/);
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
