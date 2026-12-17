import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { resolveBillingBackendPath } from "../lib/admin/billing-proxy.ts";
import { ROLE_ACCESS, ROUTE_ACCESS_RULES, getModuleForPath, hasModuleAccess } from "../lib/admin/roles.ts";
import {
  formatKg,
  isWeightId,
  operationLabel,
  optionalPackageText,
  parseOrderIdInput,
  parseWeightKgInput,
  rateTiming,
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

test("proxy da cobranca por peso: so os cinco GET da fase 0", () => {
  const allowed = [
    ["orders/42", "/admin/weight/orders/42"],
    ["rates", "/admin/weight/rates"],
    ["packages/7/scale-photo", "/admin/weight/packages/7/scale-photo"],
    ["photos/9/file", "/admin/weight/photos/9/file"],
    ["payments/3/proof", "/admin/weight/payments/3/proof"],
  ];
  for (const [path, backend] of allowed) {
    assert.equal(resolveWeightBackendPath("GET", seg(path)), backend, path);
    assert.equal(resolveWeightBackendPath("get", seg(path)), backend, `get minusculo ${path}`);
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]) {
      assert.equal(resolveWeightBackendPath(method, seg(path)), null, `${method} ${path}`);
    }
  }
});

test("proxy da cobranca por peso: a unica escrita e POST orders/:id/packages (fase 2)", () => {
  assert.equal(resolveWeightBackendPath("POST", seg("orders/42/packages")), "/admin/weight/orders/42/packages");
  assert.equal(resolveWeightBackendPath("post", seg("orders/42/packages")), "/admin/weight/orders/42/packages");
  for (const method of ["GET", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "CONSTRUCTOR", "__proto__"]) {
    assert.equal(resolveWeightBackendPath(method, seg("orders/42/packages")), null, method);
  }
  const refusedPost = [
    "orders/42",
    "orders/abc/packages",
    "orders/1234567890123456789/packages",
    "orders/42/packages/7",
    "orders/42/packages/7/void",
    "orders/42/packages/7/correct",
    "orders/42/all-received",
    "orders/42/reopen",
    "orders/42/pickups",
    "orders/42/charges",
    "rates",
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
  assert.match(sidebar, /\{ module: "weightBilling", label: "Cobrança por peso", href: "\/admin\/weight", icon: BoxIcon \}/);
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

test("modulo de peso: a unica escrita e a recepcao de pacote, so na vista da encomenda", () => {
  for (const file of ["weight-common.tsx", "weight-rates-view.tsx", "weight-overview-view.tsx", "weight-invalid-order.tsx"]) {
    const source = read(`components/admin/weight/${file}`);
    assert.doesNotMatch(source, /billingWrite|method:\s*"(POST|PUT|PATCH|DELETE)"|Idempotency-Key/, file);
  }
  const view = read("components/admin/weight/weight-order-view.tsx");
  assert.doesNotMatch(view, /method:\s*"(POST|PUT|PATCH|DELETE)"|Idempotency-Key|adminApiFetch/);
  const writes = view.match(/billingWrite(<[^>]*>)?\(/g) ?? [];
  assert.equal(writes.length, 1, "uma unica chamada de escrita");
  assert.match(view, /billingWrite<WeightPackageReceived>\(weightReceivePackagePath\(orderId\), "POST", form\)/);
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
  assert.match(rates, /<span className="whitespace-nowrap">\{money\(rate\.ratePerKg/);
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
