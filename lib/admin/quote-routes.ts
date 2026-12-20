// Cotacao com varias rotas: produtos de paises/lojas diferentes num so pedido e num so pagamento em MZN.
// O admin escolhe a rota de cada produto; produtos com a mesma rota formam um grupo que paga o transporte uma vez
// e usa a moeda, o cambio, a alfandega, o risco, o servico e o prazo dessa rota. O backend
// (QuoteService.planRouteGroups) faz a mesma conta; aqui so se mostra a pre-visualizacao e se monta o pedido.

import type { OrderLine } from "@/lib/admin/billing";
import type { LinePrices } from "@/lib/admin/quote-lines";
import type { ShippingRouteOption } from "@/lib/admin/types";

/** Rota escolhida para cada produto, por id da linha (null/ausente = rota da cotacao). */
export type LineRoutes = Record<string, number | null>;

/** Ajustes do admin por rota (por id da rota): cambio manual e transporte diferente do da rota. */
export type RouteAdjustments = Record<string, { exchangeRate?: number | null; shippingFee?: number | null; freightEnabled?: boolean }>;

/** A compra tem frete? Manda o interruptor; num rascunho antigo, sem ele, tem frete se já tiver valor. */
export function hasFreight(value: { shippingFee?: number | null; freightEnabled?: boolean } | null | undefined) {
  return value?.freightEnabled ?? Number(value?.shippingFee || 0) > 0;
}

export type RouteGroupLines = { routeId: number; lines: OrderLine[] };

function money(value: number) {
  return Math.round(value * 100) / 100;
}

