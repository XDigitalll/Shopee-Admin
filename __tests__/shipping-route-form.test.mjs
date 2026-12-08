// Formulário das rotas de envio (Finanças → Moedas e rotas).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  EMPTY_ROUTE_FORM,
  describeRoute,
  parseDecimal,
  routeToForm,
  routeToPayload,
  sortRoutes,
  suggestRouteName,
  validateRouteForm,
} from "../lib/admin/shipping-route-form.ts";

const jhb = { id: 1, country: "Africa do Sul", city: "Johannesburg", label: "Johannesburg, Africa do Sul" };
const maputo = { id: 2, country: "Mocambique", city: "Maputo", label: "Maputo, Mocambique" };
const valid = { ...EMPTY_ROUTE_FORM, name: "Africa do Sul -> Maputo", originLocationId: "1", destinationLocationId: "2", shippingFee: "100" };
const route = {
  id: 7, origin: jhb, destination: maputo, name: "Africa do Sul -> Maputo", currencyCode: "ZAR", shippingFee: 100,
  customsType: "PERCENT", customsValue: 20, customsPercent: 20, riskPercent: 10, sitePercent: 15,
  estimatedMinDays: 2, estimatedMaxDays: 5, estimatedDaysLabel: "2-5 dias", active: true, notes: "Rota legada",
};

describe("parseDecimal", () => {
  it("aceita vírgula ou ponto e recusa texto", () => {
    assert.equal(parseDecimal("12,5"), 12.5);
    assert.equal(parseDecimal(" 12.5 "), 12.5);
    assert.equal(parseDecimal("0"), 0);
    assert.equal(parseDecimal(""), null);
    assert.equal(parseDecimal("abc"), null);
    assert.equal(parseDecimal("1.2.3"), null);
  });
});

describe("suggestRouteName", () => {
  it("usa o país de origem e a cidade de destino, como as rotas existentes", () => {
    assert.equal(suggestRouteName(jhb, maputo), "Africa do Sul -> Maputo");
    assert.equal(suggestRouteName(jhb, null), "");
  });
});

describe("validateRouteForm", () => {
  it("rota válida: corpo com números e alfândega percentual repetida em customsPercent", () => {
    const result = validateRouteForm({ ...valid, customsValue: "20", riskPercent: "10", sitePercent: "15", estimatedMinDays: "2", estimatedMaxDays: "5", notes: "  nota " });
    assert.deepEqual(result, { ok: true, payload: {
      originLocationId: 1, destinationLocationId: 2, name: "Africa do Sul -> Maputo", currencyCode: "ZAR", shippingFee: 100,
      customsType: "PERCENT", customsValue: 20, customsPercent: 20, riskPercent: 10, sitePercent: 15,
      estimatedMinDays: 2, estimatedMaxDays: 5, active: true, notes: "nota",
    } });
  });

  it("alfândega fixa: customsPercent segue a 0", () => {
    const result = validateRouteForm({ ...valid, customsType: "FIXED", customsValue: "2500" });
    assert.equal(result.ok && result.payload.customsValue, 2500);
    assert.equal(result.ok && result.payload.customsPercent, 0);
  });

  it("prazo e notas são opcionais", () => {
    const result = validateRouteForm(valid);
    assert.equal(result.ok, true);
    assert.equal(result.payload.estimatedMinDays, null);
    assert.equal(result.payload.estimatedMaxDays, null);
    assert.equal(result.payload.notes, null);
  });

  it("formulário vazio: assinala origem, destino, nome e custo do envio", () => {
    const result = validateRouteForm(EMPTY_ROUTE_FORM);
    assert.equal(result.ok, false);
    assert.deepEqual(Object.keys(result.errors).sort(), ["destinationLocationId", "name", "originLocationId", "shippingFee"]);
  });

  it("origem igual ao destino é recusada", () => {
    const result = validateRouteForm({ ...valid, destinationLocationId: "1" });
    assert.equal(result.ok, false);
    assert.match(result.errors.destinationLocationId, /diferentes/);
  });

  it("valores negativos, texto e percentagem acima de 1000 são recusados", () => {
    const result = validateRouteForm({ ...valid, shippingFee: "-1", customsValue: "1001", riskPercent: "x", sitePercent: "-2" });
    assert.equal(result.ok, false);
    assert.deepEqual(Object.keys(result.errors).sort(), ["customsValue", "riskPercent", "shippingFee", "sitePercent"]);
  });

  it("moeda fora das aceites pelo backend (ex.: MZN, BRL) é recusada", () => {
    for (const currencyCode of ["MZN", "BRL", ""]) {
      assert.equal(validateRouteForm({ ...valid, currencyCode }).ok, false, currencyCode);
    }
    assert.equal(validateRouteForm({ ...valid, currencyCode: "cny" }).ok, true);
  });

  it("prazo: só inteiros, e o mínimo não pode passar do máximo", () => {
    assert.ok(validateRouteForm({ ...valid, estimatedMinDays: "2,5" }).errors.estimatedMinDays);
    assert.ok(validateRouteForm({ ...valid, estimatedMinDays: "8", estimatedMaxDays: "4" }).errors.estimatedMaxDays);
    assert.equal(validateRouteForm({ ...valid, estimatedMinDays: "4", estimatedMaxDays: "4" }).ok, true);
  });
});

