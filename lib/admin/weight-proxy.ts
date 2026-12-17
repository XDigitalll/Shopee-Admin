// Cobrança por peso — lista FECHADA dos endpoints que o painel pode chamar através de /api/admin/weight/**.
// Fase 1: os cinco GET de consulta. Fase 2: uma única escrita, POST orders/:id/packages (recepção e pesagem de um
// pacote). Tudo o resto (outro método, outro caminho, ids inválidos, segmentos estranhos) é recusado com 404 sem
// chegar ao backend.
// A autorização efectiva é sempre do backend (SecurityConfig + @PreAuthorize + WeightVisibility).

export type WeightProxyMethod = "GET" | "POST";

const ID = "\\d{1,18}";

function compile(templates: string[]) {
  return templates.map((template) => new RegExp(`^${template.replaceAll(":id", ID)}$`));
}

const WEIGHT_RULES: Record<WeightProxyMethod, RegExp[]> = {
  GET: compile(["orders/:id", "rates", "packages/:id/scale-photo-url", "photos/:id/url", "payments/:id/proof-url"]),
  POST: compile(["orders/:id/packages"]),
};

/** Caminho do backend (/admin/weight/...) para um pedido ao BFF, ou null se não for permitido. */
export function resolveWeightBackendPath(method: string, segments: readonly string[]) {
  const verb = String(method).toUpperCase();
  if (verb !== "GET" && verb !== "POST") return null;
  const rules = WEIGHT_RULES[verb];
  if (!Array.isArray(segments) || segments.length === 0 || segments.length > 4) return null;
  if (segments.some((segment) => typeof segment !== "string" || !/^[a-z0-9-]+$/.test(segment))) return null;
  const joined = segments.join("/");
  return rules.some((pattern) => pattern.test(joined)) ? `/admin/weight/${joined}` : null;
}