function positive(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

/** Rota efectiva de um produto: a escolhida para ele ou, se nenhuma, a rota da cotacao. */
export function lineRouteId(line: OrderLine, lineRoutes: LineRoutes | null | undefined, defaultRouteId: number | null | undefined) {
  const chosen = lineRoutes?.[String(line.id)];
  return chosen ?? defaultRouteId ?? null;
}

/** Produtos agrupados pela rota, pela ordem dos produtos. Produtos sem rota ficam de fora. */
export function groupLinesByRoute(lines: OrderLine[], lineRoutes: LineRoutes | null | undefined, defaultRouteId: number | null | undefined) {
  const groups: RouteGroupLines[] = [];
  for (const line of lines) {
    const routeId = lineRouteId(line, lineRoutes, defaultRouteId);
    if (routeId == null) continue;
    const group = groups.find((item) => item.routeId === routeId);
    if (group) group.lines.push(line);
    else groups.push({ routeId, lines: [line] });
  }
  return groups;
}

/** Duas ou mais rotas diferentes nos produtos: a cotacao passa a ter um grupo por rota. */
export function isMultiRoute(lines: OrderLine[], lineRoutes: LineRoutes | null | undefined, defaultRouteId: number | null | undefined) {
  return groupLinesByRoute(lines, lineRoutes, defaultRouteId).length >= 2;
}

/** Rotas com que o ecra comeca: as do rascunho; senao as da cotacao anterior (quando tinha varias rotas). */
export function initialLineRoutes(lines: OrderLine[], draftRoutes: LineRoutes | null | undefined): LineRoutes {
  const routes: LineRoutes = {};
  for (const line of lines) {
    const fromDraft = draftRoutes?.[String(line.id)];
    const fromQuote = line.price?.routeId ?? null;
    if (fromDraft != null) routes[String(line.id)] = fromDraft;
    else if (fromQuote != null) routes[String(line.id)] = fromQuote;
  }
  return routes;
}

export type RouteGroupPreview = {
  routeId: number;
  route: ShippingRouteOption | null;
  lines: OrderLine[];
  currency: string;
  exchangeRate: number;
  productOrigin: number;
  shippingOrigin: number;
  productMzn: number;
  shippingMzn: number;
  riskMzn: number;
  customsMzn: number;
  siteMzn: number;
  totalMzn: number;
};

/**
 * Pre-visualizacao de um grupo, com a mesma conta do backend (PricingCalculationService.calculateRouteQuote):
 * produto e transporte convertidos com o cambio do grupo; risco, alfandega (% ou fixa em MZN) e servico
 * calculados sobre o produto em MZN; cada parcela arredondada a 2 casas.
 */
export function previewRouteGroup(
  group: RouteGroupLines,
  route: ShippingRouteOption | null,
  prices: LinePrices,
  exchangeRate: number,
  adjustment?: { shippingFee?: number | null; freightEnabled?: boolean } | null,
): RouteGroupPreview {
  const rate = positive(exchangeRate);
  const productOrigin = money(group.lines.reduce(
    (total, line) => total + money(positive(prices[String(line.id)]) * Number(line.quantity || 1)), 0));
  const shippingOrigin = hasFreight(adjustment) ? money(positive(adjustment?.shippingFee) || positive(route?.shippingFee)) : 0;
  const productMzn = money(productOrigin * rate);
  const shippingMzn = money(shippingOrigin * rate);
  const riskMzn = money(productMzn * positive(route?.riskPercent) / 100);
  const customsValue = positive(route?.customsValue ?? route?.customsPercent);
  const customsMzn = (route?.customsType || "PERCENT") === "FIXED" ? money(customsValue) : money(productMzn * customsValue / 100);
  const siteMzn = money(productMzn * positive(route?.sitePercent) / 100);
  return {
    routeId: group.routeId,
    route,
    lines: group.lines,
    currency: String(route?.currencyCode || ""),
    exchangeRate: rate,
    productOrigin,
    shippingOrigin,
    productMzn,
    shippingMzn,
    riskMzn,
    customsMzn,
    siteMzn,
    totalMzn: money(productMzn + shippingMzn + riskMzn + customsMzn + siteMzn),
  };
}

export function sumRouteGroups(groups: RouteGroupPreview[]) {
  const sum = (field: keyof Pick<RouteGroupPreview, "productMzn" | "shippingMzn" | "riskMzn" | "customsMzn" | "siteMzn" | "totalMzn">) =>
    money(groups.reduce((total, group) => total + group[field], 0));
  return {
    productMzn: sum("productMzn"),
    shippingMzn: sum("shippingMzn"),
    riskMzn: sum("riskMzn"),
    customsMzn: sum("customsMzn"),
    siteMzn: sum("siteMzn"),
    totalMzn: sum("totalMzn"),
  };
}

/** Primeiro grupo sem cambio (para a mensagem de bloqueio). */
export function firstGroupWithoutRate(groups: RouteGroupPreview[]) {
  return groups.find((group) => group.exchangeRate <= 0) ?? null;
}

/** Corpo "lines" com a rota de cada produto. */
export function toRoutedLinePrices(lines: OrderLine[], prices: LinePrices, lineRoutes: LineRoutes, defaultRouteId: number | null | undefined) {
  return lines.map((line) => ({
    lineId: line.id,
    unitPrice: positive(prices[String(line.id)]),
    routeId: lineRouteId(line, lineRoutes, defaultRouteId),
  }));
}

/** Corpo "routeGroups": so os ajustes que o admin fez (o resto o backend tira da rota e do cambio activo). */
export function toRouteGroupAdjustments(groups: RouteGroupLines[], adjustments: RouteAdjustments | null | undefined) {
  return groups.map((group) => {
    const adjustment = adjustments?.[String(group.routeId)];
    const exchangeRate = positive(adjustment?.exchangeRate);
    const shippingEnabled = hasFreight(adjustment);
    const shippingFee = shippingEnabled ? positive(adjustment?.shippingFee) : 0;
    return {
      routeId: group.routeId,
      ...(exchangeRate ? { exchangeRate } : {}),
      ...(shippingFee ? { shippingFee } : {}),
      shippingEnabled,
      // A percentagem do site deixou de existir: sem isto o backend usaria a da rota.
      commissionPercentage: 0,
    };
  });
}
