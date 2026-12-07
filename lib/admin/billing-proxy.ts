// Lista fechada dos endpoints de facturacao, reembolsos e comunicacoes que o painel pode chamar.
// O caminho pedido ao BFF espelha o do backend; tudo o que nao estiver aqui e recusado com 404.
// A autorizacao efectiva continua a ser do backend (SecurityConfig + @PreAuthorize).

export type ProxyMethod = "GET" | "POST" | "PUT";

type Rule = { method: ProxyMethod; pattern: RegExp };

const ID = "\\d{1,18}";

function rule(method: ProxyMethod, template: string): Rule {
  return { method, pattern: new RegExp(`^${template.replaceAll(":id", ID)}$`) };
}

const BILLING_RULES: Rule[] = [
  // Produtos (linhas) e mudancas de preco — /admin/orders/** (papeis de encomendas)
  rule("GET", "orders/:id/external-lines"),
  rule("POST", "orders/:id/external-lines"),
  rule("PUT", "orders/:id/external-lines/:id"),
  rule("POST", "orders/:id/external-lines/:id/remove"),
  rule("GET", "orders/:id/price-adjustments"),
  rule("POST", "orders/:id/price-adjustments"),
  rule("GET", "orders/:id/supplementary-charges"),
  // Cobrancas suplementares e comprovativos — /admin/finance/** (papeis financeiros)
  rule("GET", "finance/supplementary-charges/proofs/open"),
  rule("GET", "finance/supplementary-charges/orders/:id"),
  rule("GET", "finance/supplementary-charges/proofs/:id/evidence-url"),
  rule("POST", "finance/supplementary-charges/proofs/:id/approve"),
  rule("POST", "finance/supplementary-charges/proofs/:id/reject"),
  // Isencoes
  rule("GET", "finance/supplementary-charges/orders/:id/waivers"),
  rule("POST", "finance/supplementary-charges/:id/waivers"),
  rule("POST", "finance/supplementary-charges/waivers/:id/approve"),
  rule("POST", "finance/supplementary-charges/waivers/:id/reject"),
  rule("POST", "finance/supplementary-charges/waivers/:id/post-review"),
  // Reconciliacao
  rule("GET", "finance/receipts/pending"),
  rule("GET", "finance/receipts/orders/:id"),
  rule("POST", "finance/receipts/orders/:id"),
  rule("POST", "finance/receipts/:id/reconcile"),
  rule("POST", "finance/receipts/:id/void"),
  // Reembolsos
  rule("GET", "finance/orders/:id/refund-summary"),
  rule("GET", "finance/orders/:id/refunds"),
  rule("POST", "finance/orders/:id/refunds"),
  rule("POST", "finance/refunds/:id/approve"),
  rule("POST", "finance/refunds/:id/reject"),
  rule("POST", "finance/refunds/:id/cancel"),
  rule("POST", "finance/refunds/:id/post-review"),
  rule("GET", "finance/refunds/post-review/pending"),
  rule("GET", "finance/refunds/:id/destination"),
  rule("POST", "finance/refunds/:id/payouts"),
  rule("POST", "finance/refunds/:id/payouts/:id/result"),
  // E7.1 — fila central de aprovacoes (so leitura)
  rule("GET", "finance/approvals"),
  rule("GET", "finance/approvals/summary"),
  // E7.1 — leitura minima da encomenda para a equipa financeira (FINANCE_MANAGER nao le /admin/orders/**)
  rule("GET", "finance/orders/:id/overview"),
  rule("GET", "finance/orders/:id/lines"),
  rule("GET", "finance/orders/:id/price-adjustments"),
  // E7.1 — ligacoes assinadas de curta duracao para as evidencias
  rule("GET", "finance/receipts/:id/evidence-url"),
  rule("GET", "finance/refunds/:id/evidence-url"),
  rule("GET", "finance/refunds/:id/payouts/:id/evidence-url"),
];

const COMMUNICATION_RULES: Rule[] = [
  rule("GET", "outbox/settings"),
  rule("PUT", "outbox/settings"),
  rule("GET", "dispatches/review"),
  rule("POST", "dispatches/:id/review"),
  rule("GET", "shadow/report"),
  rule("GET", "shadow/summary"),
  rule("GET", "shadow/divergences"),
  rule("POST", "shadow/window/restart"),
  rule("PUT", "shadow/frequent-combinations"),
  // E7.1 — consulta de envios, eventos do outbox e historico administrativo (so leitura)
  rule("GET", "dispatches"),
  rule("GET", "dispatches/:id"),
  rule("GET", "outbox/events"),
  rule("GET", "history"),
];

function resolve(rules: Rule[], prefix: string, method: string, segments: readonly string[]) {
  const upper = method.toUpperCase();
  if (!Array.isArray(segments) || segments.length === 0 || segments.length > 8) return null;
  if (segments.some((segment) => !/^[a-z0-9-]+$/.test(segment))) return null;
  const joined = segments.join("/");
  const match = rules.some((item) => item.method === upper && item.pattern.test(joined));
  return match ? `${prefix}/${joined}` : null;
}

/** Caminho do backend para um pedido a /api/admin/billing/**, ou null se nao for permitido. */
export function resolveBillingBackendPath(method: string, segments: readonly string[]) {
  return resolve(BILLING_RULES, "/admin", method, segments);
}

/** Caminho do backend para um pedido a /api/super-admin/communications/**, ou null se nao for permitido. */
export function resolveCommunicationsBackendPath(method: string, segments: readonly string[]) {
  return resolve(COMMUNICATION_RULES, "/super-admin/communications", method, segments);
}

/**
 * Parametros de consulta aceites (os restantes sao ignorados).
 * - codigos: letras, numeros e alguns separadores (ex.: estados, datas ISO, lista de tipos separada por virgulas);
 * - texto livre de pesquisa (q, recipient, actor): ate 120 caracteres, sem caracteres de controlo.
 * O backend volta a validar cada valor; aqui so se impede lixo e pedidos enormes.
 */
const CODE_KEYS = ["page", "size", "limit", "kind", "from", "to", "status", "channel", "eventType", "orderId", "overdue"] as const;
const TEXT_KEYS = ["q", "recipient", "actor"] as const;

export function forwardQuery(search: URLSearchParams) {
  const out = new URLSearchParams();
  for (const key of CODE_KEYS) {
    const value = search.get(key);
    if (value !== null && value.length > 0 && value.length <= 80 && /^[\w:.,\-]+$/.test(value)) out.set(key, value);
  }
  for (const key of TEXT_KEYS) {
    const value = search.get(key)?.trim();
    if (value && value.length <= 120 && !/[\u0000-\u001f\u007f]/.test(value)) out.set(key, value);
  }
  const text = out.toString();
  return text ? `?${text}` : "";
}
