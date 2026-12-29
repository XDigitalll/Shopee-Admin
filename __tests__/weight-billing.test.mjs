import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { resolveBillingBackendPath } from "../lib/admin/billing-proxy.ts";
import { ROLE_ACCESS, ROUTE_ACCESS_RULES, getModuleForPath, hasModuleAccess } from "../lib/admin/roles.ts";
import {
  CANCEL_REASON_MIN,
  COURIER_NOTE_MIN,
  DECISION_NOTE_MIN,
  REJECT_NOTE_MIN,
  SHORTFALL_NOTE_MIN,
  VOID_REASON_MIN,
  WEIGHT_TEAM_CASH_ROLES,
  canRecordCounterPayment,
  canResolveShortfall,
  courierDueCharges,
  exactAmountError,
  paymentActions,
  weightConfirmPaymentPath,
  weightCounterPaymentPath,
  weightCourierPaymentPath,
  weightRejectPaymentPath,
  weightResolveShortfallPath,
  weightShortfallsPath,
  weightVoidPaymentPath,
  WAIVER_JUSTIFICATION_MIN,
  WAIVER_NOTE_MIN,
  WEIGHT_WAIVER_READERS,
  interventionMin,
  CORRECTION_REJECT_MIN,
  SETTLEMENT_CHOICE_LABELS,
  SETTLEMENT_NOTE_MIN,
  WEIGHT_FINANCE_QUEUE_READERS,
  financeReviewActions,
  settlementChoices,
  weightApproveCorrectionPath,
  weightPendingCorrectionsPath,
  weightPendingReviewsPath,
  weightRejectCorrectionPath,
  weightSettlementDecisionPath,
  waivablePackages,
  waiverActions,
  weightAuthorizeWaiverPath,
  weightPendingWaiversPath,
  weightRejectWaiverPath,
  weightRequestWaiverPath,
  WEIGHT_REASON_MIN,
  allowedOperation,
  canDecideRequest,
  chargeActions,
  chargeablePackages,
  requestOutcomeMessage,
  selectedPackageIds,
  topUpDue,
  weightCancelChargePath,
  weightCancelRequestPath,
  weightChargeRequestPath,
  weightChargesPath,
  weightRequestDecisionPath,
  localDateTimeToIso,
  packageActions,
  parseMoneyInput,
  receptionActions,
  requiredReason,
  weightCorrectionPath,
  weightDefineRatePath,
  weightMinimumPath,
  weightReceptionPath,
  weightVoidPackagePath,
  weightWriteErrorMessage,
  formatKg,
  isWeightId,
  operationLabel,
  optionalPackageText,
  parseOrderIdInput,
  parseWeightKgInput,
  rateTiming,
  estimatePackageAmount,
  receivePackageErrorMessage,
  scalePhotoError,
  signedDifference,
  weightFilePath,
  weightOrderPagePath,
  weightOrderPath,
  weightRatesPath,
  weightReceivePackagePath,
  weightStatus,
} from "../lib/admin/weight-billing.ts";
import { isWeightFileBackendPath, resolveWeightBackendPath, weightFileType } from "../lib/admin/weight-proxy.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const seg = (path) => path.split("/");

// ───────────────────────────── proxy: lista fechada (GET de consulta + recepção de pacote) ─────────────────────────────

