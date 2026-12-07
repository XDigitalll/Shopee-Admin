import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { describeRequestPhotos } from "../lib/admin/order-request-photos.ts";

const labels = (text, count) => describeRequestPhotos(text, count).map((photo) => photo.label);

const MULTI = [
  "Pedido com 3 produtos · 4 un. no total",
  "Produto 1 — SHEIN — Quantidade: 2\nhttps://www.shein.com/p-1.html\nDescrição: cor preta\nFotos 1, 2, 3 (anexadas ao pedido)",
  "Produto 2 — Temu — Quantidade: 1\nhttps://www.temu.com/p-2.html",
  "Produto 3 — Outra loja — Quantidade: 1\nSem link\nDescrição: ténis brancos 42\nFoto 4 (anexadas ao pedido)",
].join("\n\n");

describe("legendas das fotos do pedido por link", () => {
  it("vários produtos: cada foto fica com o seu produto e o número do pedido", () => {
    assert.deepEqual(labels(MULTI, 4), [
      "Produto 1 — Foto 1",
      "Produto 1 — Foto 2",
      "Produto 1 — Foto 3",
      "Produto 3 — Foto 4",
    ]);
    assert.deepEqual(describeRequestPhotos(MULTI, 4)[3], { photoNumber: 4, productNumber: 3, label: "Produto 3 — Foto 4" });
  });

  it("5 produtos com 3 fotos cada", () => {
    const text = Array.from({ length: 5 }, (_, index) => {
      const first = index * 3 + 1;
      return `Produto ${index + 1} — SHEIN — Quantidade: 1\nhttps://www.shein.com/p-${index}.html\nFotos ${first}, ${first + 1}, ${first + 2} (anexadas ao pedido)`;
    }).join("\n\n");
    const result = describeRequestPhotos(text, 15);
    assert.equal(result.length, 15);
    assert.deepEqual(result.map((photo) => photo.productNumber), [1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5]);
    assert.equal(result[14].label, "Produto 5 — Foto 15");
  });

  it("um só produto (formato sem blocos): todas as fotos são do produto 1", () => {
    assert.deepEqual(labels("https://www.shein.com/p-1.html\ncor preta, tamanho M", 2), ["Produto 1 — Foto 1", "Produto 1 — Foto 2"]);
    assert.deepEqual(labels("Calças cargo pretas da SHEIN, tamanho M", 1), ["Produto 1 — Foto 1"]);
    assert.deepEqual(labels("", 1), ["Produto 1 — Foto 1"]);
    assert.deepEqual(labels(null, 1), ["Produto 1 — Foto 1"]);
  });

  it("fotos acrescentadas depois (esclarecimento) ficam sem produto, em vez de um produto errado", () => {
    assert.deepEqual(labels(MULTI, 6).slice(3), ["Produto 3 — Foto 4", "Foto 5", "Foto 6"]);
  });

  it("texto que não bate certo com as fotos guardadas: só o número da foto", () => {
    // O texto fala na foto 4 mas só há 3 guardadas.
    assert.deepEqual(labels(MULTI, 3), ["Foto 1", "Foto 2", "Foto 3"]);
    // A mesma foto atribuída a dois produtos.
    const repeated = "Produto 1 — SHEIN — Quantidade: 1\nhttps://a.com/1\nFotos 1, 2 (anexadas ao pedido)\n\nProduto 2 — SHEIN — Quantidade: 1\nhttps://a.com/2\nFoto 2 (anexadas ao pedido)";
    assert.deepEqual(labels(repeated, 2), ["Foto 1", "Foto 2"]);
  });

  it("vários links sem blocos de produto (pedidos antigos ou de outros canais): não inventa o produto", () => {
    assert.deepEqual(labels("https://a.com/1\nhttps://b.com/2", 2), ["Foto 1", "Foto 2"]);
  });

  it("a descrição do cliente não é confundida com a linha das fotos", () => {
    const text = "Produto 1 — SHEIN — Quantidade: 1\nhttps://a.com/1\nDescrição: Fotos 2, 3 (anexadas ao pedido)\nFoto 1 (anexadas ao pedido)\n\nProduto 2 — SHEIN — Quantidade: 1\nhttps://a.com/2\nFotos 2, 3 (anexadas ao pedido)";
    assert.deepEqual(labels(text, 3), ["Produto 1 — Foto 1", "Produto 2 — Foto 2", "Produto 2 — Foto 3"]);
  });

  it("sem fotos ou contagem inválida: lista vazia", () => {
    assert.deepEqual(describeRequestPhotos(MULTI, 0), []);
    assert.deepEqual(describeRequestPhotos(MULTI, -1), []);
    assert.deepEqual(describeRequestPhotos(MULTI, Number.NaN), []);
  });

  it("lê exactamente o texto que o Client escreve", { skip: existsSync(new URL("../../shopee-client/lib/external-order-items.ts", import.meta.url)) ? false : "client não está ao lado deste repositório" }, async () => {
    const { buildExternalOrderText } = await import("../../shopee-client/lib/external-order-items.ts");
    const photo = { name: "f.jpg", size: 1, type: "image/jpeg" };
    const item = (id, count) => ({ id, link: `https://www.shein.com/${id}.html`, quantity: 1, description: "", store: "SHEIN", photos: Array.from({ length: count }, () => photo) });
    const text = buildExternalOrderText([item("a", 3), item("b", 0), item("c", 2)], (store) => store);
    assert.deepEqual(describeRequestPhotos(text.originalRawMessage, 5).map((entry) => entry.productNumber), [1, 1, 1, 3, 3]);
    const single = buildExternalOrderText([item("a", 2)], (store) => store);
    assert.deepEqual(labels(single.originalRawMessage, 2), ["Produto 1 — Foto 1", "Produto 1 — Foto 2"]);
  });

  it("o ecrã da cotação mostra a legenda por baixo de cada foto", () => {
    const view = readFileSync(new URL("../components/admin/external-order-quote-view.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    assert.match(view, /describeRequestPhotos\(detail\.originalRawMessage, screenshotUrls\.length\)/);
    assert.match(view, /<span className="block border-t[^"]*">\s*\{screenshotLabels\[index\]\?\.label \?\? `Foto \$\{index \+ 1\}`\}\s*<\/span>/);
  });
});
