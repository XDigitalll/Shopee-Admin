import assert from "node:assert/strict";
import { test } from "node:test";

import { initialTierRows, parseTierRows, rateTiers, tierPriceDrops, tierRangeLabel } from "../lib/admin/weight-billing.ts";

const row = (upToKg, ratePerKg) => ({ upToKg, ratePerKg });
const TABLE = [row("5", "300"), row("10", "250,00"), row("", "200")];

test("escalões: valores exactos para o backend", () => {
  assert.deepEqual(parseTierRows(TABLE).tiers, [
    { upToKg: "5", ratePerKg: "300" }, { upToKg: "10", ratePerKg: "250.00" }, { upToKg: null, ratePerKg: "200" },
  ]);
  assert.deepEqual(parseTierRows([row("7", "850")]).tiers, [{ upToKg: null, ratePerKg: "850" }], "uma só linha é preço único");
});

test("escalões: erros dizem qual é a linha", () => {
  assert.match(parseTierRows([row("", "300"), row("", "200")]).error, /Escalão 1: indique até quantos kg/);
  assert.match(parseTierRows([row("5", "300"), row("", "")]).error, /Escalão 2: indique o preço/);
  for (const second of ["5", "4,9"]) {
    assert.match(parseTierRows([row("5", "300"), row(second, "250"), row("", "200")]).error, /Escalão 2: o limite tem de ser maior do que 5 kg/);
  }
  assert.match(parseTierRows([row("10", "300"), row("9", "250"), row("", "200")]).error, /maior do que 10 kg/);
  assert.match(parseTierRows([]).error, /entre 1 e 10/);
});

test("etiquetas, valores iniciais e aviso de descida", () => {
  const tiers = [{ upToKg: 5, ratePerKg: 300 }, { upToKg: 10.5, ratePerKg: 250 }, { upToKg: null, ratePerKg: 200 }];
  assert.deepEqual(tiers.map((_, i) => tierRangeLabel(tiers, i)), ["Até 5 kg", "Mais de 5 até 10,5 kg", "Acima de 10,5 kg"]);
  assert.equal(tierRangeLabel([{ upToKg: null }], 0), "Qualquer peso");
  assert.deepEqual(initialTierRows(tiers)[1], row("10,5", "250"));
  assert.deepEqual(parseTierRows(initialTierRows(tiers)).error, null);
  assert.equal(initialTierRows(null).length, 3);
  assert.deepEqual(rateTiers({ ratePerKg: 850 }), [{ upToKg: null, ratePerKg: 850 }]);
  assert.deepEqual(tierPriceDrops(TABLE), [{ limit: "5 kg", at: 1500, above: 1250 }, { limit: "10 kg", at: 2500, above: 2000 }]);
  assert.deepEqual(tierPriceDrops([row("5", "200"), row("", "250")]), []);
});
