import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  activeQuoteLines,
  firstLineWithoutPrice,
  initialLinePrices,
  lineStoreLabel,
  linesBaseAmount,
  quotesPerProduct,
  toQuoteLinePrices,
} from "../lib/admin/quote-lines.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const line = (id, lineNo, quantity = 1, extra = {}) => ({
  id, lineNo, quantity, status: "ACTIVE", store: "ZARA", link: null, description: null, photoUrls: [], price: null, ...extra,
});

describe("cotacao por produto — regras", () => {
  it("so conta produtos activos, pela ordem do pedido", () => {
    const lines = activeQuoteLines([line(3, 2), line(1, 1), line(9, 3, 1, { status: "REMOVED_BY_ADMIN" })]);
    assert.deepEqual(lines.map((l) => l.id), [1, 3]);
    assert.equal(quotesPerProduct(lines), true);
    assert.equal(quotesPerProduct([line(1, 1)]), false);
  });

  it("valor dos produtos = soma de preco x quantidade (como o backend)", () => {
    const lines = [line(1, 1, 2), line(2, 2, 1)];
    assert.equal(linesBaseAmount(lines, { 1: 199.99, 2: 350 }), 749.98);
    assert.equal(linesBaseAmount(lines, { 1: 100 }), 200);
  });

  it("indica o primeiro produto sem preco e envia o preco de cada produto", () => {
    const lines = [line(1, 1), line(2, 2)];
    assert.equal(firstLineWithoutPrice(lines, { 1: 10 })?.lineNo, 2);
    assert.equal(firstLineWithoutPrice(lines, { 1: 10, 2: 0 })?.lineNo, 2);
    assert.equal(firstLineWithoutPrice(lines, { 1: 10, 2: 5 }), null);
    assert.deepEqual(toQuoteLinePrices(lines, { 1: 10, 2: 5 }), [{ lineId: 1, unitPrice: 10 }, { lineId: 2, unitPrice: 5 }]);
  });

  it("comeca com os precos do rascunho; senao os da cotacao activa", () => {
    const lines = [line(1, 1, 1, { price: { unitPriceOrigin: "120.50" } }), line(2, 2)];
    assert.deepEqual(initialLinePrices(lines, null), { 1: 120.5 });
    assert.deepEqual(initialLinePrices(lines, { 1: 99, 2: 40, 7: 5 }), { 1: 99, 2: 40 });
  });

  it("nome da loja legivel", () => {
    assert.equal(lineStoreLabel("MR_PRICE"), "Mr Price");
    assert.equal(lineStoreLabel("SHEIN"), "Shein");
    assert.equal(lineStoreLabel("FOREVER_NEW"), "Forever New");
    assert.equal(lineStoreLabel(null), "Loja externa");
  });
});

describe("cotacao por produto — ecra e BFF", () => {
  const view = read("components/admin/external-order-quote-view.tsx");
  const route = read("app/api/admin/orders/[id]/quote/route.ts");

  it("carrega os produtos do pedido e mostra cada um com as suas fotos", () => {
    assert.match(view, /`\/api\/admin\/billing\/orders\/\$\{orderId\}\/external-lines`/);
    assert.match(view, /<QuoteProductCards lines=\{quoteLines\} \/>/);
    assert.match(view, /Preco de cada produto \(unidade, em \{selectedCurrency\}\)/);
  });

  it("publica o preco de cada produto e recusa produto sem preco", () => {
    assert.match(view, /payload\.lines = toQuoteLinePrices\(quoteLines, draft\.linePrices \?\? \{\}\)/);
    assert.match(view, /Indica o preco do produto \$\{missing\.lineNo\}\./);
  });

  it("o BFF deixa passar os precos por produto para o backend", () => {
    assert.match(route, /normalized\.lines = payload\.lines\.map/);
  });
});
