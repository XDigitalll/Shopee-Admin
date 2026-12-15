// Cotacao por produto (pedido externo com varios produtos).
// Cada produto tem o seu preco unitario na moeda de origem; envio, alfandega, reserva e taxa do site
// continuam a ser do pedido inteiro. O backend (ExternalOrderLineService.preparePricing) recalcula
// baseAmount = soma de preco x quantidade e grava o preco de cada produto; aqui so se mostra e valida.

import type { OrderLine } from "@/lib/admin/billing";

/** Preco unitario (moeda de origem) escolhido para cada produto, por id da linha. */
export type LinePrices = Record<string, number>;

const STORE_LABELS: Record<string, string> = {
  SHEIN: "Shein",
  TEMU: "Temu",
  AMAZON: "Amazon",
  ALI_EXPRESS: "AliExpress",
  ALIEXPRESS: "AliExpress",
  ZARA: "Zara",
  ASOS: "ASOS",
  EBAY: "eBay",
  MR_PRICE: "Mr Price",
  OTHER: "Outra loja",
};

export function lineStoreLabel(store: string | null | undefined) {
  if (!store) return "Loja externa";
  if (STORE_LABELS[store]) return STORE_LABELS[store];
  return store
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/** Produtos que ainda contam para a cotacao, pela ordem do pedido. */
export function activeQuoteLines(lines: OrderLine[] | null | undefined): OrderLine[] {
  return (lines ?? [])
    .filter((line) => String(line.status ?? "").toUpperCase() === "ACTIVE")
    .slice()
    .sort((a, b) => a.lineNo - b.lineNo);
}

/** Com mais de um produto activo a cotacao e feita por produto. */
export function quotesPerProduct(lines: OrderLine[]) {
  return lines.length > 1;
}

function money(value: number) {
  return Math.round(value * 100) / 100;
}

function unitPrice(prices: LinePrices, line: OrderLine) {
  const value = Number(prices[String(line.id)]);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Valor dos produtos na moeda de origem (o mesmo calculo do backend, arredondado a 2 casas por produto). */
export function linesBaseAmount(lines: OrderLine[], prices: LinePrices) {
  return money(lines.reduce((total, line) => total + money(unitPrice(prices, line) * Number(line.quantity || 1)), 0));
}

/** Primeiro produto sem preco (para a mensagem "Indica o preco do produto N."). */
export function firstLineWithoutPrice(lines: OrderLine[], prices: LinePrices): OrderLine | null {
  return lines.find((line) => unitPrice(prices, line) <= 0) ?? null;
}

/** Corpo "lines" do pedido de cotacao: preco unitario de cada produto activo. */
export function toQuoteLinePrices(lines: OrderLine[], prices: LinePrices) {
  return lines.map((line) => ({ lineId: line.id, unitPrice: unitPrice(prices, line) }));
}

/**
 * Precos com que o ecra comeca: os do rascunho guardado; senao os da cotacao activa (re-cotacao).
 * Ids de produtos que ja nao estao activos sao ignorados.
 */
export function initialLinePrices(lines: OrderLine[], draftPrices: LinePrices | null | undefined): LinePrices {
  const prices: LinePrices = {};
  for (const line of lines) {
    const fromDraft = Number(draftPrices?.[String(line.id)]);
    const fromQuote = Number(line.price?.unitPriceOrigin);
    if (Number.isFinite(fromDraft) && fromDraft > 0) prices[String(line.id)] = fromDraft;
    else if (Number.isFinite(fromQuote) && fromQuote > 0) prices[String(line.id)] = fromQuote;
  }
  return prices;
}
