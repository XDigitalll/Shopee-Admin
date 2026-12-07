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

describe("client catalog premium design", () => {
  it("uses the shared money format and carries catalog quantity into the order flow", () => {
    const format = readClient("lib/format.ts");
    const catalog = readClient("lib/catalog.ts");
    const externalOrder = readClient("app/(client)/orders/external/new/page.tsx");

    assert.match(format, /minimumFractionDigits: 2/);
    assert.match(format, /return `\$\{formatted\.replace\([^}]+\)\} MT`/);
    assert.match(catalog, /catalogOrderHref\(product: CatalogProduct, selectedVariants: Record<string, string> = \{\}, quantity = 1\)/);
    assert.match(catalog, /quantity: String\(Math\.max\(1, Math\.min\(20/);
    assert.match(externalOrder, /const initialQuantity = Number\(params\.get\("quantity"\) \|\| 1\)/);
    assert.match(externalOrder, /setQuantity\(Math\.min\(20, Math\.floor\(initialQuantity\)\)\)/);
  });

  it("aligns catalog cards with local product card proportions and deduplicates products", () => {
    const card = readClient("components/catalog/catalog-card.tsx");
    const sharedCard = readClient("components/products/shared-product-card.tsx");
    const paths = readClient("lib/shopping-paths.ts");
    const home = readClient("app/page.tsx");
    const listing = readClient("app/(client)/catalogo/page.tsx");

    assert.match(card, /<SharedProductCard/);
    assert.match(sharedCard, /aspect-square/);
    assert.match(card, /MADE_TO_ORDER\.label/);
    assert.match(paths, /label: "Por encomenda"/);
    assert.match(card, /Ver produto/);
    assert.match(sharedCard, /mt-auto pt-1/);
    assert.doesNotMatch(card, /CatalogOrderButton/);
    assert.match(home, /new Map\(products\.map\(\(product\) => \[product\.id \|\| product\.slug, product\]\)\)/);
    assert.match(listing, /new Map\(nextProducts\.map\(\(product\) => \[product\.id \|\| product\.slug, product\]\)\)/);
  });

  it("renders the catalog detail through the shared product page with gallery, quantity and review tabs", () => {
    const details = readClient("app/(client)/store/[id]/page.tsx");
    const detailPage = readClient("app/(client)/catalogo/[slug]/page.tsx");

    assert.match(detailPage, /<ProductDetailPage source="catalog" \/>/);
    assert.match(details, /Características incluídas/);
    assert.match(details, /label: "Especificações"/);
    assert.match(details, /Quantidade/);
    assert.match(details, /data-missing=\{isMissing \? "true" : undefined\}/);
    assert.match(details, /label: "Avaliações"/);
    assert.match(details, /Ainda não há avaliações para este produto\./);
    assert.match(details, /onPointerDown=\{handleImageSwipeStart\}/);
    assert.match(details, /overflow-x-auto/);
    assert.match(details, /lg:grid-cols-\[1fr_420px\] xl:grid-cols-\[1fr_460px\]/);
  });
});