test("proxy da cobranca por peso: so os GET aprovados (fase 0 e faltas do estafeta da 3.4)", () => {
  const allowed = [
    ["orders/42", "/admin/weight/orders/42"],
    ["rates", "/admin/weight/rates"],
    ["packages/7/scale-photo", "/admin/weight/packages/7/scale-photo"],
    ["photos/9/file", "/admin/weight/photos/9/file"],
    ["payments/3/proof", "/admin/weight/payments/3/proof"],
    ["courier-shortfalls", "/admin/weight/courier-shortfalls"],
    ["courier-shortfalls/all", "/admin/weight/courier-shortfalls/all"],
    ["waivers/pending", "/admin/weight/waivers/pending"],
    ["corrections/pending", "/admin/weight/corrections/pending"],
    ["settlement-reviews/pending", "/admin/weight/settlement-reviews/pending"],
    ["payments/pending", "/admin/weight/payments/pending"],
    ["charges/overdue", "/admin/weight/charges/overdue"],
    ["open-orders", "/admin/weight/open-orders"],
  ];
  for (const [path, backend] of allowed) {
    assert.equal(resolveWeightBackendPath("GET", seg(path)), backend, path);
    assert.equal(resolveWeightBackendPath("get", seg(path)), backend, `get minusculo ${path}`);
    for (const method of ["PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]) {
      assert.equal(resolveWeightBackendPath(method, seg(path)), null, `${method} ${path}`);
    }
  }
  // Fase 3.1: "rates" tambem aceita POST (nova tarifa); os outros GET nunca aceitam escrita.
  for (const [path] of allowed.filter(([path]) => path !== "rates")) {
    assert.equal(resolveWeightBackendPath("POST", seg(path)), null, `POST ${path}`);
  }
});

test("proxy da cobranca por peso: so as escritas aprovadas (fase 2 e 3.1 a 3.4)", () => {
  const writes = [
    "orders/42/packages",
    "rates",
    "orders/42/minimum",
    "packages/7/corrections",
    "packages/7/void",
    "orders/42/reception/complete",
    "orders/42/reception/reopen",
    "orders/42/charges",
    "charges/9/cancel",
    "charge-requests/5/decision",
    "orders/42/charge-requests",
    "charges/9/cancel-requests",
    "payments/3/confirm",
    "payments/3/reject",
    "payments/3/void",
    "charges/9/counter-payments",
    "charges/9/courier-payments",
    "courier-shortfalls/4/resolve",
    "orders/42/waivers",
    "waivers/8/authorize",
    "waivers/8/reject",
    "corrections/6/approve",
    "corrections/6/reject",
    "settlement-reviews/2/decision",
    "settlement-reviews/2/refund",
    "settlement-reviews/2/extra-charge",
    "orders/42/pickups",
    "orders/42/pickup-code/regenerate",
    "orders/42/cancellation-refunds",
  ];
  for (const path of writes) {
    assert.equal(resolveWeightBackendPath("POST", seg(path)), `/admin/weight/${path}`, path);
    assert.equal(resolveWeightBackendPath("post", seg(path)), `/admin/weight/${path}`, `post ${path}`);
    for (const method of ["PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "CONSTRUCTOR", "__proto__"]) {
      assert.equal(resolveWeightBackendPath(method, seg(path)), null, `${method} ${path}`);
    }
  }
  assert.equal(resolveWeightBackendPath("GET", seg("orders/42/packages")), null);
  const refusedPost = [
    "orders/42",
    "orders/abc/packages",
    "orders/1234567890123456789/packages",
    "orders/42/packages/7",
    "orders/42/packages/7/void",
    "orders/42/packages/7/correct",
    "packages/7/correct",
    "packages/abc/void",
    "packages/7/corrections/1",
    "orders/42/all-received",
    "orders/42/reopen",
    "orders/42/reception",
    "orders/42/reception/close",
    "orders/42/pickups/1",
    "orders/abc/pickups",
    "orders/42/pickup-code",
    "orders/42/pickup-code/new",
    "orders/abc/cancellation-refunds",
    "orders/42/cancellation-refunds/1",
    "pickups/1/undo",
    "orders/42/charges/9",
    "orders/42/charges/9/cancel",
    "charges/9",
    "charges/9/payments",
    "charges/abc/cancel",
    "charge-requests/5",
    "charge-requests/5/approve",
    "orders/42/waivers/8",
    "waivers",
    "waivers/8",
    "waivers/8/approve",
    "waivers/8/decision",
    "waivers/abc/reject",
    "waivers/pending",
    "corrections/pending",
    "corrections/6",
    "corrections/6/decision",
    "corrections/abc/approve",
    "settlement-reviews/pending",
    "settlement-reviews/2",
    "settlement-reviews/2/approve",
    "settlement-reviews/abc/decision",
    "settlement-reviews/abc/refund",
    "settlement-reviews/2/refunds",
    "settlement-reviews/2/extra-charges",
    "settlement-reviews/2/execute",
    "payments/3",
    "payments/3/proof",
    "payments/3/delete",
    "payments/abc/void",
    "charges/9/payments/1",
    "courier-shortfalls",
    "courier-shortfalls/all",
    "courier-shortfalls/4",
    "courier-shortfalls/4/delete",
    "rates/1",
    "packages/7",
    "Orders/42/packages",
    "orders/42/Packages",
  ];
  for (const path of refusedPost) {
    assert.equal(resolveWeightBackendPath("POST", seg(path)), null, path);
  }
});

test("proxy da cobranca por peso: recusa caminhos, ids e segmentos fora da lista", () => {
  const refused = [
    "orders",
    "orders/abc",
    "orders/0x10",
    "orders/1234567890123456789", // 19 algarismos
    "orders/1/packages", // so existe como POST
    "orders/1/receive",
    "rates/1",
    "rates/define",
    "packages/7",
    "packages/7/photos",
    "photos/9",
    "payments/3",
    "payments/3/confirm",
    "payments/3/void",
    "courier-shortfalls/4",
    "courier-shortfalls/4/resolve",
    "courier-shortfalls/open",
    "orders/42/waivers",
    "waivers",
    "waivers/8",
    "waivers/8/authorize",
    "waivers/pending/all",
    // Fase 3.0: as ligações temporárias antigas deixaram de existir.
    "packages/7/scale-photo-url",
    "photos/9/url",
    "payments/3/proof-url",
    "switch",
    "settings",
    "Orders/1",
    "orders/1%2F2",
    "orders/1.json",
    "../admin/finance/receipts/pending",
    "orders/1/../../finance",
    "",
  ];
  for (const path of refused) {
    assert.equal(resolveWeightBackendPath("GET", seg(path)), null, path);
  }
  assert.equal(resolveWeightBackendPath("GET", []), null);
  assert.equal(resolveWeightBackendPath("GET", null), null);
  assert.equal(resolveWeightBackendPath("GET", ["orders", 1]), null, "segmento nao textual");
  assert.equal(resolveWeightBackendPath("GET", ["orders", "1", "", ""]), null);
  assert.equal(resolveWeightBackendPath("GET", seg("a/b/c/d/e")), null, "demasiados segmentos");
});

test("o proxy financeiro antigo nao serve endpoints de peso", () => {
  for (const path of ["weight/orders/1", "weight/rates", "weight/payments/1/proof", "weight/payments/1/proof-url"]) {
    assert.equal(resolveBillingBackendPath("GET", seg(path)), null, path);
  }
});

test("rota BFF de peso: GET e POST pela lista fechada, sem parametros encaminhados, sem cache", () => {
  const route = read("app/api/admin/weight/[...path]/route.ts");
  assert.match(route, /export async function GET\(/);
  assert.match(route, /export async function POST\(/);
  for (const method of ["PUT", "PATCH", "DELETE"]) {
    assert.doesNotMatch(route, new RegExp(`export (async )?function ${method}\\b`), method);
  }
  assert.match(route, /resolveWeightBackendPath\(method, path\)/);
  assert.match(route, /fetchBackend\(request, backendPath, \{/, "o caminho vai sem query string");
  assert.match(route, /body: method === "GET" \? undefined : await request\.arrayBuffer\(\)/, "GET sem corpo; POST em bytes");
  assert.match(route, /Idempotency-Key/, "a chave de idempotencia segue para o backend");
  assert.doesNotMatch(route, /forwardQuery|searchParams|request\.json|Authorization/);
  assert.match(route, /Cache-Control", "no-store"/);
});

// ───────────────────────────── rotas e cargos ─────────────────────────────

const WEIGHT_MODULES = ["weightBilling", "weightRates", "weightOrder"];

/** Tabela ESPERADA, igual às portas do backend (AdminPermissions + WeightVisibility). */
const EXPECTED = {
  SUPER_ADMIN: ["weightBilling", "weightRates", "weightOrder"],
  ADMIN: ["weightBilling", "weightRates", "weightOrder"],
  FINANCE_MANAGER: ["weightBilling", "weightRates", "weightOrder"],
  ORDER_MANAGER: ["weightBilling", "weightRates", "weightOrder"],
  CUSTOMER_SUPPORT: ["weightBilling", "weightOrder"],
  DELIVERY_MANAGER: ["weightBilling", "weightOrder"],
  DELIVERY_DRIVER: ["weightOrder"],
  CATALOG_MANAGER: [],
  CRM_MANAGER: [],
  ANALYST: [],
  USER: [],
};

test("cada cargo tem exactamente os acessos de peso aprovados", () => {
  for (const [role, expected] of Object.entries(EXPECTED)) {
    const actual = ROLE_ACCESS[role].filter((module) => WEIGHT_MODULES.includes(module));
    assert.deepEqual([...actual].sort(), [...expected].sort(), role);
    for (const weightModule of WEIGHT_MODULES) {
      assert.equal(hasModuleAccess(role, weightModule), expected.includes(weightModule), `${role} ${weightModule}`);
    }
  }
});

test("rotas de peso registadas explicitamente; qualquer outra em /admin/weight fica no modulo geral", () => {
  assert.equal(getModuleForPath("/admin/weight"), "weightBilling");
  assert.equal(getModuleForPath("/admin/weight/rates"), "weightRates");
  assert.equal(getModuleForPath("/admin/weight/orders/123"), "weightOrder");
  for (const path of ["/admin/weight/orders", "/admin/weight/orders/abc", "/admin/weight/orders/1/edit", "/admin/weight/queues", "/admin/weight/"]) {
    assert.equal(getModuleForPath(path), "weightBilling", path);
  }
  const patterns = ROUTE_ACCESS_RULES.filter((rule) => rule.module && WEIGHT_MODULES.includes(rule.module));
  assert.equal(patterns.length, 4);
});

test("estafeta: so abre a pagina de uma encomenda, nunca a visao geral nem as tarifas", () => {
  assert.equal(hasModuleAccess("DELIVERY_DRIVER", getModuleForPath("/admin/weight/orders/5")), true);
  for (const path of ["/admin/weight", "/admin/weight/rates", "/admin/weight/orders/abc", "/admin/weight/qualquer"]) {
    assert.equal(hasModuleAccess("DELIVERY_DRIVER", getModuleForPath(path)), false, path);
  }
  // A primeira pagina do estafeta continua a ser a das entregas.
  assert.equal(ROLE_ACCESS.DELIVERY_DRIVER[0], "delivery");
});

test("apoio e gestor de entregas nao abrem as tarifas", () => {
  for (const role of ["CUSTOMER_SUPPORT", "DELIVERY_MANAGER"]) {
    assert.equal(hasModuleAccess(role, getModuleForPath("/admin/weight/rates")), false, role);
    assert.equal(hasModuleAccess(role, getModuleForPath("/admin/weight")), true, role);
  }
});

test("menu: entrada Cobranca por peso ligada ao modulo geral (sem estafeta)", () => {
  const sidebar = read("components/admin/admin-sidebar/index.tsx");
  assert.match(sidebar, /\{ module: "weightBilling", label: "Cobrança por peso", href: "\/admin\/weight", icon: BoxIcon, counterKey: "weight" \}/);
  assert.doesNotMatch(sidebar, /module: "weightOrder"/);
  assert.doesNotMatch(sidebar, /module: "weightRates"/);
});

test("as primeiras paginas de cada cargo nao mudaram", () => {
  const firsts = {
    SUPER_ADMIN: "dashboard",
    ADMIN: "dashboard",
    FINANCE_MANAGER: "payments",
    ORDER_MANAGER: "orders",
    CUSTOMER_SUPPORT: "orders",
    DELIVERY_MANAGER: "delivery",
    DELIVERY_DRIVER: "delivery",
  };
  for (const [role, module] of Object.entries(firsts)) assert.equal(ROLE_ACCESS[role][0], module, role);
});

// ───────────────────────────── caminhos e etiquetas ─────────────────────────────

test("ficheiros privados (Fase 3.0): bytes em stream pelo BFF, tipos fechados, sem cache nem ligacoes", () => {
  for (const path of ["/admin/weight/packages/7/scale-photo", "/admin/weight/photos/9/file", "/admin/weight/payments/3/proof"]) {
    assert.equal(isWeightFileBackendPath(path), true, path);
  }
  for (const path of ["/admin/weight/orders/7", "/admin/weight/rates", "/admin/weight/orders/7/packages", "/admin/finance/x"]) {
    assert.equal(isWeightFileBackendPath(path), false, path);
  }
  assert.equal(weightFileType("image/png"), "image/png");
  assert.equal(weightFileType("application/pdf;charset=binary"), "application/pdf");
  for (const bad of ["text/html", "image/svg+xml", "application/octet-stream", "", null, undefined]) {
    assert.equal(weightFileType(bad), null, String(bad));
  }
  const route = read("app/api/admin/weight/[...path]/route.ts");
  assert.match(route, /new NextResponse\(backendResponse\.body, \{ status: 200, headers \}\)/, "stream, sem carregar em memoria");
  assert.match(route, /"X-Content-Type-Options": "nosniff"/);
  assert.match(route, /"Cache-Control": "private, no-store, max-age=0"/);
  assert.match(route, /"Content-Security-Policy": "default-src 'none'; sandbox"/);
  assert.match(route, /const type = weightFileType\(/);
  const common = read("components/admin/weight/weight-common.tsx");
  assert.match(common, /adminFetchFile\(weightFilePath\(target\)\)/);
  assert.match(common, /URL\.createObjectURL/);
  assert.match(common, /URL\.revokeObjectURL/);
  assert.doesNotMatch(common, /window\.open/, "nunca abre ligacoes externas");
  assert.doesNotMatch(read("lib/admin/weight-billing.ts"), /expiresInSeconds|signedUrl|WeightEvidenceLink/);
});

test("caminhos do BFF: ids validados, ficheiros em bytes", () => {
  assert.equal(weightOrderPath(12), "/api/admin/weight/orders/12");
  assert.equal(weightOrderPath("12"), "/api/admin/weight/orders/12");
  assert.equal(weightRatesPath(), "/api/admin/weight/rates");
  assert.equal(weightOrderPagePath("8"), "/admin/weight/orders/8");
  assert.equal(weightFilePath({ kind: "scale", packageId: 7 }), "/api/admin/weight/packages/7/scale-photo");
  assert.equal(weightFilePath({ kind: "photo", photoId: "9" }), "/api/admin/weight/photos/9/file");
  assert.equal(weightFilePath({ kind: "proof", paymentId: 3 }), "/api/admin/weight/payments/3/proof");
  for (const bad of ["abc", "1/2", "../x", "", "-1", 0, -4, 1.5, null, undefined]) {
    assert.throws(() => weightOrderPath(bad), String(bad));
    assert.equal(isWeightId(bad), false, String(bad));
  }
  assert.throws(() => weightFilePath({ kind: "proof", paymentId: "1?x=2" }));
});

test("numero da encomenda escrito na visao geral", () => {
  assert.equal(parseOrderIdInput(" 1234 "), "1234");
  assert.equal(parseOrderIdInput("#77"), "77");
  for (const bad of ["", "abc", "12a", "0", "1.5", "1 2", "SMZ-100"]) assert.equal(parseOrderIdInput(bad), null, bad);
});

test("etiquetas: estados traduzidos e codigos desconhecidos nunca escondidos", () => {
  assert.deepEqual(weightStatus("charge", "AWAITING_PAYMENT"), { label: "A aguardar pagamento", tone: "warning" });
  assert.equal(weightStatus("billing", "PAYMENT_WAIVED").label, "Pagamento dispensado");
  assert.equal(weightStatus("correction", "PENDING_APPROVAL").label, "À espera das Finanças");
  assert.equal(weightStatus("payment", "NOVO_ESTADO").label, "NOVO_ESTADO");
  assert.equal(weightStatus("payment", null).label, "--");
  assert.equal(operationLabel({ operation: "RECEIVE_PACKAGE", label: "x", exceptional: false }), "Receber, pesar e registar pacotes");
  assert.equal(operationLabel({ operation: "NOVA_OPERACAO", label: "fazer algo novo", exceptional: false }), "Fazer algo novo");
});

test("formatacao: kg com 3 casas, diferenca com sinal, tarifa em vigor/agendada/anterior", () => {
  assert.equal(formatKg(1.5), `${new Intl.NumberFormat("pt-PT", { minimumFractionDigits: 3 }).format(1.5)} kg`);
  assert.equal(formatKg(null), "--");
  assert.equal(formatKg("abc"), "--");
  assert.equal(signedDifference(10), "positive");
  assert.equal(signedDifference("-5.00"), "negative");
  assert.equal(signedDifference(0), "zero");
  assert.equal(signedDifference(null), null);
  const now = Date.parse("2026-12-16T12:00:00");
  const current = { id: 2, effectiveFrom: "2026-12-01T00:00:00" };
  assert.equal(rateTiming(current, current, now), "current");
  assert.equal(rateTiming({ id: 3, effectiveFrom: "2027-01-01T00:00:00" }, current, now), "future");
  assert.equal(rateTiming({ id: 1, effectiveFrom: "2026-11-01T00:00:00" }, current, now), "past");
});

// ───────────────────────────── só leitura ─────────────────────────────

test("modulo de peso: so as escritas aprovadas, sempre por billingWrite (chave de idempotencia estavel)", () => {
  for (const file of ["weight-common.tsx", "weight-queues.tsx", "weight-overview-view.tsx", "weight-invalid-order.tsx"]) {
    const source = read(`components/admin/weight/${file}`);
    assert.doesNotMatch(source, /billingWrite|method:\s*"(POST|PUT|PATCH|DELETE)"|Idempotency-Key/, file);
  }
  const rates = read("components/admin/weight/weight-rates-view.tsx");
  assert.doesNotMatch(rates, /method:\s*"(POST|PUT|PATCH|DELETE)"|Idempotency-Key|adminApiFetch/);
  assert.deepEqual(rates.match(/billingWrite(<[^>]*>)?\([^,]+/g), ["billingWrite<WeightRateDefined>(weightDefineRatePath()"]);
  const view = read("components/admin/weight/weight-order-view.tsx");
  assert.doesNotMatch(view, /method:\s*"(POST|PUT|PATCH|DELETE)"|Idempotency-Key|adminApiFetch/);
  const writes = (view.match(/billingWrite(<[^>]*>)?\([^,]+/g) ?? []).sort();
  assert.deepEqual(writes, [
    "billingWrite(weightConfirmPaymentPath(payment.id)",
    "billingWrite(weightCounterPaymentPath(charge.id)",
    "billingWrite(weightCourierPaymentPath(due.chargeId)",
    "billingWrite(weightRejectPaymentPath(payment.id)",
    "billingWrite(weightResolveShortfallPath(shortfall.id)",
    "billingWrite(weightVoidPaymentPath(payment.id)",
    "billingWrite(weightCancelChargePath(charge.id)",
    "billingWrite(weightMinimumPath(view.orderId)",
    "billingWrite(weightReceptionPath(view.orderId",
    "billingWrite(weightReceptionPath(view.orderId",
    // «Chegaram todos»: fecha a pesagem e cria a cobrança no mesmo passo
    "billingWrite(weightReceptionPath(view.orderId",
    "billingWrite<WeightChargeResult>(weightChargesPath(view.orderId)",
    "billingWrite(weightRequestDecisionPath(request.id)",
    "billingWrite(weightVoidPackagePath(pkg.id)",
    "billingWrite<WeightChargeResult>(weightChargesPath(view.orderId)",
    "billingWrite<WeightCorrectionResult>(weightCorrectionPath(pkg.id)",
    "billingWrite<WeightPackageReceived>(weightReceivePackagePath(view.orderId)",
    "billingWrite<WeightRequestResult>(weightCancelRequestPath(charge.id)",
    "billingWrite<WeightRequestResult>(weightChargeRequestPath(view.orderId)",
    "billingWrite<WeightWaiverResult>(weightRequestWaiverPath(view.orderId)",
    "billingWrite((authorize ? weightAuthorizeWaiverPath : weightRejectWaiverPath)(waiver.id)",
    "billingWrite((approve ? weightApproveCorrectionPath : weightRejectCorrectionPath)(correction.id)",
    "billingWrite(weightSettlementDecisionPath(review.id)",
    "billingWrite<WeightExecutionResult>(path",
    "billingWrite<WeightPickupResult>(weightPickupPath(view.orderId)",
    "billingWrite<WeightCancellationRefundResult>(weightCancellationRefundPath(view.orderId)",
    "billingWrite<WeightPickupCodeRegenerated>(weightRegeneratePickupCodePath(view.orderId)",
  ].sort());
  // A única escrita por variável: o caminho vem sempre de um dos dois construtores da fase 3.8.
  assert.match(view, /const path = \(refund \? weightSettlementRefundPath : weightSettlementExtraChargePath\)\(review\.id\);/);
  assert.match(view, /billingWrite<WeightPackageReceived>\(weightReceivePackagePath\(view\.orderId\), "POST", form\)/);
  // O codigo de levantamento e do cliente: o painel nunca o mostra.
  assert.doesNotMatch(read("components/admin/weight/weight-order-view.tsx"), /pickupCode/);
});

// ───────────────────────────── apresentação (revisão visual da fase 1) ─────────────────────────────

test("numero invalido: pagina propria do modulo, sem pedidos ao backend, 404 global intacta", () => {
  const page = read("app/admin/(protected)/weight/orders/[orderId]/page.tsx");
  // Valida antes de montar a vista: um numero invalido nunca chega ao useWeightResource.
  assert.match(page, /if \(!\/\^\\d\{1,18\}\$\/\.test\(orderId\)\) notFound\(\);\s*return <WeightOrderView/);
  const notFoundPage = read("app/admin/(protected)/weight/orders/[orderId]/not-found.tsx");
  assert.match(notFoundPage, /<WeightInvalidOrder \/>/);
  const view = read("components/admin/weight/weight-invalid-order.tsx");
  assert.match(view, /Número de encomenda inválido/);
  assert.doesNotMatch(view, /adminApiFetch|useWeightResource|fetch\(/);
  for (const file of ["app/not-found.tsx", "app/global-not-found.tsx", "app/admin/not-found.tsx", "app/admin/(protected)/not-found.tsx", "app/admin/(protected)/weight/not-found.tsx"]) {
    assert.throws(() => read(file), /ENOENT/, `${file} nao deve existir`);
  }
});

test("ligacao de voltar: area de toque de 44 px e a mesma nas paginas de peso", () => {
  const common = read("components/admin/weight/weight-common.tsx");
  assert.match(common, /export function WeightBackLink\(\)/);
  assert.match(common, /-my-3 flex min-h-11 w-fit items-center/);
  for (const file of ["weight-order-view.tsx", "weight-rates-view.tsx", "weight-invalid-order.tsx"]) {
    const source = read(`components/admin/weight/${file}`);
    assert.match(source, /canSeeModule \? <WeightBackLink \/> : null|hasPermission\(profile, "weightBilling"\) \? <WeightBackLink \/> : null/, file);
    assert.doesNotMatch(source, /href="\/admin\/weight" className="text-sm/, file);
  }
});

test("tarifas: valor por kg numa linha, cartoes no telemovel, nota longa sem pedido extra", () => {
  const rates = read("components/admin/weight/weight-rates-view.tsx");
  assert.match(read("components/admin/weight/weight-tier-table.tsx"), /<span className="whitespace-nowrap">\{money\(tiers\[0\]\.ratePerKg/);
  assert.match(rates, /<ul className="space-y-3 md:hidden">/);
  assert.match(rates, /className="hidden overflow-x-auto md:block"/);
  // A nota completa ja vem na resposta (so para quem o backend a envia): o botao so expande o texto.
  assert.match(rates, /line-clamp-2/);
  assert.match(rates, /aria-expanded=\{open\}/);
  assert.doesNotMatch(rates, /adminApiFetch/);
  // Colunas internas continuam a depender do que o backend enviou.
  assert.match(rates, /const internal = rates\.history\.some\(\(rate\) => rate\.note !== null \|\| rate\.createdBy !== null\);/);
});

test("visao geral: campo e botao Abrir na mesma linha, ajuda por baixo", () => {
  const overview = read("components/admin/weight/weight-overview-view.tsx");
  assert.match(overview, /<div className="mt-1\.5 flex items-stretch gap-3">/);
  assert.match(overview, /aria-describedby="weight-order-id-hint"/);
});

// ───────────────────────────── fase 2: recepção e pesagem ─────────────────────────────

test("recepcao: caminho do POST com id validado", () => {
  assert.equal(weightReceivePackagePath(42), "/api/admin/weight/orders/42/packages");
  assert.equal(weightReceivePackagePath("7"), "/api/admin/weight/orders/7/packages");
  assert.throws(() => weightReceivePackagePath("../1"));
  assert.throws(() => weightReceivePackagePath(0));
});

test("recepcao: peso > 0, virgula ou ponto, no maximo 3 casas, nunca arredondado", () => {
  const valid = [
    ["1", "1"],
    ["1,5", "1.5"],
    ["1.5", "1.5"],
    ["0,001", "0.001"],
    ["12,345", "12.345"],
    [" 2,250 ", "2.250"],
    ["007,5", "7.5"],
    ["0.100", "0.100"],
    ["999999999.999", "999999999.999"],
  ];
  for (const [input, expected] of valid) assert.equal(parseWeightKgInput(input), expected, input);
  const invalid = ["", " ", "0", "0,0", "0.000", "-1", "+1", "1,2345", "1.0001", "1,2,3", "1.2.3", "1 500", "1e3", "abc", ",5", "5,", "1000000000", "Infinity", "NaN", "0x10"];
  for (const input of invalid) assert.equal(parseWeightKgInput(input), null, input);
});

test("recepcao: fotografia JPG, PNG ou WebP ate 10 MB", () => {
  const MB = 1024 * 1024;
  for (const type of ["image/jpeg", "image/png", "image/webp"]) assert.equal(scalePhotoError({ type, size: 2 * MB }), null, type);
  assert.equal(scalePhotoError({ type: "image/jpeg", size: 10 * MB }), null, "exactamente 10 MB");
  assert.equal(scalePhotoError({ type: "image/jpeg", size: 10 * MB + 1 }), "A fotografia da balança excede 10 MB.");
  for (const type of ["application/pdf", "image/gif", "image/heic", "image/svg+xml", ""]) assert.match(scalePhotoError({ type, size: 1000 }), /JPG, PNG ou WebP/, type);
  assert.match(scalePhotoError({ type: "image/png", size: 0 }), /vazia/);
  assert.match(scalePhotoError(null), /Anexe/);
});

test("recepcao: rastreio e transportadora opcionais, no maximo 120 caracteres", () => {
  assert.deepEqual(optionalPackageText("  ", "O código de rastreio"), { value: "", error: null });
  assert.deepEqual(optionalPackageText(" DHL ", "A transportadora"), { value: "DHL", error: null });
  assert.equal(optionalPackageText("x".repeat(120), "A transportadora").error, null);
  assert.match(optionalPackageText("x".repeat(121), "A transportadora").error, /no máximo 120/);
});

test("recepcao: mostra a mensagem do backend; pedido ainda em curso tem aviso proprio", () => {
  const backend = Object.assign(new Error("Ja existe um pacote com este codigo de rastreio."), { code: "PACKAGE_TRACKING_DUPLICATE" });
  assert.equal(receivePackageErrorMessage(backend), "Ja existe um pacote com este codigo de rastreio.");
  const inProgress = Object.assign(new Error("x"), { code: "IDEMPOTENCY_IN_PROGRESS" });
  assert.match(receivePackageErrorMessage(inProgress), /a ser processado/);
  assert.equal(receivePackageErrorMessage(new Error("")), "Não foi possível registar o pacote.");
  assert.equal(receivePackageErrorMessage(null), "Não foi possível registar o pacote.");
});

test("recepcao: botao so com RECEIVE_PACKAGE e recepcao aberta; recebido por e data do servidor", () => {
  const view = read("components/admin/weight/weight-order-view.tsx");
  assert.match(view, /view\.allPackagesReceivedAt === null && \(view\.allowedOperations \?\? \[\]\)\.some\(\(op\) => op\.operation === "RECEIVE_PACKAGE"\)/);
  assert.match(view, /Registar próximo pacote/);
  assert.match(view, /Recepção encerrada em/);
  assert.match(view, /label="Recebido por"/);
  // Sem data/hora manual nem notas no formulário (D4, D7).
  assert.doesNotMatch(view, /name: "(receivedAt|date|time|notes)"/);
  // A vista é recarregada depois de registar.
  assert.match(view, /onDone=\{\(\) => \{\s*setDialog\(null\);\s*reload\(\);/);
});

// ───────────────────────────── fases 3.1 e 3.2: tarifa, mínimo e operação dos pacotes ─────────────────────────────

test("fase 3.1/3.2: caminhos das escritas, so com ids validos", () => {
  assert.equal(weightDefineRatePath(), "/api/admin/weight/rates");
  assert.equal(weightMinimumPath(42), "/api/admin/weight/orders/42/minimum");
  assert.equal(weightCorrectionPath("7"), "/api/admin/weight/packages/7/corrections");
  assert.equal(weightVoidPackagePath(7), "/api/admin/weight/packages/7/void");
  assert.equal(weightReceptionPath(42, "complete"), "/api/admin/weight/orders/42/reception/complete");
  assert.equal(weightReceptionPath(42, "reopen"), "/api/admin/weight/orders/42/reception/reopen");
  for (const bad of ["abc", "../1", "-1", 0, 1.5, ""]) {
    assert.throws(() => weightMinimumPath(bad), /invalido/, String(bad));
    assert.throws(() => weightCorrectionPath(bad), /invalido/, String(bad));
    assert.throws(() => weightVoidPackagePath(bad), /invalido/, String(bad));
  }
  // Os caminhos do BFF batem com a lista fechada do proxy.
  for (const path of [weightMinimumPath(1), weightCorrectionPath(1), weightVoidPackagePath(1), weightReceptionPath(1, "complete"),
    weightReceptionPath(1, "reopen"), weightDefineRatePath()]) {
    assert.ok(resolveWeightBackendPath("POST", seg(path.replace("/api/admin/weight/", ""))), path);
  }
});

test("fase 3.1: valor em MZN exacto, sem arredondar", () => {
  assert.equal(parseMoneyInput("850"), "850");
  assert.equal(parseMoneyInput("850,5"), "850.5");
  assert.equal(parseMoneyInput("1 250,50"), "1250.50");
  assert.equal(parseMoneyInput(" 0,01 "), "0.01");
  assert.equal(parseMoneyInput("007,10"), "7.10");
  for (const bad of ["", "0", "0,00", "-5", "850,505", "1e3", "abc", "8.5.0", "1234567890123"]) {
    assert.equal(parseMoneyInput(bad), null, bad);
  }
});

test("fase 3.1: data local do navegador segue em ISO com fuso; vazia = agora", () => {
  assert.equal(localDateTimeToIso(""), null);
  assert.equal(localDateTimeToIso(null), null);
  assert.equal(localDateTimeToIso("2026-12-18T08:00"), new Date("2026-12-18T08:00").toISOString());
  assert.match(localDateTimeToIso("2026-12-18T08:00:30"), /Z$/);
  for (const bad of ["amanha", "2026-12-18", "18/12/2026 08:00", "2026-13-40T99:99"]) {
    assert.equal(localDateTimeToIso(bad), undefined, bad);
  }
});

test("fase 3.2: motivo com minimo de caracteres", () => {
  assert.equal(WEIGHT_REASON_MIN, 10);
  assert.deepEqual(requiredReason("  Registado em duplicado ", "erro"), { value: "Registado em duplicado", error: null });
  assert.equal(requiredReason("curto", "erro").error, "erro");
  assert.equal(requiredReason("          ", "erro").error, "erro");
  assert.equal(requiredReason(undefined, "erro").error, "erro");
});

const OPS = (...names) => ({ allowedOperations: names.map((operation) => ({ operation, label: operation, exceptional: false })) });
const PKG = (extra) => ({ id: 1, packageNo: 1, physicalStatus: "RECEIVED", billingStatus: "UNBILLED", pickupStatus: "AWAITING_PICKUP", correctionPending: false, ...extra });

test("fase 3.2: botoes por pacote so com a operacao e no estado certo", () => {
  const both = OPS("CORRECT_WEIGHT", "VOID_PACKAGE");
  assert.deepEqual(packageActions(both, PKG()), { correct: true, void: true });
  assert.deepEqual(packageActions(OPS(), PKG()), { correct: false, void: false });
  assert.deepEqual(packageActions(both, PKG({ physicalStatus: "VOIDED" })), { correct: false, void: false });
  assert.deepEqual(packageActions(both, PKG({ billingStatus: "IN_CHARGE" })), { correct: false, void: false });
  // Pago: corrige (vai às Finanças) mas não anula.
  assert.deepEqual(packageActions(both, PKG({ billingStatus: "PAID" })), { correct: true, void: false });
  assert.deepEqual(packageActions(both, PKG({ billingStatus: "PAID", correctionPending: true })), { correct: false, void: false });
  assert.deepEqual(packageActions(both, PKG({ pickupStatus: "PICKED_UP" })), { correct: true, void: false });
});

test("fase 3.2: declarar todos (recepcao aberta com pacotes) e reabrir (recepcao encerrada)", () => {
  const ops = OPS("DECLARE_ALL_RECEIVED", "REOPEN_RECEPTION");
  assert.deepEqual(receptionActions({ ...ops, allPackagesReceivedAt: null, packages: [PKG()] }), { complete: true, reopen: false });
  assert.deepEqual(receptionActions({ ...ops, allPackagesReceivedAt: null, packages: [PKG({ physicalStatus: "VOIDED" })] }), { complete: false, reopen: false });
  assert.deepEqual(receptionActions({ ...ops, allPackagesReceivedAt: "2026-12-17T10:00:00", packages: [PKG()] }), { complete: false, reopen: true });
  assert.deepEqual(receptionActions({ ...OPS(), allPackagesReceivedAt: "2026-12-17T10:00:00", packages: [PKG()] }), { complete: false, reopen: false });
  assert.equal(allowedOperation(ops, "REOPEN_RECEPTION").operation, "REOPEN_RECEPTION");
  assert.equal(allowedOperation(ops, "SET_MINIMUM"), null);
});

test("fase 3.1/3.2: mensagem de erro das escritas", () => {
  assert.equal(weightWriteErrorMessage(new Error("O acerto da taxa minima ja foi cobrado."), "x"), "O acerto da taxa minima ja foi cobrado.");
  assert.match(weightWriteErrorMessage(Object.assign(new Error("a decorrer"), { code: "IDEMPOTENCY_IN_PROGRESS" }), "x"), /ainda está a ser processado/);
  assert.equal(weightWriteErrorMessage(null, "Não foi possível."), "Não foi possível.");
});

test("fase 3.1/3.2: decisoes de 2026-12-17 no painel (motivo do SUPER_ADMIN, fotografia obrigatoria)", () => {
  const view = read("components/admin/weight/weight-order-view.tsx");
  // Correcção: fotografia da nova pesagem obrigatória, validada antes de enviar.
  assert.match(view, /name: "photo", label: "Fotografia da nova pesagem", kind: "file", required: true/);
  assert.match(view, /const photoError = scalePhotoError\(photo\);/);
  // Mínimo: motivo obrigatório só na intervenção excepcional (vem de allowedOperations do backend).
  assert.match(view, /minimumRequest\(view, Boolean\(allowedOperation\(view, "SET_MINIMUM"\)\?\.exceptional\)/);
  assert.match(view, /required: exceptional,/);
  assert.match(view, /if \(exceptional && reason\.length < WEIGHT_REASON_MIN\)/);
  const rates = read("components/admin/weight/weight-rates-view.tsx");
  assert.match(rates, /defineRateRequest\(rates\.defineIsExceptional/);
  assert.match(rates, /if \(exceptional && note\.length < WEIGHT_REASON_MIN\)/);
  assert.match(rates, /rates\.canDefine \? \(/);
  // Nenhum valor monetário passa por Number (arredondamentos): seguem como texto.
  assert.doesNotMatch(view + rates, /Number\(values\./);
});

test("fase 3.1: campo de data e hora no dialogo partilhado", () => {
  const ui = read("components/admin/billing/ui.tsx");
  assert.match(ui, /"checkbox" \| "datetime"/);
  assert.match(ui, /type="datetime-local"/);
});

// ───────────────────────────── fase 3.3: cobranças e pedidos ao balcão ─────────────────────────────

test("fase 3.3: caminhos das cobrancas, so com ids validos e na lista do proxy", () => {
  assert.equal(weightChargesPath(42), "/api/admin/weight/orders/42/charges");
  assert.equal(weightCancelChargePath("9"), "/api/admin/weight/charges/9/cancel");
  assert.equal(weightRequestDecisionPath(5), "/api/admin/weight/charge-requests/5/decision");
  assert.equal(weightChargeRequestPath(42), "/api/admin/weight/orders/42/charge-requests");
  assert.equal(weightCancelRequestPath(9), "/api/admin/weight/charges/9/cancel-requests");
  for (const bad of ["abc", "../1", "-1", 0, 1.5, ""]) {
    for (const build of [weightChargesPath, weightCancelChargePath, weightRequestDecisionPath, weightChargeRequestPath, weightCancelRequestPath]) {
      assert.throws(() => build(bad), /invalido/, String(bad));
    }
  }
  for (const path of [weightChargesPath(1), weightCancelChargePath(1), weightRequestDecisionPath(1), weightChargeRequestPath(1), weightCancelRequestPath(1)]) {
    assert.ok(resolveWeightBackendPath("POST", seg(path.replace("/api/admin/weight/", ""))), path);
    assert.equal(resolveWeightBackendPath("GET", seg(path.replace("/api/admin/weight/", ""))), null, path);
  }
});

const CHARGE_VIEW = (extra) => ({
  ...OPS(),
  packages: [
    PKG({ id: 1, packageNo: 1 }),
    PKG({ id: 2, packageNo: 2, billingStatus: "IN_CHARGE" }),
    PKG({ id: 3, packageNo: 3, physicalStatus: "VOIDED" }),
    PKG({ id: 4, packageNo: 4, billingStatus: "PAYMENT_WAIVED" }),
    PKG({ id: 5, packageNo: 5 }),
    PKG({ id: 6, packageNo: 6, pickupStatus: "PICKED_UP" }),
  ],
  waivers: [{ status: "PENDING", packageNos: [5] }, { status: "REJECTED", packageNos: [1] }],
  minimum: null,
  requests: [],
  ...extra,
});

test("fase 3.3: so se oferecem os pacotes que se podem cobrar", () => {
  assert.deepEqual(chargeablePackages(CHARGE_VIEW()).map((pkg) => pkg.packageNo), [1]);
  assert.equal(topUpDue(CHARGE_VIEW()), 0);
  assert.equal(topUpDue(CHARGE_VIEW({ minimum: { topUpDueMzn: 150.5 } })), 150.5);
  assert.equal(topUpDue(CHARGE_VIEW({ minimum: { topUpDueMzn: 0 } })), 0);
  assert.deepEqual(selectedPackageIds({ pkg_12: "true", pkg_3: "true", pkg_4: "", reason: "true", "pkg_x": "true" }), [3, 12]);
});

test("fase 3.3: botoes das cobrancas por cargo e estado", () => {
  const charge = (status, id = 9) => ({ id, status });
  const finance = chargeActions(CHARGE_VIEW(OPS("MANAGE_CHARGES")));
  assert.equal(finance.create, true);
  assert.equal(finance.request, false);
  assert.equal(finance.cancel(charge("AWAITING_PAYMENT")), true);
  for (const status of ["PAYMENT_SUBMITTED", "PAID", "CANCELLED"]) assert.equal(finance.cancel(charge(status)), false, status);
  assert.equal(finance.requestCancel(charge("AWAITING_PAYMENT")), false);

  const counter = chargeActions(CHARGE_VIEW(OPS("REGISTER_CHARGE_REQUEST")));
  assert.equal(counter.create, false);
  assert.equal(counter.request, true);
  assert.equal(counter.cancel(charge("AWAITING_PAYMENT")), false);
  assert.equal(counter.requestCancel(charge("AWAITING_PAYMENT")), true);
  assert.equal(counter.requestCancel(charge("PAYMENT_SUBMITTED")), true);
  for (const status of ["PAID", "CANCELLED"]) assert.equal(counter.requestCancel(charge(status)), false, status);

  // Nada para cobrar e sem acerto em falta: sem botões de criar; com acerto em falta: aparecem.
  const empty = { packages: [PKG({ billingStatus: "PAID" })], waivers: [], requests: [] };
  assert.equal(chargeActions({ ...empty, ...OPS("MANAGE_CHARGES"), minimum: null }).create, false);
  assert.equal(chargeActions({ ...empty, ...OPS("MANAGE_CHARGES"), minimum: { topUpDueMzn: 100 } }).create, true);

  // Com um pedido de cancelamento à espera das Finanças: decide-se o pedido, não se cancela por fora.
  const pending = CHARGE_VIEW({
    ...OPS("MANAGE_CHARGES", "REGISTER_CHARGE_REQUEST"),
    requests: [{ id: 5, kind: "CANCEL_CHARGE", status: "PENDING_FINANCE", targetChargeId: 9 }],
  });
  assert.equal(chargeActions(pending).cancel(charge("AWAITING_PAYMENT", 9)), false);
  assert.equal(chargeActions(pending).requestCancel(charge("AWAITING_PAYMENT", 9)), false);
  assert.equal(chargeActions(pending).cancel(charge("AWAITING_PAYMENT", 10)), true);
  // Sem cargo: nada.
  const none = chargeActions(CHARGE_VIEW());
  assert.equal(none.create || none.request || none.cancel(charge("AWAITING_PAYMENT")) || none.requestCancel(charge("AWAITING_PAYMENT")), false);
});

test("fase 3.3: decidir pedidos de cancelamento so Financas e so pendentes", () => {
  const request = (status, kind = "CANCEL_CHARGE") => ({ status, kind });
  assert.equal(canDecideRequest(OPS("MANAGE_CHARGES"), request("PENDING_FINANCE")), true);
  assert.equal(canDecideRequest(OPS("REGISTER_CHARGE_REQUEST"), request("PENDING_FINANCE")), false);
  assert.equal(canDecideRequest(OPS("MANAGE_CHARGES"), request("EXECUTED")), false);
  assert.equal(canDecideRequest(OPS("MANAGE_CHARGES"), request("REJECTED")), false);
  assert.equal(canDecideRequest(OPS("MANAGE_CHARGES"), request("PENDING_FINANCE", "CREATE_CHARGE")), false);
  assert.equal(CANCEL_REASON_MIN, 5);
  assert.equal(DECISION_NOTE_MIN, 10);
});

test("fase 3.3: resultado do pedido ao balcao (recusa do sistema nao e um erro escondido)", () => {
  assert.match(requestOutcomeMessage({ kind: "CREATE_CHARGE", status: "REJECTED", outcomeNote: "O pacote 1 ja esta pago.", charge: null }),
    /^Pedido recusado pelo sistema: O pacote 1 ja esta pago\.$/);
  assert.match(requestOutcomeMessage({ kind: "CREATE_CHARGE", status: "EXECUTED", outcomeNote: null, charge: { chargeNo: 3 } }), /cobrança 3 criada pelo sistema/);
  assert.match(requestOutcomeMessage({ kind: "CANCEL_CHARGE", status: "EXECUTED", outcomeNote: null, charge: null }), /cancelada automaticamente/);
  assert.match(requestOutcomeMessage({ kind: "CANCEL_CHARGE", status: "PENDING_FINANCE", outcomeNote: null, charge: null }), /à espera da decisão das Finanças/);
});

test("fase 3.3: no painel o cliente nunca indica valores (so pacotes) e a recusa aparece como erro", () => {
  const view = read("components/admin/weight/weight-order-view.tsx");
  // Fase 3.6 (decisão 12): só pacotes e, para o SUPER_ADMIN, o motivo da intervenção.
  assert.match(view, /const body = reason \? \{ packageIds, reason: reason\.value \} : \{ packageIds \};/);
  assert.match(view, /billingWrite<WeightChargeResult>\(weightChargesPath\(view\.orderId\), "POST", body\)/);
  assert.match(view, /billingWrite<WeightRequestResult>\(weightChargeRequestPath\(view\.orderId\), "POST", \{ packageIds \}\)/);
  assert.match(view, /onDone\(requestOutcomeMessage\(result\), result\.status === "REJECTED"\)/);
  assert.match(view, /tone: notice\.failed \? "error" : "success"/);
  assert.doesNotMatch(view, /amountMzn: values|totalAmountMzn: values/);
});

// ───────────────────────────── fase 3.4: pagamentos, dinheiro do estafeta e faltas ─────────────────────────────

test("fase 3.4: caminhos dos pagamentos e faltas, so com ids validos e na lista do proxy", () => {
  assert.equal(weightConfirmPaymentPath(3), "/api/admin/weight/payments/3/confirm");
  assert.equal(weightRejectPaymentPath("3"), "/api/admin/weight/payments/3/reject");
  assert.equal(weightVoidPaymentPath(3), "/api/admin/weight/payments/3/void");
  assert.equal(weightCounterPaymentPath(9), "/api/admin/weight/charges/9/counter-payments");
  assert.equal(weightCourierPaymentPath(9), "/api/admin/weight/charges/9/courier-payments");
  assert.equal(weightResolveShortfallPath(4), "/api/admin/weight/courier-shortfalls/4/resolve");
  assert.equal(weightShortfallsPath(), "/api/admin/weight/courier-shortfalls");
  assert.equal(weightShortfallsPath("ALL"), "/api/admin/weight/courier-shortfalls/all");
  const builders = [weightConfirmPaymentPath, weightRejectPaymentPath, weightVoidPaymentPath, weightCounterPaymentPath,
    weightCourierPaymentPath, weightResolveShortfallPath];
  for (const bad of ["abc", "../1", "-1", 0, 1.5, ""]) {
    for (const build of builders) assert.throws(() => build(bad), /invalido/, String(bad));
  }
  for (const build of builders) {
    const path = build(1).replace("/api/admin/weight/", "");
    assert.ok(resolveWeightBackendPath("POST", seg(path)), path);
    assert.equal(resolveWeightBackendPath("GET", seg(path)), null, path);
  }
  for (const scope of ["OPEN", "ALL"]) {
    const path = weightShortfallsPath(scope).replace("/api/admin/weight/", "");
    assert.ok(resolveWeightBackendPath("GET", seg(path)), path);
    assert.equal(resolveWeightBackendPath("POST", seg(path)), null, path);
  }
  // Sem parâmetros de consulta: o BFF não os encaminha, por isso nenhum caminho os usa.
  assert.doesNotMatch(read("lib/admin/weight-billing.ts"), /courier-shortfalls\?/);
});

test("fase 3.4: confirmar/rejeitar so transferencias em analise; anular so confirmados por reconciliar", () => {
  const pay = (extra) => ({ method: "BANK_TRANSFER", status: "SUBMITTED", receiptStatus: null, inCourierHandover: null, ...extra });
  const fin = OPS("REVIEW_TRANSFER", "VOID_WEIGHT_PAYMENT");
  assert.deepEqual(paymentActions(fin, pay()), { confirm: true, reject: true, void: false });
  assert.deepEqual(paymentActions(OPS(), pay()), { confirm: false, reject: false, void: false });
  for (const status of ["CONFIRMED", "REJECTED", "VOIDED"]) {
    const result = paymentActions(fin, pay({ status }));
    assert.equal(result.confirm || result.reject, false, status);
  }
  // Balcão e estafeta nascem confirmados: nunca se "confirmam" de novo.
  assert.equal(paymentActions(fin, pay({ method: "COUNTER" })).confirm, false);
  const confirmed = pay({ method: "COUNTER", status: "CONFIRMED", receiptStatus: "PENDING_RECONCILIATION", inCourierHandover: false });
  assert.equal(paymentActions(fin, confirmed).void, true);
  assert.equal(paymentActions(OPS("REVIEW_TRANSFER"), confirmed).void, false, "sem a operacao de anular");
  assert.equal(paymentActions(fin, { ...confirmed, receiptStatus: "RECONCILED" }).void, false, "reconciliado: so reembolso");
  assert.equal(paymentActions(fin, { ...confirmed, inCourierHandover: true }).void, false, "em transferencia do estafeta");
  assert.equal(paymentActions(fin, { ...confirmed, receiptStatus: null }).void, false, "sem estado do recibo");
  assert.equal(REJECT_NOTE_MIN, 5);
  assert.equal(VOID_REASON_MIN, 10);
});

test("fase 3.4: so o valor exacto da cobranca e aceite (decisao 11)", () => {
  assert.equal(exactAmountError("850", "850.00"), null);
  assert.equal(exactAmountError("850,00", 850), null);
  assert.equal(exactAmountError(" 1 275.50 ", "1275.5"), null);
  assert.match(exactAmountError("849.99", "850.00"), /exactamente 850,00\sMZN/);
  assert.match(exactAmountError("900", "850.00"), /exactamente/);
  assert.match(exactAmountError("", "850.00"), /MZN maior que zero/);
  assert.match(exactAmountError("-1", "850.00"), /MZN maior que zero/);
  assert.match(exactAmountError("850.001", "850.00"), /MZN maior que zero/);
});

test("fase 3.4: balcao so Financas e cobranca por pagar; estafeta so em entrega", () => {
  assert.equal(canRecordCounterPayment(OPS("RECORD_COUNTER_PAYMENT"), { status: "AWAITING_PAYMENT" }), true);
  assert.equal(canRecordCounterPayment(OPS(), { status: "AWAITING_PAYMENT" }), false);
  for (const status of ["PAYMENT_SUBMITTED", "PAID", "CANCELLED"]) {
    assert.equal(canRecordCounterPayment(OPS("RECORD_COUNTER_PAYMENT"), { status }), false, status);
  }
  const due = [{ chargeId: 9, chargeNo: 2, totalAmountMzn: 850 }];
  const courier = (orderStatus, ops = OPS("RECORD_COURIER_PAYMENT")) => ({ ...ops, chargesDueOnDelivery: due, delivery: { orderStatus } });
  assert.deepEqual(courierDueCharges(courier("OUT_FOR_DELIVERY")), due);
  assert.deepEqual(courierDueCharges(courier("AWAITING_DELIVERY_PAYMENT")), due);
  assert.deepEqual(courierDueCharges(courier("ARRIVED")), []);
  assert.deepEqual(courierDueCharges(courier("OUT_FOR_DELIVERY", OPS())), []);
  assert.deepEqual(courierDueCharges({ ...OPS("RECORD_COURIER_PAYMENT"), chargesDueOnDelivery: null, delivery: null }), []);
  assert.equal(COURIER_NOTE_MIN, 10);
});

test("fase 3.4: faltas do estafeta - lista para quem ve o dinheiro da equipa, resolver so Financas", () => {
  assert.deepEqual([...WEIGHT_TEAM_CASH_ROLES].sort(), ["ADMIN", "DELIVERY_MANAGER", "FINANCE_MANAGER", "SUPER_ADMIN"]);
  assert.equal(canResolveShortfall(OPS("RESOLVE_COURIER_SHORTFALL"), { status: "OPEN" }), true);
  assert.equal(canResolveShortfall(OPS("RESOLVE_COURIER_SHORTFALL"), { status: "RESOLVED" }), false);
  assert.equal(canResolveShortfall(OPS(), { status: "OPEN" }), false);
  assert.equal(canResolveShortfall(null, { status: "OPEN" }, true), true);
  assert.equal(canResolveShortfall(null, { status: "OPEN" }, false), false);
  assert.equal(SHORTFALL_NOTE_MIN, 10);
  const overview = read("components/admin/weight/weight-overview-view.tsx");
  assert.match(overview, /canPerform\(profile, WEIGHT_TEAM_CASH_ROLES\)/);
  assert.match(overview, /canPerform\(profile, \["FINANCE_MANAGER", "SUPER_ADMIN"\]\)/);
});

test("fase 3.4: estados e etiquetas novas; valores enviados sempre validados", () => {
  assert.equal(weightStatus("payment", "VOIDED").label, "Anulado");
  assert.equal(weightStatus("receipt", "PENDING_RECONCILIATION").label, "Por reconciliar");
  assert.equal(weightStatus("shortfall", "OPEN").label, "Por resolver");
  assert.equal(operationLabel({ operation: "VOID_WEIGHT_PAYMENT", label: "x", exceptional: false }), "Anular pagamentos confirmados por engano");
  assert.equal(operationLabel({ operation: "RESOLVE_COURIER_SHORTFALL", label: "x", exceptional: false }), "Resolver faltas de dinheiro do estafeta");
  const view = read("components/admin/weight/weight-order-view.tsx");
  assert.match(view, /receivedAmountMzn: parseMoneyInput\(values\.receivedAmount\)/);
  assert.match(view, /amountMzn: parseMoneyInput\(values\.amount\)/);
  assert.equal((view.match(/exactAmountError\(/g) ?? []).length, 3, "confirmar, balcao e estafeta validam o valor exacto");
});

// ───────────────────────────── fase 3.6: dispensas de pagamento e motivo do SUPER_ADMIN ─────────────────────────────

test("fase 3.6: caminhos das dispensas, so com ids validos e na lista do proxy", () => {
  assert.equal(weightRequestWaiverPath(42), "/api/admin/weight/orders/42/waivers");
  assert.equal(weightAuthorizeWaiverPath("8"), "/api/admin/weight/waivers/8/authorize");
  assert.equal(weightRejectWaiverPath(8), "/api/admin/weight/waivers/8/reject");
  assert.equal(weightPendingWaiversPath, "/api/admin/weight/waivers/pending");
  const builders = [weightRequestWaiverPath, weightAuthorizeWaiverPath, weightRejectWaiverPath];
  for (const bad of ["abc", "../1", "-1", 0, 1.5, ""]) {
    for (const build of builders) assert.throws(() => build(bad), /invalido/, String(bad));
  }
  for (const build of builders) {
    const path = build(1).replace("/api/admin/weight/", "");
    assert.ok(resolveWeightBackendPath("POST", seg(path)), path);
    assert.equal(resolveWeightBackendPath("GET", seg(path)), null, path);
  }
  assert.ok(resolveWeightBackendPath("GET", seg("waivers/pending")));
  assert.equal(resolveWeightBackendPath("POST", seg("waivers/pending")), null);
});

test("fase 3.6: pedir so com pacotes por cobrar; decidir so Financas, pendente e nunca quem pediu", () => {
  const pkg = (id, packageNo, billingStatus, extra = {}) => ({ id, packageNo, physicalStatus: "RECEIVED", billingStatus, pickupStatus: "AWAITING_PICKUP", ...extra });
  const packages = [pkg(1, 1, "UNBILLED"), pkg(2, 2, "UNBILLED"), pkg(3, 3, "PAID"), pkg(4, 4, "UNBILLED", { physicalStatus: "VOIDED" }),
    pkg(5, 5, "UNBILLED", { pickupStatus: "PICKED_UP" }), pkg(6, 6, "IN_CHARGE")];
  const waivers = [{ id: 7, status: "PENDING", packageNos: [2], requestedBy: "om@test" }];
  assert.deepEqual(waivablePackages({ packages, waivers }).map((p) => p.packageNo), [1]);
  const ops = (...names) => ({ ...OPS(...names), packages, waivers });
  assert.equal(waiverActions(ops("REQUEST_PAYMENT_WAIVER"), "om@test").request, true);
  assert.equal(waiverActions(ops(), "om@test").request, false);
  assert.equal(waiverActions({ ...ops("REQUEST_PAYMENT_WAIVER"), packages: [pkg(3, 3, "PAID")] }, "om@test").request, false);
  const fin = waiverActions(ops("AUTHORIZE_PAYMENT_WAIVER"), "fin@test");
  assert.equal(fin.decide({ status: "PENDING", requestedBy: "om@test" }), true);
  assert.equal(fin.decide({ status: "AUTHORIZED", requestedBy: "om@test" }), false);
  assert.equal(fin.decide({ status: "REJECTED", requestedBy: "om@test" }), false);
  // Quem pediu nunca decide (o backend recusa sempre; o painel esconde os botões).
  assert.equal(waiverActions(ops("AUTHORIZE_PAYMENT_WAIVER"), " OM@Test ").decide({ status: "PENDING", requestedBy: "om@test" }), false);
  assert.equal(waiverActions(ops("REQUEST_PAYMENT_WAIVER"), "fin@test").decide({ status: "PENDING", requestedBy: "om@test" }), false);
  const sa = waiverActions({ ...ops(), allowedOperations: [{ operation: "AUTHORIZE_PAYMENT_WAIVER", label: "x", exceptional: true }] }, "sa@test");
  assert.equal(sa.decideExceptional, true);
  assert.equal(WAIVER_JUSTIFICATION_MIN, 20);
  assert.equal(WAIVER_NOTE_MIN, 10);
  assert.deepEqual([...WEIGHT_WAIVER_READERS].sort(), ["ADMIN", "FINANCE_MANAGER", "ORDER_MANAGER", "SUPER_ADMIN"]);
});

test("fase 3.6: o SUPER_ADMIN indica sempre o motivo nas operacoes das Financas (decisao 12)", () => {
  assert.equal(interventionMin(false, 5), 5);
  assert.equal(interventionMin(true, 5), 10);
  assert.equal(interventionMin(true, 20), 20);
  assert.equal(interventionMin(false), 0);
  const view = read("components/admin/weight/weight-order-view.tsx");
  // Criar cobrança envia o motivo; confirmar e balcão exigem a nota; cancelar e rejeitar sobem o mínimo.
  assert.match(view, /reason \? \{ packageIds, reason: reason\.value \} : \{ packageIds \}/);
  assert.equal((view.match(/label: "Motivo da intervenção"/g) ?? []).length, 3, "criar cobranca, confirmar e balcao");
  assert.match(view, /cancelChargeRequest\(charge, Boolean\(allowedOperation\(view, "MANAGE_CHARGES"\)\?\.exceptional\)/);
  assert.match(view, /rejectTransferDialog\(payment, Boolean\(allowedOperation\(view, "REVIEW_TRANSFER"\)\?\.exceptional\)/);
  assert.match(view, /decideWaiverDialog\(waiver, authorize, Boolean\(allowedOperation\(view, "AUTHORIZE_PAYMENT_WAIVER"\)\?\.exceptional\)/);
  const overview = read("components/admin/weight/weight-overview-view.tsx");
  assert.match(overview, /canPerform\(profile, WEIGHT_WAIVER_READERS\)/);
  assert.match(overview, /useWeightResource<WeightPendingWaiverView\[\]>\(weightPendingWaiversPath\)/);
});

// ───────────────────────────── fase 3.5: correcções depois do pagamento e diferenças ─────────────────────────────

test("fase 3.5: caminhos das correccoes e diferencas, so com ids validos e na lista do proxy", () => {
  assert.equal(weightApproveCorrectionPath(6), "/api/admin/weight/corrections/6/approve");
  assert.equal(weightRejectCorrectionPath("6"), "/api/admin/weight/corrections/6/reject");
  assert.equal(weightSettlementDecisionPath(2), "/api/admin/weight/settlement-reviews/2/decision");
  assert.equal(weightPendingCorrectionsPath, "/api/admin/weight/corrections/pending");
  assert.equal(weightPendingReviewsPath, "/api/admin/weight/settlement-reviews/pending");
  const builders = [weightApproveCorrectionPath, weightRejectCorrectionPath, weightSettlementDecisionPath];
  for (const bad of ["abc", "../1", "-1", 0, 1.5, ""]) {
    for (const build of builders) assert.throws(() => build(bad), /invalido/, String(bad));
  }
  for (const build of builders) {
    const path = build(1).replace("/api/admin/weight/", "");
    assert.ok(resolveWeightBackendPath("POST", seg(path)), path);
    assert.equal(resolveWeightBackendPath("GET", seg(path)), null, path);
  }
  for (const path of ["corrections/pending", "settlement-reviews/pending"]) {
    assert.ok(resolveWeightBackendPath("GET", seg(path)), path);
    assert.equal(resolveWeightBackendPath("POST", seg(path)), null, path);
  }
});

test("fase 3.5: so as escolhas validas para o sentido da diferenca (o backend recusa as outras)", () => {
  assert.deepEqual(settlementChoices("850.00"), ["EXTRA_CHARGE", "ABSORB"]);
  assert.deepEqual(settlementChoices(-850), ["REFUND", "ABSORB"]);
  assert.deepEqual(settlementChoices("0.00"), ["ABSORB"]);
  // Decisão 17: a absorção existe sempre, sem limite de valor.
  assert.deepEqual(settlementChoices("999999999.99"), ["EXTRA_CHARGE", "ABSORB"]);
  assert.deepEqual(Object.keys(SETTLEMENT_CHOICE_LABELS).sort(), ["ABSORB", "EXTRA_CHARGE", "REFUND"]);
  assert.equal(SETTLEMENT_NOTE_MIN, 10);
  assert.equal(CORRECTION_REJECT_MIN, 5);
});

test("fase 3.5: tratar correccoes e decidir diferencas so Financas, pendentes e nunca quem pediu ou causou", () => {
  const fin = financeReviewActions(OPS("REVIEW_WEIGHT_CORRECTION", "DECIDE_SETTLEMENT"), "fin@test");
  assert.equal(fin.reviewCorrection({ status: "PENDING_APPROVAL", requestedBy: "om@test" }), true);
  assert.equal(fin.reviewCorrection({ status: "APPROVED", requestedBy: "om@test" }), false);
  assert.equal(fin.reviewCorrection({ status: "REJECTED", requestedBy: "om@test" }), false);
  assert.equal(fin.decideReview({ status: "PENDING", triggeredBy: "om@test" }), true);
  assert.equal(fin.decideReview({ status: "DECIDED", triggeredBy: "om@test" }), false);
  assert.equal(fin.decideReview({ status: "SUPERSEDED", triggeredBy: "om@test" }), false);
  // Quem pediu a correcção ou causou a diferença nunca a trata (o backend recusa sempre).
  const self = financeReviewActions(OPS("REVIEW_WEIGHT_CORRECTION", "DECIDE_SETTLEMENT"), " SA@Test ");
  assert.equal(self.reviewCorrection({ status: "PENDING_APPROVAL", requestedBy: "sa@test" }), false);
  assert.equal(self.decideReview({ status: "PENDING", triggeredBy: "sa@test" }), false);
  // Decisão 16: quem aprovou a correcção pode decidir a diferença (só conta quem a causou).
  assert.equal(fin.decideReview({ status: "PENDING", triggeredBy: "om@test", decidedBy: null }), true);
  // Sem a operação (ADMIN, operação): nada.
  const admin = financeReviewActions(OPS(), "admin@test");
  assert.equal(admin.reviewCorrection({ status: "PENDING_APPROVAL", requestedBy: "om@test" }), false);
  assert.equal(admin.decideReview({ status: "PENDING", triggeredBy: "om@test" }), false);
  const sa = financeReviewActions({ allowedOperations: [{ operation: "REVIEW_WEIGHT_CORRECTION", label: "x", exceptional: true },
    { operation: "DECIDE_SETTLEMENT", label: "y", exceptional: true }] }, "sa@test");
  assert.equal(sa.correctionExceptional, true);
  assert.equal(sa.settlementExceptional, true);
  assert.deepEqual([...WEIGHT_FINANCE_QUEUE_READERS].sort(), ["ADMIN", "FINANCE_MANAGER", "SUPER_ADMIN"]);
});

test("fase 3.5: dialogos e filas no painel (motivo do SUPER_ADMIN, nada executado, so leitura na visao geral)", () => {
  const view = read("components/admin/weight/weight-order-view.tsx");
  assert.match(view, /reviewCorrectionDialog\(correction, approve, Boolean\(allowedOperation\(view, "REVIEW_WEIGHT_CORRECTION"\)\?\.exceptional\)/);
  assert.match(view, /decideSettlementDialog\(review, Boolean\(allowedOperation\(view, "DECIDE_SETTLEMENT"\)\?\.exceptional\)/);
  assert.match(view, /interventionMin\(exceptional, CORRECTION_REJECT_MIN\)/);
  assert.match(view, /\{ decision, note: note\.value \}/);
  assert.doesNotMatch(view, /Decisões de revisões e correcções chegam numa fase seguinte/);
  const overview = read("components/admin/weight/weight-overview-view.tsx");
  assert.match(overview, /canPerform\(profile, WEIGHT_FINANCE_QUEUE_READERS\)/);
  assert.match(overview, /useWeightResource<WeightPendingCorrectionView\[\]>\(weightPendingCorrectionsPath\)/);
  assert.match(overview, /useWeightResource<WeightPendingReviewView\[\]>\(weightPendingReviewsPath\)/);
});

// ───────────────────────────── fase 3.8: executar as diferenças decididas ─────────────────────────────

test("fase 3.8: criar reembolso ou cobranca adicional so Financas, decidida, uma so vez", async () => {
  const w = await import("../lib/admin/weight-billing.ts");
  assert.equal(w.weightSettlementRefundPath(7), "/api/admin/weight/settlement-reviews/7/refund");
  assert.equal(w.weightSettlementExtraChargePath("7"), "/api/admin/weight/settlement-reviews/7/extra-charge");
  assert.throws(() => w.weightSettlementRefundPath("7/../x"));
  const fin = w.settlementExecutionActions(OPS("EXECUTE_SETTLEMENT"));
  const decided = (decision, executions = []) => ({ status: "DECIDED", decision, executions });
  assert.equal(fin.execute(decided("REFUND")), true);
  assert.equal(fin.execute(decided("EXTRA_CHARGE")), true);
  // A absorção não tem execução; pendente, substituída ou desfeita também não.
  assert.equal(fin.execute(decided("ABSORB")), false);
  for (const status of ["PENDING", "SUPERSEDED", "UNDONE"]) {
    assert.equal(fin.execute({ status, decision: "REFUND", executions: [] }), false, status);
  }
  // Decisão 19: uma só execução activa; uma anulada (histórico) não conta.
  const active = { kind: "REFUND", id: 1, number: 1, status: "REQUESTED", amountMzn: "850.00", active: true };
  assert.equal(fin.execute(decided("REFUND", [active])), false);
  assert.equal(fin.execute(decided("REFUND", [{ ...active, status: "CANCELLED", active: false }])), true);
  assert.equal(w.awaitingExecution(decided("EXTRA_CHARGE")), true);
  assert.equal(w.awaitingExecution(decided("EXTRA_CHARGE", [{ ...active, kind: "EXTRA_CHARGE" }])), false);
  assert.equal(w.activeExecution(decided("REFUND", [active])).id, 1);
  // Sem a operação (ADMIN, operação): nada. SUPER_ADMIN: excepcional.
  assert.equal(w.settlementExecutionActions(OPS()).execute(decided("REFUND")), false);
  const sa = w.settlementExecutionActions({ allowedOperations: [{ operation: "EXECUTE_SETTLEMENT", label: "x", exceptional: true }] });
  assert.equal(sa.exceptional, true);
  // Etiquetas: item, estado desfeito, estados do reembolso e da cobrança.
  assert.equal(w.weightStatus("item", "SETTLEMENT").label, "Diferença de peso");
  assert.equal(w.weightStatus("review", "UNDONE").label, "Decisão desfeita");
  assert.equal(w.executionStatus({ kind: "REFUND", status: "REQUESTED" }).label, "Por aprovar");
  assert.equal(w.executionStatus({ kind: "EXTRA_CHARGE", status: "AWAITING_PAYMENT" }).label, "A aguardar pagamento");
  assert.equal(w.operationLabel({ operation: "APPROVE_WEIGHT_REFUND", label: "x", exceptional: false }),
    "Aprovar, rejeitar ou anular reembolsos de diferenças de peso");
});

test("fase 3.8: reembolso de diferenca de peso na ficha financeira (decisao 20)", async () => {
  const billing = await import("../lib/admin/billing.ts");
  const refund = (extra) => ({ id: 1, refundNo: 1, reasonType: "WEIGHT_SETTLEMENT", status: "REQUESTED", requestedBy: "fin@x.mz",
    attempts: [], destination: null, selfApproval: false, postReviewDueAt: null, postReviewedBy: null, approvedBy: null, ...extra });
  assert.equal(billing.reasonLabel("WEIGHT_SETTLEMENT"), "Diferença de peso");
  // Outra pessoa das Finanças aprova; quem pediu só rejeita ou anula.
  assert.deepEqual(billing.refundActions(refund(), "fin2@x.mz", ["FINANCE_MANAGER"]), ["approve", "reject", "cancel"]);
  assert.deepEqual(billing.refundActions(refund(), "fin@x.mz", ["FINANCE_MANAGER"]), ["reject", "cancel"]);
  // O ADMIN não aprova, não rejeita nem anula um reembolso de peso.
  assert.deepEqual(billing.refundActions(refund(), "admin@x.mz", ["ADMIN"]), []);
  assert.deepEqual(billing.refundActions(refund({ status: "APPROVED" }), "admin@x.mz", ["ADMIN"]), []);
  // SUPER_ADMIN: intervenção (com motivo no diálogo).
  assert.equal(billing.weightRefundMode(["SUPER_ADMIN"]), "intervention");
  assert.equal(billing.weightRefundMode(["FINANCE_MANAGER", "SUPER_ADMIN"]), "routine");
  assert.equal(billing.weightRefundMode(["ADMIN"]), null);
  assert.deepEqual(billing.refundActions(refund(), "sa@x.mz", ["SUPER_ADMIN"]), ["approve", "reject", "cancel"]);
  // Fase 3.12: a devolução do peso de uma encomenda cancelada segue as mesmas regras.
  const cancelled = refund({ reasonType: "WEIGHT_ORDER_CANCELLED" });
  assert.equal(billing.reasonLabel("WEIGHT_ORDER_CANCELLED"), "Peso pago numa encomenda cancelada");
  assert.deepEqual(billing.refundActions(cancelled, "fin2@x.mz", ["FINANCE_MANAGER"]), ["approve", "reject", "cancel"]);
  assert.deepEqual(billing.refundActions(cancelled, "fin@x.mz", ["FINANCE_MANAGER"]), ["reject", "cancel"]);
  assert.deepEqual(billing.refundActions(cancelled, "admin@x.mz", ["ADMIN"]), []);
  // Os outros reembolsos mantêm as regras de sempre (o ADMIN continua a poder).
  assert.deepEqual(billing.refundActions(refund({ reasonType: "OTHER" }), "admin@x.mz", ["ADMIN"]), ["approve", "reject", "cancel"]);
  const view = read("components/admin/billing/finance-order-view.tsx");
  assert.match(view, /refundActions\(refund, actor, roles\)/);
  // Sem auto-aprovação: o pedido de um reembolso de peso envia sempre selfApproval: false.
  assert.match(view, /isWeightRefund\(refund\)\) \{[\s\S]*?selfApproval: false, note: values\.note[\s\S]*?return;/);
});

test("fase 3.8: botoes e estado da execucao na revisao; aviso de pacotes bloqueados", () => {
  const view = read("components/admin/weight/weight-order-view.tsx");
  assert.match(view, /executeSettlementDialog\(review, settlementExecutionActions\(view\)\.exceptional/);
  assert.match(view, /execution\.execute\(review\)/);
  assert.match(view, /Criar reembolso/);
  assert.match(view, /Criar cobrança adicional/);
  assert.match(view, /os pacotes que estão no armazém não são levantados nem entregues/);
  assert.match(view, /href=\{`\/admin\/finance\/orders\/\$\{view\.orderId\}`\}/);
  assert.doesNotMatch(view, /a execução chega numa fase seguinte/);
});

// ───────────────────────────── fase 3.7: levantamento no balcão e código novo ─────────────────────────────

test("fase 3.7: levantamento no balcao com nome, codigo e documento quando nao e o cliente", async () => {
  const w = await import("../lib/admin/weight-billing.ts");
  assert.equal(w.weightPickupPath(42), "/api/admin/weight/orders/42/pickups");
  assert.equal(w.weightRegeneratePickupCodePath("42"), "/api/admin/weight/orders/42/pickup-code/regenerate");
  assert.throws(() => w.weightPickupPath("42/../x"));
  // Só pacotes que o backend marcou como prontos (pagos ou dispensados, por levantar).
  const view = {
    ...OPS("HAND_OVER_PACKAGES"),
    packages: [
      PKG({ id: 1, readyForPickup: true, billingStatus: "PAID" }),
      PKG({ id: 2, readyForPickup: false, billingStatus: "IN_CHARGE" }),
      PKG({ id: 3, readyForPickup: true, billingStatus: "PAID", pickupStatus: "PICKED_UP" }),
    ],
  };
  assert.deepEqual(w.pickablePackages(view).map((p) => p.id), [1]);
  assert.equal(w.pickupActions(view).handOver, true);
  assert.equal(w.pickupActions(view).regenerate, false);
  assert.equal(w.pickupActions({ ...OPS(), packages: view.packages }).handOver, false);
  assert.equal(w.pickupActions({ ...OPS("HAND_OVER_PACKAGES"), packages: [PKG({ readyForPickup: false })] }).handOver, false);
  // O Apoio ao Cliente só gera o código novo.
  const support = w.pickupActions({ ...OPS("REGENERATE_PICKUP_CODE"), packages: [PKG()] });
  assert.deepEqual(support, { handOver: false, regenerate: true });
  assert.equal(w.pickupActions({ ...OPS("REGENERATE_PICKUP_CODE"), packages: [] }).regenerate, false);
  // Pedido: valida como o backend; documento só quando não é o cliente, limpo de espaços, pontos e traços.
  assert.equal(w.pickupRequest({ recipient: "Maria", code: "ABCD2345" }).error, "Escolha pelo menos um pacote.");
  assert.match(w.pickupRequest({ pkg_1: "true", recipient: "Ma", code: "ABCD2345" }).error, /nome/);
  assert.match(w.pickupRequest({ pkg_1: "true", recipient: "Maria", code: " " }).error, /código/);
  assert.match(w.pickupRequest({ pkg_1: "true", recipient: "Maria", code: "abcd2345", notCustomer: "true" }).error, /documento/);
  assert.match(w.pickupRequest({ pkg_1: "true", recipient: "Maria", code: "abcd2345", notCustomer: "true", document: "12-3" }).error, /documento/);
  assert.deepEqual(w.pickupRequest({ pkg_3: "true", pkg_1: "true", recipient: " Joao Vizinho ", code: "abcd 2345", notCustomer: "true", document: "12 3456-78.9a" }).body, {
    packageIds: [1, 3], recipientName: "Joao Vizinho", pickupCode: "ABCD2345", notCustomer: true, document: "123456789A",
  });
  assert.deepEqual(w.pickupRequest({ pkg_1: "true", recipient: "Maria Teste", code: "ABCD2345", notCustomer: "false", document: "IGNORADO1" }).body, {
    packageIds: [1], recipientName: "Maria Teste", pickupCode: "ABCD2345", notCustomer: false, document: null,
  });
  assert.equal(w.pickupDocumentError("AB 123"), null);
  assert.equal(w.normalizePickupDocument("ab.12/34-5"), "AB12345");
  // Lista: tipo e estafeta; respostas antigas sem tipo contam como balcão.
  assert.equal(w.pickupKindLabel({ kind: "HOME_DELIVERY", courierName: "Estafeta Teste" }), "Domicílio · estafeta Estafeta Teste");
  assert.equal(w.pickupKindLabel({ kind: "HOME_DELIVERY", courierName: null }), "Domicílio");
  assert.equal(w.pickupKindLabel({}), "Balcão");
  assert.equal(w.operationLabel({ operation: "REGENERATE_PICKUP_CODE", label: "x", exceptional: false }),
    "Gerar um código de levantamento novo (a pedido do cliente)");
});

test("fase 3.7: a pagina nunca mostra o codigo nem o documento completo", () => {
  const view = read("components/admin/weight/weight-order-view.tsx");
  // O pedido é montado na biblioteca; a página só mostra o fim do documento que o backend envia.
  assert.match(view, /billingWrite<WeightPickupResult>\(weightPickupPath\(view\.orderId\), "POST", request\.body\)/);
  assert.match(view, /pickup\.documentMasked/);
  assert.doesNotMatch(view, /recipientDocument/);
  // O código novo do Apoio ao Cliente não volta na resposta nem aparece na página.
  assert.match(view, /O novo código aparece apenas na conta do cliente/);
});

test("valor do pacote no registo: mesmo escalao e arredondamento do backend", () => {
  const rate = { ratePerKg: 350, tiers: [{ upToKg: 1, ratePerKg: 350 }, { upToKg: "5.000", ratePerKg: "300.00" }, { upToKg: null, ratePerKg: 280 }] };
  const amount = (kg, r = rate) => estimatePackageAmount(r, kg)?.amountMzn;
  assert.equal(amount("0.5"), "175.00");
  assert.equal(amount("1"), "350.00", "o limite pertence ao escalao");
  assert.equal(amount("1.001"), "300.30", "acima do limite, todo o peso paga o preco seguinte");
  assert.equal(amount("5"), "1500.00");
  assert.equal(amount("5.001"), "1400.28");
  assert.equal(estimatePackageAmount(rate, "1.2").tierIndex, 1);
  // Meio centavo arredonda para cima, sem os erros dos numeros com virgula flutuante.
  assert.equal(amount("0.001", { ratePerKg: "5.00" }), "0.01");
  assert.equal(amount("0.001", { ratePerKg: "4.99" }), "0.00");
  assert.equal(amount("1.005", { ratePerKg: "1.00" }), "1.01");
  assert.equal(amount("1", { ratePerKg: null }), undefined);
  assert.equal(amount("abc"), undefined);
});

test("janela de registo: valor a vista, dados opcionais recolhidos e falha da tarifa nao bloqueia", () => {
  const view = read("components/admin/weight/weight-order-view.tsx");
  assert.match(view, /after: \(weight\) => <WeightPackageEstimate weight=\{weight\} minimum=\{view\.minimum\} \/>/);
  assert.match(view, /name: "trackingCode"[^}]*secondary: true/);
  const estimate = read("components/admin/weight/weight-package-estimate.tsx");
  assert.match(estimate, /Valor a cobrar por este pacote/);
  assert.match(estimate, /Pode registar na mesma/);
});
