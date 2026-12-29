import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

// Nenhuma mensagem do painel pode ficar por trás de uma janela, nem com o texto misturado com o fundo.

const root = fileURLToPath(new URL("..", import.meta.url));
const files = ["components/admin", "app/admin"].flatMap((base) => walk(join(root, base)));
const feedback = readFileSync(join(root, "components/admin/feedback-state.tsx"), "utf8").replaceAll("\r\n", "\n");
const dock = feedback.slice(feedback.indexOf("export function AdminFeedbackDock"), feedback.indexOf("export function AdminConfirmDialog"));
const DOCK_LAYER = 120;

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : path.endsWith(".tsx") ? [path] : [];
  });
}

const layerOf = (classes) => Math.max(0, ...[...classes.matchAll(/(?:^|[\s"`])z-(?:\[(\d+)\]|(\d+))/g)].map((m) => Number(m[1] ?? m[2])));

test("o aviso flutuante fica no body, opaco e acima de todas as janelas", () => {
  assert.match(dock, /createPortal\(/);
  assert.match(dock, /document\.body/);
  assert.equal(layerOf(dock.match(/className="(pointer-events-none fixed[^"]*)"/)[1]), DOCK_LAYER);
  assert.match(dock, /bg-\[var\(--color-background-secondary\)\] p-3/);
  assert.doesNotMatch(dock, /toneClasses\(/, "o fundo translucido do tom deixava ver o que esta por tras");
  for (const path of files) {
    for (const [, classes] of readFileSync(path, "utf8").matchAll(/className=\{?["`]([^"`]*\bfixed\b[^"`]*\binset-0\b[^"`]*)/g)) {
      assert.ok(layerOf(classes) < 110, `${path}: janela acima dos avisos (${classes})`);
    }
  }
});

test("os avisos feitos a mao tambem ficam acima das janelas", () => {
  for (const path of files) {
    for (const [, classes] of readFileSync(path, "utf8").matchAll(/className="(fixed (?:bottom-6|right-5)[^"]*)"/g)) {
      assert.ok(layerOf(classes) >= 110, `${path}: ${classes}`);
    }
  }
});

test("os ecras com janelas mostram o resultado das accoes no aviso flutuante", () => {
  for (const name of [
    "order-detail-view", "external-order-quote-view", "external-quotes-management-view", "catalog-admin-view", "orders-management-view",
    "admin-management-view", "coupons-management-view", "delivery-module", "categories-view", "order-tracking-view", "courier-cash-view",
    "product-form-view", "communications-view", "billing/finance-order-view", "billing/order-products-panel", "weight/weight-order-view",
    "weight/weight-handover-panel", "weight/weight-rates-view",
  ]) {
    assert.match(readFileSync(join(root, `components/admin/${name}.tsx`), "utf8"), /<AdminFeedbackDock/, name);
  }
});

test("todas as janelas desfocam o que esta por tras", () => {
  let windows = 0;
  for (const path of files) {
    const source = readFileSync(path, "utf8");
    for (const match of source.matchAll(/className=\{?["`]([^"`]*\bfixed\b[^"`]*\binset-0\b[^"`]*)/g)) {
      windows += 1;
      // O fundo pode ser a propria camada ou, nas gavetas, o botao que a cobre (logo a seguir).
      const next = source.slice(match.index, match.index + 700);
      assert.ok(/backdrop-blur/.test(match[1]) || /absolute inset-0 bg-black\/\d+ backdrop-blur/.test(next) || /open \? "[^"]*backdrop-blur/.test(next),
        `${path}: janela sem desfoque (${match[1]})`);
    }
  }
  assert.ok(windows >= 20, `so ${windows} janelas encontradas`);
});

test("um toque fora nao fecha uma janela com campos", () => {
  assert.match(feedback, /onClick=\{form \? undefined : onCancel\}/);
  assert.match(readFileSync(join(root, "components/admin/billing/ui.tsx"), "utf8"), /form=\{visible\.length > 0\}/);
});