describe("rota existente", () => {
  it("editar: o formulário recebe os valores da rota e devolve o mesmo corpo", () => {
    const form = routeToForm(route);
    assert.equal(form.originLocationId, "1");
    assert.equal(form.customsValue, "20");
    assert.equal(form.notes, "Rota legada");
    const result = validateRouteForm(form);
    assert.equal(result.ok, true);
    assert.deepEqual(result.payload, routeToPayload(route));
  });

  it("activar/desactivar muda só o estado e mantém o resto", () => {
    const payload = routeToPayload(route, { active: false });
    assert.equal(payload.active, false);
    assert.deepEqual({ ...payload, active: true }, routeToPayload(route));
  });

  it("rota antiga sem customsType: tratada como percentagem", () => {
    const old = { ...route, customsType: undefined, customsValue: undefined, customsPercent: 16 };
    assert.equal(routeToPayload(old).customsType, "PERCENT");
    assert.equal(routeToPayload(old).customsValue, 16);
    assert.equal(routeToPayload(old).customsPercent, 16);
  });

  it("resumo legível, com alfândega fixa em MZN e prazo a confirmar", () => {
    assert.deepEqual(describeRoute(route).map((row) => `${row.label}: ${row.value}`),
      ["Envio: 100 ZAR", "Alfândega: 20%", "Risco: 10%", "Serviço ShopeeMz: 15%", "Prazo: 2-5 dias"]);
    const fixed = describeRoute({ ...route, customsType: "FIXED", customsValue: 2500, estimatedDaysLabel: null });
    assert.equal(fixed[1].value, "2500 MZN fixos");
    assert.equal(fixed[4].value, "a confirmar");
  });

  it("lista: activas primeiro, depois por nome", () => {
    const sorted = sortRoutes([{ name: "B", active: false }, { name: "C", active: true }, { name: "A", active: true }]);
    assert.deepEqual(sorted.map((item) => item.name), ["A", "C", "B"]);
  });
});

describe("ecrã", () => {
  const manager = readFileSync(new URL("../components/admin/shipping-route-manager.tsx", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../components/admin/pricing-config-panel.tsx", import.meta.url), "utf8");

  it("o painel usa o gestor de rotas e já não tem o formulário antigo", () => {
    assert.match(panel, /<ShippingRouteManager routes=\{routes\} locations=\{locations\} currencies=\{currencies\} onReload=\{load\} \/>/);
    assert.doesNotMatch(panel, /routeForm|createRoute/);
  });

  it("criar usa POST, editar usa PATCH na rota, e os erros são mostrados", () => {
    assert.match(manager, /adminApiFetch\("\/api\/admin\/shipping-routes", \{ method: "POST", body: JSON\.stringify\(result\.payload\) \}\)/);
    assert.match(manager, /adminApiFetch\(`\/api\/admin\/shipping-routes\/\$\{editingId\}`, \{ method: "PATCH", body: JSON\.stringify\(result\.payload\) \}\)/);
    assert.match(manager, /routeToPayload\(route, \{ active: !route\.active \}\)/);
    assert.match(manager, /Não foi possível concluir a operação\./);
  });
});
