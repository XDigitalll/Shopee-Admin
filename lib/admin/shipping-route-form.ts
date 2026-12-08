// Formulário das rotas de envio (Finanças → Moedas e rotas).
//
// Lógica pura: valores do formulário, validação e corpo enviado ao backend
// (POST/PATCH /admin/shipping-routes — ver Xdigital ShippingRouteService.apply, que valida o mesmo).
// Este ficheiro não importa nada, para poder ser testado directamente com `node --test`.

export type RouteCustomsType = "PERCENT" | "FIXED";

/** Moedas que o backend aceita numa rota (CurrencyCode, excepto MZN). */
export const ROUTE_CURRENCY_CODES = ["ZAR", "USD", "EUR", "GBP", "CNY"] as const;

export type RouteFormValues = {
  name: string;
  originLocationId: string;
  destinationLocationId: string;
  currencyCode: string;
  shippingFee: string;
  customsType: RouteCustomsType;
  customsValue: string;
  riskPercent: string;
  sitePercent: string;
  estimatedMinDays: string;
  estimatedMaxDays: string;
  notes: string;
  active: boolean;
};

export type RouteFormField = Exclude<keyof RouteFormValues, "active" | "customsType" | "notes">;
export type RouteFormErrors = Partial<Record<RouteFormField, string>>;

export type RoutePayload = {
  originLocationId: number;
  destinationLocationId: number;
  name: string;
  currencyCode: string;
  shippingFee: number;
  customsType: RouteCustomsType;
  customsValue: number;
  customsPercent: number;
  riskPercent: number;
  sitePercent: number;
  estimatedMinDays: number | null;
  estimatedMaxDays: number | null;
  active: boolean;
  notes: string | null;
};

type LocationLike = { id: number; country: string; city: string; label: string };

export type RouteLike = {
  origin: LocationLike;
  destination: LocationLike;
  name: string;
  currencyCode: string;
  shippingFee: number;
  customsType?: RouteCustomsType;
  customsValue?: number;
  customsPercent: number;
  riskPercent: number;
  sitePercent: number;
  estimatedMinDays?: number | null;
  estimatedMaxDays?: number | null;
  estimatedDaysLabel?: string | null;
  active: boolean;
  notes?: string | null;
};

export const EMPTY_ROUTE_FORM: RouteFormValues = {
  name: "",
  originLocationId: "",
  destinationLocationId: "",
  currencyCode: "ZAR",
  shippingFee: "",
  customsType: "PERCENT",
  customsValue: "0",
  riskPercent: "0",
  sitePercent: "0",
  estimatedMinDays: "",
  estimatedMaxDays: "",
  notes: "",
  active: true,
};

