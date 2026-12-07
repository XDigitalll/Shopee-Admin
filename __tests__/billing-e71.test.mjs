import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  APPROVAL_KINDS,
  adminActionLabel,
  approvalKindMeta,
  approvalsQuery,
  dayBoundary,
  dispatchHistoryText,
  dispatchSearch,
  evidencePath,
} from "../lib/admin/billing.ts";
import { forwardQuery, resolveBillingBackendPath, resolveCommunicationsBackendPath } from "../lib/admin/billing-proxy.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const seg = (path) => path.split("/");

// ───────────────────────────── proxy: lista fechada ─────────────────────────────

test("proxy financeiro: fila de aprovacoes, leitura da encomenda e evidencias sao so GET", () => {
  const gets = [
    ["finance/approvals", "/admin/finance/approvals"],
    ["finance/approvals/summary", "/admin/finance/approvals/summary"],
    ["finance/orders/12/overview", "/admin/finance/orders/12/overview"],
    ["finance/orders/12/lines", "/admin/finance/orders/12/lines"],
    ["finance/orders/12/price-adjustments", "/admin/finance/orders/12/price-adjustments"],
    ["finance/receipts/7/evidence-url", "/admin/finance/receipts/7/evidence-url"],
    ["finance/refunds/7/evidence-url", "/admin/finance/refunds/7/evidence-url"],
    ["finance/refunds/7/payouts/3/evidence-url", "/admin/finance/refunds/7/payouts/3/evidence-url"],
    ["finance/supplementary-charges/proofs/5/evidence-url", "/admin/finance/supplementary-charges/proofs/5/evidence-url"],
  ];
  for (const [path, backend] of gets) {
    assert.equal(resolveBillingBackendPath("GET", seg(path)), backend, path);
    for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
      assert.equal(resolveBillingBackendPath(method, seg(path)), null, `${method} ${path}`);
    }
  }
});

test("proxy financeiro: a leitura para financas nao abre o painel de encomendas nem caminhos inventados", () => {
  for (const path of [
    "finance/orders/12",
    "finance/orders/12/lines/3",
    "finance/orders/abc/lines",
    "finance/orders/12/external-lines",
    "finance/approvals/1/approve",
    "finance/evidence/receipts/7",
    "finance/receipts/7/evidence",
    "finance/refunds/7/payouts/evidence-url",
    "orders/12",
    "orders/12/payment",
  ]) {
    assert.equal(resolveBillingBackendPath("GET", seg(path)), null, path);
  }
  assert.equal(resolveBillingBackendPath("GET", ["finance", "..", "orders", "12"]), null);
});

test("proxy de comunicacoes: envios, eventos e historico so por GET; rever um envio continua a ser o unico POST", () => {
  for (const [path, backend] of [
    ["dispatches", "/super-admin/communications/dispatches"],
    ["dispatches/44", "/super-admin/communications/dispatches/44"],
    ["outbox/events", "/super-admin/communications/outbox/events"],
    ["history", "/super-admin/communications/history"],
  ]) {
    assert.equal(resolveCommunicationsBackendPath("GET", seg(path)), backend, path);
    for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
      assert.equal(resolveCommunicationsBackendPath(method, seg(path)), null, `${method} ${path}`);
    }
  }
  assert.equal(resolveCommunicationsBackendPath("POST", seg("dispatches/44/review")), "/super-admin/communications/dispatches/44/review");
  for (const path of ["history/1", "dispatches/44/resend", "dispatches/44/send", "outbox/events/3", "outbox/events/3/retry"]) {
    for (const method of ["GET", "POST", "PUT", "DELETE"]) {
      assert.equal(resolveCommunicationsBackendPath(method, seg(path)), null, `${method} ${path}`);
    }
  }
});

test("query: so passam os filtros conhecidos; texto livre e limitado e sem caracteres de controlo", () => {
  const query = (input) => new URLSearchParams(forwardQuery(new URLSearchParams(input)).replace(/^\?/, ""));
  const passed = query({
    page: "2", size: "20", kind: "REFUND,PROOF", status: "REVIEW_REQUIRED", channel: "EMAIL", eventType: "REFUND_APPROVED",
    orderId: "15", overdue: "true", from: "2026-12-01T00:00:00", to: "2026-12-07T23:59:59",
    q: "João da Silva", recipient: "ana+teste@exemplo.co.mz", actor: "super@shopeemz.test",
    sort: "id;drop", _: "123", objectKey: "refunds/1/x.png",
  });
  assert.equal(passed.get("kind"), "REFUND,PROOF");
  assert.equal(passed.get("status"), "REVIEW_REQUIRED");
  assert.equal(passed.get("orderId"), "15");
  assert.equal(passed.get("from"), "2026-12-01T00:00:00");
  assert.equal(passed.get("q"), "João da Silva");
  assert.equal(passed.get("recipient"), "ana+teste@exemplo.co.mz");
  assert.equal(passed.get("actor"), "super@shopeemz.test");
  for (const dropped of ["sort", "_", "objectKey"]) assert.equal(passed.has(dropped), false, dropped);

  assert.equal(forwardQuery(new URLSearchParams({ status: "SENT' OR 1=1" })), "");
  assert.equal(forwardQuery(new URLSearchParams({ q: "x".repeat(121) })), "");
  assert.equal(forwardQuery(new URLSearchParams({ q: "linha\nnova" })), "");
  assert.equal(forwardQuery(new URLSearchParams({ q: "   " })), "");
  assert.equal(forwardQuery(new URLSearchParams()), "");
});

