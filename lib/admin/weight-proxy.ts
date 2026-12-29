// Cobrança por peso — lista FECHADA dos endpoints que o painel pode chamar através de /api/admin/weight/**.
// Fase 1: os cinco GET de consulta. Fase 2: POST orders/:id/packages (recepção e pesagem de um pacote). Fase 3.0: os
// três ficheiros privados chegam em BYTES (já não há ligações temporárias). Fase 3.1: nova tarifa e taxa mínima.
// Fase 3.2: corrigir, anular, declarar todos recebidos e reabrir a recepção. Fase 3.3: cobranças (criar, cancelar,
// decidir pedidos de cancelamento) e pedidos do cliente registados ao balcão. Fase 3.4: confirmar/rejeitar/anular
// pagamentos, pagamento ao balcão, dinheiro do estafeta e faltas do estafeta (lista e resolver). Fase 3.6: dispensas de
// pagamento (pedir, autorizar, rejeitar e fila das pendentes). Fase 3.5: aprovar/rejeitar correcções de pacotes já
// pagos, decidir diferenças e as duas filas das Finanças. Fase 3.8: executar a decisão (criar o reembolso ou a cobrança
// adicional). Fase 3.11: filas dos comprovativos por validar e das cobranças paradas. Fase 3.12: pedir a devolução do
// peso pago numa encomenda cancelada. Fase 3.14: avisar o cliente da chegada e
// fechar, por excepção, uma entrega já feita sem pesagem; no balcão, encontrar a encomenda pelo código do cliente ou
// pelo número (order-lookup: POST só para o código não ficar no endereço). Tudo o resto (outro método, outro
// caminho, ids inválidos, segmentos estranhos) é recusado com 404 sem chegar ao backend.
// A autorização efectiva é sempre do backend (SecurityConfig + @PreAuthorize + WeightVisibility).

export type WeightProxyMethod = "GET" | "POST";

const ID = "\\d{1,18}";

function compile(templates: string[]) {
  return templates.map((template) => new RegExp(`^${template.replaceAll(":id", ID)}$`));
}

const WEIGHT_RULES: Record<WeightProxyMethod, RegExp[]> = {
  GET: compile([
    "orders/:id",
    "rates",
    "packages/:id/scale-photo",
    "photos/:id/file",
    "payments/:id/proof",
    "courier-shortfalls",
    "courier-shortfalls/all",
    "waivers/pending",
    "corrections/pending",
    "settlement-reviews/pending",
    "payments/pending",
    "charges/overdue",
    "open-orders",
  ]),
  POST: compile([
    "orders/:id/packages",
    "rates",
    "orders/:id/minimum",
    "packages/:id/corrections",
    "packages/:id/void",
    "orders/:id/reception/complete",
    "orders/:id/reception/reopen",
    "orders/:id/charges",
    "charges/:id/cancel",
    "charge-requests/:id/decision",
    "orders/:id/charge-requests",
    "charges/:id/cancel-requests",
    "payments/:id/confirm",
    "payments/:id/reject",
    "payments/:id/void",
    "charges/:id/counter-payments",
    "charges/:id/courier-payments",
    "courier-shortfalls/:id/resolve",
    "orders/:id/waivers",
    "waivers/:id/authorize",
    "waivers/:id/reject",
    "corrections/:id/approve",
    "corrections/:id/reject",
    "settlement-reviews/:id/decision",
    "settlement-reviews/:id/refund",
    "settlement-reviews/:id/extra-charge",
    "orders/:id/pickups",
    "orders/:id/pickup-code/regenerate",
    "orders/:id/cancellation-refunds",
    "orders/:id/arrival-notice",
    "orders/:id/close-without-weighing",
    "order-lookup",
  ]),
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

const FILE_RULES = compile(["packages/:id/scale-photo", "photos/:id/file", "payments/:id/proof"]);

/** Verdadeiro quando o caminho do backend devolve um ficheiro (bytes), não JSON. */
export function isWeightFileBackendPath(backendPath: string) {
  const prefix = "/admin/weight/";
  return backendPath.startsWith(prefix) && FILE_RULES.some((pattern) => pattern.test(backendPath.slice(prefix.length)));
}

/** Tipos que o painel aceita mostrar (o backend confirma-os pelos primeiros bytes do ficheiro). */
export const WEIGHT_FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;

export function weightFileType(contentType: string | null | undefined) {
  const type = String(contentType ?? "").split(";")[0].trim().toLowerCase();
  return (WEIGHT_FILE_TYPES as readonly string[]).includes(type) ? type : null;
}
