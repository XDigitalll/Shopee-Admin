import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const clientRoot = path.resolve(root, "..", "shopee-client");

function readClient(relativePath) {
  return fs.readFileSync(path.join(clientRoot, relativePath), "utf8");
}

describe("client home catalog choices", () => {
  it("renders ShopeeMz choices as a separate home section after local products", () => {
    const source = readClient("app/page.tsx");

    assert.match(source, /catalogImage, fetchCatalogProducts, fetchFeaturedCatalogProducts/);
    // A home usa o mesmo cartão do catálogo (mostra "Preço sob consulta" / "Solicitar cotação").
    assert.match(source, /<CatalogCard key=\{product\.id\} product=\{product\} \/>/);
    const card = readClient("components/catalog/catalog-card.tsx");
    assert.match(source, /\{MADE_TO_ORDER\.label\}/);
    assert.match(source, /Produtos selecionados para encomenda/);
    assert.match(source, /Escolhidos pela ShopeeMz\. Encomendamos para ti, com preço final em Meticais\./);
    assert.match(source, /Ver todos os produtos por encomenda/);
    assert.match(card, /Ver produto/);
    assert.match(card, /href=\{`\/catalogo\/\$\{product\.slug\}`\}/);
    assert.doesNotMatch(source, /CatalogGrid/);
    assert.doesNotMatch(source, /CatalogOrderButton/);

    const productsIndex = source.indexOf("<ProductsSection");
    const choicesIndex = source.indexOf("<ShopeeChoicesSection");
    assert.ok(productsIndex > -1, "ProductsSection should be rendered on the home page");
    assert.ok(choicesIndex > productsIndex, "Shopee choices should be rendered after local products");
  });

  it("hides unavailable choices and falls back to recommended catalog products", () => {
    const source = readClient("app/page.tsx");
    const cardSource = readClient("components/catalog/catalog-card.tsx");

    assert.match(source, /function getHomeChoiceProducts\(products: CatalogProduct\[\]\)/);
    // Produtos "sob consulta" (sem preço) também aparecem na home.
    assert.match(source, /catalogImage\(product\)\s*&& \(product\.pricingMode === "QUOTE_REQUIRED" \|\| Number\(product\.finalPrice\) > 0\)/);
    assert.match(source, /if \(error\) \{\s*return null;\s*\}/);
    assert.match(source, /if \(!loading && products\.length === 0\) \{\s*return null;\s*\}/);
    assert.match(source, /const fallback = await fetchCatalogProducts\(params\)/);
    assert.match(source, /\.filter\(\(product\) => product\.recommended\)/);
    assert.doesNotMatch(cardSource, /Carrinho/);
  });
});