// ───────────────────────────── fila de aprovacoes ─────────────────────────────

test("fila de aprovacoes: a query so leva o que foi preenchido e o dia final inclui o dia inteiro", () => {
  const base = { kind: "", q: "", from: "", to: "", overdue: false, page: 0, size: 20 };
  assert.equal(approvalsQuery(base), "page=0&size=20");
  const full = new URLSearchParams(approvalsQuery({ ...base, kind: "REFUND", q: "  SHP-123 ", from: "2026-12-01", to: "2026-12-07", overdue: true, page: 3 }));
  assert.equal(full.get("page"), "3");
  assert.equal(full.get("kind"), "REFUND");
  assert.equal(full.get("q"), "SHP-123");
  assert.equal(full.get("from"), "2026-12-01T00:00:00");
  assert.equal(full.get("to"), "2026-12-07T23:59:59");
  assert.equal(full.get("overdue"), "true");
  assert.equal(new URLSearchParams(approvalsQuery({ ...base, page: -4 })).get("page"), "0");
  assert.equal(dayBoundary("07/12/2026", false), "", "data mal formada nao segue para o backend");
});

test("fila de aprovacoes: todos os tipos pedidos tem rotulo proprio", () => {
  assert.deepEqual([...APPROVAL_KINDS], ["REFUND", "WAIVER", "PROOF", "CHARGE", "REFUND_POST_REVIEW", "WAIVER_POST_REVIEW", "RECEIPT"]);
  for (const kind of APPROVAL_KINDS) {
    const meta = approvalKindMeta(kind);
    assert.notEqual(meta.label, kind, kind);
    assert.ok(meta.action && meta.responsible, kind);
  }
  assert.equal(approvalKindMeta("NOVO_TIPO").label, "NOVO_TIPO", "tipo desconhecido aparece como veio, sem rebentar");
});

test("pagina de pendencias: usa a fila central, liga a ficha da encomenda e nao decide nada", () => {
  const view = read("components/admin/billing/finance-approvals-view.tsx");
  assert.match(view, /\/api\/admin\/billing\/finance\/approvals/);
  assert.match(view, /href=\{`\/admin\/finance\/orders\/\$\{item\.orderId\}`\}/);
  assert.equal(/billingWrite|method:\s*"POST"|\/approve|\/reject/.test(view), false, "a fila e so leitura");
  assert.equal(/ainda não existe uma lista global|não indica a encomenda/.test(view), false, "avisos antigos removidos");
});

// ───────────────────────────── evidencias ─────────────────────────────

test("evidencias: cada tipo tem o seu caminho e leva sempre a encomenda em que se esta a trabalhar", () => {
  assert.equal(evidencePath({ kind: "proof", proofId: 5 }, 12), "supplementary-charges/proofs/5/evidence-url?orderId=12");
  assert.equal(evidencePath({ kind: "receipt", receiptId: 7 }, 12), "receipts/7/evidence-url?orderId=12");
  assert.equal(evidencePath({ kind: "refund", refundId: 9 }, 12), "refunds/9/evidence-url?orderId=12");
  assert.equal(evidencePath({ kind: "attempt", refundId: 9, attemptId: 2 }, 12), "refunds/9/payouts/2/evidence-url?orderId=12");
  for (const target of [{ kind: "proof", proofId: 5 }, { kind: "receipt", receiptId: 7 }, { kind: "refund", refundId: 9 }, { kind: "attempt", refundId: 9, attemptId: 2 }]) {
    const [path] = evidencePath(target, 12).split("?");
    assert.equal(resolveBillingBackendPath("GET", seg(`finance/${path}`)), `/admin/finance/${path}`);
  }
});

test("ficha financeira: abre os quatro tipos de evidencia por ligacao temporaria e nunca guarda chaves ou URLs", () => {
  const view = read("components/admin/billing/finance-order-view.tsx");
  for (const kind of ['kind: "proof"', 'kind: "receipt"', 'kind: "refund"', 'kind: "attempt"']) {
    assert.ok(view.includes(kind), `falta evidencia ${kind}`);
  }
  assert.match(view, /evidencePath\(target, orderId\)/);
  assert.match(view, /window\.open\(result\.url, "_blank", "noopener,noreferrer"\)/);
  for (const file of ["components/admin/billing/finance-order-view.tsx", "components/admin/billing/finance-approvals-view.tsx", "lib/admin/billing.ts"]) {
    const source = read(file);
    assert.equal(/objectKey|evidenceObjectKey|localStorage|sessionStorage/.test(source), false, file);
  }
});

