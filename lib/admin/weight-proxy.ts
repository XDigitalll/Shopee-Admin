// Cobrança por peso — lista FECHADA dos endpoints que o painel pode chamar através de /api/admin/weight/**.
// Fase 1: só os cinco GET de consulta da fase 0 do backend. Tudo o resto (outro método, outro caminho, ids inválidos,
// segmentos estranhos) é recusado com 404 sem chegar ao backend.
// A autorização efectiva é sempre do backend (SecurityConfig + @PreAuthorize + WeightVisibility).

export type WeightProxyMethod = "GET";

const ID = "\\d{1,18}";

const WEIGHT_GET_RULES: RegExp[] = [
  "orders/:id",
  "rates",
  "packages/:id/scale-photo-url",
  "photos/:id/url",
  "payments/:id/proof-url",
].map((template) => new RegExp(`^${template.replaceAll(":id", ID)}$`));

/** Caminho do backend (/admin/weight/...) para um pedido ao BFF, ou null se não for permitido. */
export function resolveWeightBackendPath(method: string, segments: readonly string[]) {
  if (String(method).toUpperCase() !== "GET") return null;
  if (!Array.isArray(segments) || segments.length === 0 || segments.length > 4) return null;
  if (segments.some((segment) => typeof segment !== "string" || !/^[a-z0-9-]+$/.test(segment))) return null;
  const joined = segments.join("/");
  return WEIGHT_GET_RULES.some((pattern) => pattern.test(joined)) ? `/admin/weight/${joined}` : null;
}