/** Número escrito pelo utilizador ("12,5" ou "12.5"). Vazio ou inválido → null. */
export function parseDecimal(value: string): number | null {
  const text = String(value ?? "").trim().replace(/\s+/g, "").replace(",", ".");
  if (!text || !/^-?\d+(\.\d+)?$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseWholeDays(value: string): number | null | "invalid" {
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (!/^\d+$/.test(text)) return "invalid";
  return Number(text);
}

/** Nome sugerido: "País de origem -> Cidade de destino" (o formato das rotas já existentes). */
export function suggestRouteName(origin?: LocationLike | null, destination?: LocationLike | null): string {
  if (!origin || !destination) return "";
  const from = origin.country?.trim() || origin.label;
  const to = destination.city?.trim() || destination.label;
  return `${from} -> ${to}`;
}

export function validateRouteForm(values: RouteFormValues):
  | { ok: true; payload: RoutePayload }
  | { ok: false; errors: RouteFormErrors } {
  const errors: RouteFormErrors = {};

  const originId = Number(values.originLocationId);
  const destinationId = Number(values.destinationLocationId);
  if (!values.originLocationId || !Number.isInteger(originId)) errors.originLocationId = "Escolhe a origem.";
  if (!values.destinationLocationId || !Number.isInteger(destinationId)) errors.destinationLocationId = "Escolhe o destino.";
  if (!errors.originLocationId && !errors.destinationLocationId && originId === destinationId) {
    errors.destinationLocationId = "A origem e o destino têm de ser diferentes.";
  }

  const name = values.name.trim();
  if (!name) errors.name = "Dá um nome à rota.";
  else if (name.length > 180) errors.name = "O nome pode ter no máximo 180 caracteres.";

  const currencyCode = values.currencyCode.trim().toUpperCase();
  if (!(ROUTE_CURRENCY_CODES as readonly string[]).includes(currencyCode)) {
    errors.currencyCode = "Escolhe a moeda em que o envio é pago.";
  }

  const shippingFee = parseDecimal(values.shippingFee);
  if (shippingFee === null) errors.shippingFee = "Indica o custo do envio (0 se não houver).";
  else if (shippingFee < 0) errors.shippingFee = "O custo do envio não pode ser negativo.";

  const customsValue = parseDecimal(values.customsValue);
  if (customsValue === null) errors.customsValue = "Indica a alfândega (0 se não houver).";
  else if (customsValue < 0) errors.customsValue = "A alfândega não pode ser negativa.";
  else if (values.customsType === "PERCENT" && customsValue > 1000) errors.customsValue = "A percentagem tem de estar entre 0 e 1000.";

  const riskPercent = parseDecimal(values.riskPercent);
  if (riskPercent === null) errors.riskPercent = "Indica a percentagem (0 se não houver).";
  else if (riskPercent < 0) errors.riskPercent = "Não pode ser negativa.";

  const sitePercent = parseDecimal(values.sitePercent);
  if (sitePercent === null) errors.sitePercent = "Indica a percentagem (0 se não houver).";
  else if (sitePercent < 0) errors.sitePercent = "Não pode ser negativa.";

  const minDays = parseWholeDays(values.estimatedMinDays);
  const maxDays = parseWholeDays(values.estimatedMaxDays);
  if (minDays === "invalid") errors.estimatedMinDays = "Usa um número inteiro de dias.";
  if (maxDays === "invalid") errors.estimatedMaxDays = "Usa um número inteiro de dias.";
  if (typeof minDays === "number" && typeof maxDays === "number" && minDays > maxDays) {
    errors.estimatedMaxDays = "O prazo máximo não pode ser menor que o mínimo.";
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const customs = customsValue as number;
  return {
    ok: true,
    payload: {
      originLocationId: originId,
      destinationLocationId: destinationId,
      name,
      currencyCode,
      shippingFee: shippingFee as number,
      customsType: values.customsType,
      customsValue: customs,
      customsPercent: values.customsType === "PERCENT" ? customs : 0,
      riskPercent: riskPercent as number,
      sitePercent: sitePercent as number,
      estimatedMinDays: minDays as number | null,
      estimatedMaxDays: maxDays as number | null,
      active: values.active,
      notes: values.notes.trim() || null,
    },
  };
}

function customsOf(route: RouteLike): { type: RouteCustomsType; value: number } {
  const type: RouteCustomsType = route.customsType === "FIXED" ? "FIXED" : "PERCENT";
  return { type, value: route.customsValue ?? route.customsPercent ?? 0 };
}

/** Valores do formulário para editar uma rota existente. */
export function routeToForm(route: RouteLike): RouteFormValues {
  const customs = customsOf(route);
  const text = (value: number | null | undefined) => (value == null ? "" : String(value));
  return {
    name: route.name,
    originLocationId: String(route.origin.id),
    destinationLocationId: String(route.destination.id),
    currencyCode: route.currencyCode,
    shippingFee: text(route.shippingFee),
    customsType: customs.type,
    customsValue: text(customs.value),
    riskPercent: text(route.riskPercent),
    sitePercent: text(route.sitePercent),
    estimatedMinDays: text(route.estimatedMinDays),
    estimatedMaxDays: text(route.estimatedMaxDays),
    notes: route.notes ?? "",
    active: route.active,
  };
}

/** Corpo completo de uma rota existente (o PATCH do backend substitui todos os campos). */
export function routeToPayload(route: RouteLike, overrides: Partial<Pick<RoutePayload, "active">> = {}): RoutePayload {
  const customs = customsOf(route);
  return {
    originLocationId: route.origin.id,
    destinationLocationId: route.destination.id,
    name: route.name,
    currencyCode: route.currencyCode,
    shippingFee: route.shippingFee,
    customsType: customs.type,
    customsValue: customs.value,
    customsPercent: customs.type === "PERCENT" ? customs.value : 0,
    riskPercent: route.riskPercent,
    sitePercent: route.sitePercent,
    estimatedMinDays: route.estimatedMinDays ?? null,
    estimatedMaxDays: route.estimatedMaxDays ?? null,
    active: overrides.active ?? route.active,
    notes: route.notes ?? null,
  };
}

export type RouteSummaryRow = { label: string; value: string };

/** Linhas do cartão de uma rota, já legíveis. */
export function describeRoute(route: RouteLike): RouteSummaryRow[] {
  const customs = customsOf(route);
  return [
    { label: "Envio", value: `${route.shippingFee} ${route.currencyCode}` },
    { label: "Alfândega", value: customs.type === "FIXED" ? `${customs.value} MZN fixos` : `${customs.value}%` },
    { label: "Risco", value: `${route.riskPercent}%` },
    { label: "Serviço ShopeeMz", value: `${route.sitePercent}%` },
    { label: "Prazo", value: route.estimatedDaysLabel?.trim() || "a confirmar" },
  ];
}

/** Activas primeiro, depois por nome. */
export function sortRoutes<T extends { name: string; active: boolean }>(routes: T[]): T[] {
  return [...routes].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, "pt"));
}