test("ficha financeira: produtos e ajustes vem dos endpoints de financas, nao do painel de encomendas", () => {
  const view = read("components/admin/billing/finance-order-view.tsx");
  for (const path of ["/orders/${orderId}/overview", "/orders/${orderId}/lines", "/orders/${orderId}/price-adjustments"]) {
    assert.ok(view.includes("${API}" + path), path);
  }
  assert.equal(/external-lines|\/api\/admin\/orders\//.test(view), false, "FINANCE_MANAGER nao le /admin/orders/**");
});

// ───────────────────────────── comunicacoes ─────────────────────────────

test("envios: DEAD consulta os eventos do outbox (sem canal nem destinatario); os outros estados consultam envios", () => {
  const base = { status: "", channel: "", eventType: "", recipient: "", from: "", to: "", page: 0, size: 25 };
  assert.deepEqual(dispatchSearch(base), { target: "dispatches", query: "page=0&size=25" });

  const failed = dispatchSearch({ ...base, status: "FAILED", channel: "EMAIL", eventType: " refund_approved ", recipient: " ana@x.mz ", from: "2026-12-01", to: "2026-12-02" });
  assert.equal(failed.target, "dispatches");
  const failedQuery = new URLSearchParams(failed.query);
  assert.equal(failedQuery.get("status"), "FAILED");
  assert.equal(failedQuery.get("channel"), "EMAIL");
  assert.equal(failedQuery.get("eventType"), "REFUND_APPROVED");
  assert.equal(failedQuery.get("recipient"), "ana@x.mz");
  assert.equal(failedQuery.get("to"), "2026-12-02T23:59:59");

  const dead = dispatchSearch({ ...base, status: "DEAD", channel: "EMAIL", recipient: "ana@x.mz", eventType: "REFUND_APPROVED" });
  assert.equal(dead.target, "events");
  const deadQuery = new URLSearchParams(dead.query);
  assert.equal(deadQuery.get("status"), "DEAD");
  assert.equal(deadQuery.get("eventType"), "REFUND_APPROVED");
  assert.equal(deadQuery.has("channel"), false);
  assert.equal(deadQuery.has("recipient"), false);

  for (const status of ["SENT", "SKIPPED", "FAILED", "UNCERTAIN", "REVIEW_REQUIRED"]) {
    assert.equal(dispatchSearch({ ...base, status }).target, "dispatches", status);
  }
});

test("historico de um envio e de decisoes: texto legivel para cada caso", () => {
  assert.match(dispatchHistoryText({ previousStatus: null, status: "PENDING", reviewAction: null }), /^Criado em /);
  assert.match(dispatchHistoryText({ previousStatus: "PROCESSING", status: "FAILED", reviewAction: null }), /→ Falhou$/);
  assert.match(dispatchHistoryText({ previousStatus: "FAILED", status: "FAILED", reviewAction: null }), /^Nova tentativa/);
  assert.equal(dispatchHistoryText({ previousStatus: "FAILED", status: "CANCELLED", reviewAction: "RESENT" }), "Decisão: Reenvio");
  assert.equal(adminActionLabel("MODE_CHANGE"), "Alteração de modo");
  assert.equal(adminActionLabel("REVIEW_MARK_SENT"), "Marcado manualmente como enviado");
  assert.equal(adminActionLabel("REVIEW_DISCARD"), "Descarte");
  assert.equal(adminActionLabel("SHADOW_WINDOW_RESTART"), "Reinício da janela SHADOW");
  assert.equal(adminActionLabel("OUTRO"), "OUTRO");
});

test("pagina de comunicacoes: envios e historico sao so leitura e nao criam outro caminho de envio", () => {
  const history = read("components/admin/communications-history.tsx");
  assert.equal(/billingWrite|method:\s*"(POST|PUT|DELETE)"|ActionDialog/.test(history), false, "sem escrita nem accoes");
  for (const path of ["/dispatches?", "/dispatches/${dispatchId}", "/outbox/events?", "/history?"]) {
    assert.ok(history.includes("${API}" + path), path);
  }
  assert.match(history, /recipientMasked/);
  assert.equal(/\.recipient\b(?!Masked)/.test(history.replace(/draft\.recipient|filters\.recipient|current, recipient/g, "")), false, "nunca mostra o endereco completo");
  const view = read("components/admin/communications-view.tsx");
  assert.match(view, /<DispatchExplorer /);
  assert.match(view, /<CommunicationAdminHistory /);
});
