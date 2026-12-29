import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const adminRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backendRoot = path.resolve(adminRoot, "../Xdigital/src/main/java/xdigital/shopee");

function read(relativePath, root = adminRoot) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

describe("catalog imported product pricing", () => {
  it("loads finance quote options and derives catalog product snapshots from them", () => {
    const view = read("components/admin/catalog-admin-view.tsx");

    assert.match(view, /adminApiFetch<QuoteOptionsResponse>\("\/api\/admin\/quotes\/options"\)/);
    assert.match(view, /calculateCatalogPricing\(form, options\)/);
    assert.match(view, /activeRateFor\(options, currency\)/);
    assert.match(view, /routeById\(options, form\.routeId\)/);
    assert.match(view, /exchangeRateSnapshot: pricing\.exchangeRate > 0/);
    assert.match(view, /finalPrice: pricing\.finalMzn > 0/);
  });

  it("removes manual exchange/customs/commission editing from the product import section", () => {
    const view = read("components/admin/catalog-admin-view.tsx");
    const modalStart = view.indexOf("function CatalogProductForm");
    const modalEnd = view.indexOf("function CatalogCategoryModal");
    const modal = view.slice(modalStart, modalEnd);

    assert.match(modal, /<select className="admin-input[^"]*" value=\{form\.currency\}/);
    assert.match(modal, /Rota de transporte/);
    assert.match(modal, /Automático pela rota/);
    assert.match(modal, /Taxa utilizada/);
    assert.match(modal, /Alfândega/);
    assert.doesNotMatch(view, /Comissão|commissionValue|commissionMode|sitePercent/);
    assert.doesNotMatch(modal, /onChange=\{\(event\) => onChange\(\{ \.\.\.form, exchangeRateSnapshot/);
    assert.doesNotMatch(modal, /onChange=\{\(event\) => onChange\(\{ \.\.\.form, customsCost/);
    assert.doesNotMatch(modal, /onChange=\{\(event\) => onChange\(\{ \.\.\.form, commissionValue/);
  });

  it("blocks publishing without an active currency rate, route, or calculated total", () => {
    const view = read("components/admin/catalog-admin-view.tsx");

    assert.match(view, /A moeda \$\{pricing\.currency \|\| "selecionada"\} não está activa em Finanças\./);
    assert.match(view, /Não existe uma taxa de câmbio activa para \$\{pricing\.currency\}\./);
    assert.match(view, /Seleciona uma rota de transporte\./);
    assert.match(view, /O preço final calculado não pode ser zero\./);
  });

  it("recalculates catalog product snapshots on the backend when a route is supplied", () => {
    const request = read("catalog/dto/CatalogProductRequest.java", backendRoot);
    const service = read("catalog/service/CatalogProductService.java", backendRoot);

    assert.match(request, /Long routeId/);
    assert.match(service, /ExchangeRateService exchangeRateService/);
    assert.match(service, /ShippingRouteService shippingRouteService/);
    assert.match(service, /PricingCalculationService pricingCalculationService/);
    assert.match(service, /shippingRouteService\.getActive\(request\.routeId\(\)\)/);
    assert.match(service, /exchangeRateService\.getActiveRate\(baseCurrency, CurrencyCode\.MZN\)/);
    assert.match(service, /pricingCalculationService\.calculateRouteQuote\(quote\)/);
    assert.match(service, /totals\.shippingMzn\(\)/);
    assert.match(service, /totals\.customsMzn\(\)/);
    assert.doesNotMatch(service, /siteMzn|getSitePercent/);
    assert.match(service, /product\.setFinalPrice\(money\(productMzn\.add\(shipping\)\.add\(customs\)\.add\(includedWeightCost\(request\)\)\)\)/);
  });

  it("adds the known weight to the price, or leaves it to be paid on arrival", () => {
    const view = read("components/admin/catalog-admin-view.tsx");
    const controller = read("catalog/controller/CatalogAdminController.java", backendRoot);

    assert.match(controller, /@GetMapping\("\/weight-rate"\)/);
    assert.match(view, /"\/api\/admin\/catalog\/weight-rate"/);
    assert.match(view, /form\.weightChargedOnArrival \|\| !options\?\.weightTiers\?\.length\s*\? null\s*: estimatePackageAmount/);
    assert.match(view, /productMzn \+ shippingMzn \+ customsMzn \+ weightMzn/);
    assert.match(view, /title: "Sei o peso"/);
    assert.match(view, /title: "Não sei o peso"/);
    assert.match(view, /weightChargedOnArrival: form\.pricingMode === "FIXED_PRICE" \? form\.weightChargedOnArrival : null/);
  });
});
