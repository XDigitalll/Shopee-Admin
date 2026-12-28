import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  LAST_PUBLISHED_IMAGE_MESSAGE,
  coverImage,
  imageRemovalBlockReason,
  moveItem,
  moveTo,
  moveToFront,
  orderedImages,
  photoCountLabel,
  productCoverUrl,
  splitImageFiles,
} from "../lib/admin/catalog-images.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const view = read("components/admin/catalog-admin-view.tsx");
const photos = read("components/admin/catalog-photo-manager.tsx");
const roles = read("lib/admin/roles.ts");

const image = (id, displayOrder, primaryImage = false) => ({ id, displayOrder, primaryImage, originalUrl: `o${id}.jpg`, thumbnailUrl: `t${id}.jpg` });

describe("fotografias do catalogo: regras", () => {
  it("ordena como o backend (ordem, depois id) e a capa e a principal", () => {
    const images = [image(3, 1), image(1, 0), image(2, 1, true)];
    assert.deepEqual(orderedImages(images).map((item) => item.id), [1, 2, 3]);
    assert.equal(coverImage(images).id, 2);
    assert.equal(productCoverUrl({ images }), "t2.jpg");
  });

  it("ignora fotografias repetidas (o backend antigo repetia-as uma vez por especificacao)", () => {
    const repeated = [image(1, 0, true), image(2, 1), image(1, 0, true), image(2, 1), image(1, 0, true), image(2, 1)];
    assert.deepEqual(orderedImages(repeated).map((item) => item.id), [1, 2]);
  });

  it("sem principal marcada, a capa e a primeira; sem fotografias nao ha capa", () => {
    assert.equal(coverImage([image(5, 1), image(4, 0)]).id, 4);
    assert.equal(coverImage([]), null);
    assert.equal(productCoverUrl({ images: undefined }), "");
  });

  it("mover troca com o vizinho e nao sai dos limites", () => {
    assert.deepEqual(moveItem([1, 2, 3], 1, -1), [2, 1, 3]);
    assert.deepEqual(moveItem([1, 2, 3], 1, 1), [1, 3, 2]);
    assert.deepEqual(moveItem([1, 2, 3], 0, -1), [1, 2, 3]);
    assert.deepEqual(moveItem([1, 2, 3], 2, 1), [1, 2, 3]);
  });

  it("arrastar leva a fotografia para a posicao onde foi largada", () => {
    assert.deepEqual(moveTo([1, 2, 3, 4], 0, 2), [2, 3, 1, 4]);
    assert.deepEqual(moveTo([1, 2, 3, 4], 3, 0), [4, 1, 2, 3]);
    assert.deepEqual(moveTo([1, 2, 3], 1, 1), [1, 2, 3]);
    assert.deepEqual(moveTo([1, 2, 3], 0, 9), [1, 2, 3]);
  });

  it("tornar capa poe a fotografia em primeiro e mantem a ordem das outras", () => {
    assert.deepEqual(moveToFront([1, 2, 3, 4], 2), [3, 1, 2, 4]);
    assert.deepEqual(moveToFront([1, 2], 0), [1, 2]);
  });

  it("um produto publicado nao pode ficar sem fotografias", () => {
    assert.equal(imageRemovalBlockReason({ published: true, savedCount: 1 }), LAST_PUBLISHED_IMAGE_MESSAGE);
    assert.equal(imageRemovalBlockReason({ published: true, savedCount: 2 }), null);
    assert.equal(imageRemovalBlockReason({ published: false, savedCount: 1 }), null);
  });

  it("aceita so JPG, PNG e WEBP ate ao limite e explica os recusados", () => {
    const ok = { type: "image/png", size: 1000 };
    const big = { type: "image/jpeg", size: 4 * 1024 * 1024 + 1 };
    const gif = { type: "image/gif", size: 1000 };
    const result = splitImageFiles([ok, big, gif]);
    assert.deepEqual(result.accepted, [ok]);
    assert.match(result.message, /^2 fotografias ignoradas/);
    assert.equal(splitImageFiles([ok]).message, "");
  });

  it("conta fotografias em portugues", () => {
    assert.equal(photoCountLabel(0), "Sem fotografias");
    assert.equal(photoCountLabel(1), "1 fotografia");
    assert.equal(photoCountLabel(3), "3 fotografias");
  });
});

describe("fotografias do catalogo: ecra", () => {
  it("em edicao usa os endpoints do backend para adicionar, ordenar, escolher capa e remover", () => {
    assert.match(photos, /\/images`, \{ method: "POST", body \}/);
    assert.match(photos, /\/images\/reorder`/);
    assert.match(photos, /\/images\/\$\{first\.id\}\/primary`/);
    assert.match(photos, /\/images\/\$\{imageId\}`, \{ method: "DELETE" \}/);
    assert.match(photos, /imageRemovalBlockReason\(\{ published, savedCount: saved\.length \}\)/);
  });

  it("as fotografias ordenam-se a arrastar (rato e pega no telemovel) e pelo teclado", () => {
    assert.match(photos, /data-photo-slot/);
    assert.match(photos, /data-drag-handle/);
    assert.match(photos, /window\.addEventListener\("pointermove", move\)/);
    assert.match(photos, /event\.key === "ArrowLeft"/);
    // Se o servidor recusar a nova ordem, o ecra volta a ordem anterior.
    assert.match(photos, /if \(rollback\) onImagesChange\(rollback\)/);
  });

  it("produto novo com fotografias so e publicado depois de as fotografias chegarem", () => {
    assert.match(view, /creating && action === "publish" && pendingDrafts\.length \? "draft" : action/);
    assert.match(view, /if \(firstAction !== action\)/);
  });

  it("publicar a partir da lista exige uma fotografia", () => {
    assert.match(view, /!product\.active && !product\.images\?\.length/);
  });

  it("adicionar e editar abrem uma pagina propria, que avisa antes de sair sem guardar", () => {
    assert.match(view, /router\.push\("\/admin\/catalog\/products\/new"\)/);
    assert.match(view, /router\.push\(`\/admin\/catalog\/products\/\$\{product\.id\}`\)/);
    assert.match(view, /\/admin\/catalog\/products\/new\?duplicate=\$\{product\.id\}/);
    assert.doesNotMatch(view, /<CatalogProductModal/);
    assert.match(view, /Tens alterações por guardar\. Sair sem guardar\?/);
    assert.match(view, /window\.addEventListener\("beforeunload", onBeforeUnload\)/);
    assert.match(read("app/admin/(protected)/catalog/products/new/page.tsx"), /<CatalogProductEditor duplicateId=/);
    assert.match(read("app/admin/(protected)/catalog/products/[id]/page.tsx"), /<CatalogProductEditor productId=\{productId\} \/>/);
  });

  it("as novas paginas entram na regra de acesso do modulo de produtos", () => {
    assert.ok(roles.includes(String.raw`{ pattern: /^\/admin\/catalog\/products(\/new|\/\d+)?$/, module: "products" }`));
  });

  it("o catalogo ja nao usa fundos brancos nas listas", () => {
    assert.doesNotMatch(view, /border-slate-200 bg-white/);
    assert.doesNotMatch(view, /text-slate-950/);
  });

  it("'Ver na loja' abre o site do cliente, nao o painel", () => {
    assert.match(view, /href=\{`\$\{CLIENT_APP_URL\}\/catalogo\/\$\{product\.slug\}`\}/);
  });
});
