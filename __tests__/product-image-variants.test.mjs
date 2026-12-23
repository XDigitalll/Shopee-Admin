import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("Fase B — variantes das fotografias no painel", () => {
  test("o painel não converte imagens: envia o ficheiro ao backend como antes", () => {
    for (const path of ["components/admin/catalog-photo-manager.tsx", "components/admin/product-form-view.tsx", "components/admin/catalog-admin-view.tsx"]) {
      const source = read(path);
      assert.doesNotMatch(source, /toBlob\(|toDataURL\(|createImageBitmap\(|OffscreenCanvas/, path);
    }
  });

  test("«Ver em tamanho real» abre o original preservado (ou o URL de sempre nas fotografias antigas)", () => {
    assert.match(read("components/admin/catalog-photo-manager.tsx"), /href=\{tile\.image\.sourceUrl \|\| tile\.image\.originalUrl\}/);
  });

  test("a escolha de fotografia da variante usa a miniatura de 160 px com recurso", () => {
    assert.match(read("components/admin/catalog-admin-view.tsx"), /src=\{photo\.smallUrl \|\| photo\.thumbnailUrl \|\| photo\.originalUrl\}/);
  });

  test("a rota do produto deixa passar os campos novos da galeria", () => {
    assert.match(read("app/api/admin/products/[id]/route.ts"), /gallery: \(product\.gallery \?\? \[\]\)\.map\(\(image\) => \(\{\n\s+\.\.\.image,/);
  });

  test("os tipos conhecem as variantes como opcionais (fotografias antigas não as têm)", () => {
    for (const path of ["lib/admin/types.ts", "lib/admin/catalog-types.ts"]) {
      const source = read(path);
      assert.match(source, /smallUrl\?: string \| null;/, path);
      assert.match(source, /sourceUrl\?: string \| null;/, path);
    }
  });
});
