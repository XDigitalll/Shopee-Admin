import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import { IMAGE_UPLOAD_MAX_BYTES, uploadBatches } from "../lib/admin/image-upload.mjs";
import { BANNER_MAX_IMAGE_SIZE_BYTES } from "../lib/admin/banner-form.ts";
import { CATALOG_IMAGE_MAX_BYTES } from "../lib/admin/catalog-images.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const MB = 1024 * 1024;

describe("limite de envio de imagens", () => {
  test("é o mesmo em todos os ecrãs e cabe nos 4,5 MB da Vercel", () => {
    assert.ok(IMAGE_UPLOAD_MAX_BYTES < 4.5 * 1000 * 1000);
    assert.equal(BANNER_MAX_IMAGE_SIZE_BYTES, IMAGE_UPLOAD_MAX_BYTES);
    assert.equal(CATALOG_IMAGE_MAX_BYTES, IMAGE_UPLOAD_MAX_BYTES);
    for (const path of ["components/admin/product-form-view.tsx", "components/admin/catalog-admin-view.tsx"]) {
      assert.doesNotMatch(read(path), /\d+ \* 1024 \* 1024/, path);
    }
  });

  test("várias fotografias são divididas em pedidos que cabem, pela mesma ordem", () => {
    const files = [3 * MB, 1 * MB, 1, 4 * MB, 2 * MB].map((size, id) => ({ id, size }));
    const batches = uploadBatches(files);
    assert.deepEqual(batches.map((batch) => batch.map((file) => file.id)), [[0, 1], [2], [3], [4]]);
    assert.deepEqual(uploadBatches([]), []);
  });

  test("criar e editar produto enviam por lotes", () => {
    assert.equal(read("components/admin/product-form-view.tsx").match(/of uploadBatches\(/g).length, 2);
  });
});
