import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  firstGroupWithoutRate,
  groupLinesByRoute,
  initialLineRoutes,
  isMultiRoute,
  hasFreight,
  previewRouteGroup,
  sumRouteGroups,
  toRouteGroupAdjustments,
  toRoutedLinePrices,
} from "../lib/admin/quote-routes.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const line = (id, lineNo, quantity, price = null) => ({ id, lineNo, quantity, store: "SHEIN", status: "ACTIVE", price });
const za = { id: 1, name: "Africa do Sul -> Maputo", currencyCode: "ZAR", shippingFee: 100, customsType: "PERCENT", customsValue: 10, customsPercent: 10, riskPercent: 5, sitePercent: 15 };
const us = { id: 2, name: "EUA -> Maputo", currencyCode: "USD", shippingFee: 20, customsType: "PERCENT", customsValue: 20, customsPercent: 20, riskPercent: 5, sitePercent: 15 };
const lines = [line(101, 1, 2), line(102, 2, 1), line(103, 3, 1)];
const prices = { 101: 250, 102: 100, 103: 25 };

describe("cotacao com varias rotas (admin)", () => {
  it("agrupa por rota: os produtos sem escolha usam a rota da cotacao", () => {
    const groups = groupLinesByRoute(lines, { 103: 2 }, 1);
    assert.deepEqual(groups.map((group) => [group.routeId, group.lines.map((item) => item.id)]), [[1, [101, 102]], [2, [103]]]);
    assert.equal(isMultiRoute(lines, { 103: 2 }, 1), true);
    assert.equal(isMultiRoute(lines, { 103: 1 }, 1), false);
    assert.equal(isMultiRoute(lines, {}, 1), false);
  });

  it("faz a mesma conta do backend: 3080 + 3520 = 6600 MT", () => {
    const [g1, g2] = groupLinesByRoute(lines, { 103: 2 }, 1);
    const a = previewRouteGroup(g1, za, prices, 3.5, { freightEnabled: true });
    const b = previewRouteGroup(g2, us, prices, 64, { freightEnabled: true });
    assert.deepEqual([a.productMzn, a.shippingMzn, a.riskMzn, a.customsMzn, a.siteMzn, a.totalMzn], [2100, 350, 105, 210, 315, 3080]);
    assert.deepEqual([b.productMzn, b.shippingMzn, b.riskMzn, b.customsMzn, b.siteMzn, b.totalMzn], [1600, 1280, 80, 320, 240, 3520]);
    assert.equal(sumRouteGroups([a, b]).totalMzn, 6600);
  });

  it("alfandega fixa e em MZN (nao se converte) e o transporte pode ser ajustado", () => {
    const [g1] = groupLinesByRoute(lines.slice(0, 1), {}, 1);
    const fixed = previewRouteGroup(g1, { ...za, customsType: "FIXED", customsValue: 500 }, prices, 3.5, { shippingFee: 40 });
    assert.equal(fixed.customsMzn, 500);
    assert.equal(fixed.shippingOrigin, 40);
    assert.equal(fixed.shippingMzn, 140);
  });

  it("bloqueia o envio quando uma rota nao tem cambio", () => {
    const [g1, g2] = groupLinesByRoute(lines, { 103: 2 }, 1);
    const missing = firstGroupWithoutRate([previewRouteGroup(g1, za, prices, 3.5), previewRouteGroup(g2, us, prices, 0)]);
    assert.equal(missing?.currency, "USD");
  });

  it("manda a rota de cada produto e so os ajustes feitos", () => {
    const groups = groupLinesByRoute(lines, { 103: 2 }, 1);
    assert.deepEqual(toRoutedLinePrices(lines, prices, { 103: 2 }, 1), [
      { lineId: 101, unitPrice: 250, routeId: 1 },
      { lineId: 102, unitPrice: 100, routeId: 1 },
      { lineId: 103, unitPrice: 25, routeId: 2 },
    ]);
    assert.deepEqual(toRouteGroupAdjustments(groups, { 2: { exchangeRate: 64, shippingFee: null } }), [
      { routeId: 1, shippingEnabled: false, commissionPercentage: 0 },
      { routeId: 2, exchangeRate: 64, shippingEnabled: false, commissionPercentage: 0 },
    ]);
    assert.deepEqual(toRouteGroupAdjustments(groups, { 1: { freightEnabled: true }, 2: { shippingFee: 30, freightEnabled: false } }), [
      { routeId: 1, shippingEnabled: true, commissionPercentage: 0 },
      { routeId: 2, shippingEnabled: false, commissionPercentage: 0 },
    ]);
  });

  it("frete: so entra na conta quando esta ligado; ao ligar sugere o valor da rota", () => {
    const [g1] = groupLinesByRoute(lines, { 103: 2 }, 1);
    assert.equal(previewRouteGroup(g1, za, prices, 3.5).shippingMzn, 0);
    assert.equal(previewRouteGroup(g1, za, prices, 3.5, { shippingFee: 40, freightEnabled: false }).shippingMzn, 0);
    assert.equal(previewRouteGroup(g1, za, prices, 3.5, { freightEnabled: true }).shippingMzn, 350);
    assert.equal(previewRouteGroup(g1, za, prices, 3.5, { shippingFee: 40, freightEnabled: true }).shippingMzn, 140);
    for (const [value, expected] of [[null, false], [{}, false], [{ shippingFee: 0 }, false], [{ shippingFee: 5 }, true],
      [{ shippingFee: 5, freightEnabled: false }, false], [{ freightEnabled: true }, true]]) assert.equal(hasFreight(value), expected);
  });

  it("ao voltar a cotar, cada produto comeca com a rota da cotacao anterior", () => {
    const priced = [line(101, 1, 2, { routeId: 1 }), line(103, 3, 1, { routeId: 2 }), line(104, 4, 1, null)];
    assert.deepEqual(initialLineRoutes(priced, { 104: 2 }), { 101: 1, 103: 2, 104: 2 });
  });

  it("o BFF passa a rota de cada produto e os ajustes por rota ao backend", () => {
    const route = read("app/api/admin/orders/[id]/quote/route.ts");
    assert.match(route, /routeId: Number\(line\.routeId\)/);
    assert.match(route, /normalized\.routeGroups = /);
  });

  it("o ecra mostra os grupos por rota e um so total", () => {
    const view = read("components/admin/external-order-quote-view.tsx");
    assert.match(view, /<RouteGroupsPanel/);
    assert.match(view, /Total do pedido \(um so pagamento\)/);
    assert.match(view, /aria-label=\{`Rota do produto \$\{line\.lineNo\}`\}/);
  });
});
