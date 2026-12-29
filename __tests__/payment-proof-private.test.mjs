import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("comprovativo de pagamento privado segue em bytes pelo BFF", () => {
  const route = read("app/api/admin/payment-submissions/[...path]/route.ts");
  assert.match(route, /path\[1\] === "proof"/);
  assert.match(route, /if \(isProof && backendResponse\.ok\) return privateFileResponse\(backendResponse\)/);
  assert.match(read("app/api/admin/_private-file.ts"), /private, no-store, max-age=0/);
});

test("o painel abre os novos por bytes e continua a mostrar os antigos", () => {
  const proof = read("components/admin/payment-proof.tsx");
  assert.match(proof, /adminFetchFile\(`\/api\/admin\/payment-submissions\/\$\{submission\.id\}\/proof`\)/);
  assert.match(proof, /URL\.revokeObjectURL/);
  assert.match(proof, /submission\.proofAvailable \?\? submission\.proofUrl/);
  assert.match(proof, /legacyProof\(submission\)/);
  assert.match(read("components/admin/payments-management-view.tsx"), /<PaymentProof key=\{submission\.id\}/);
});
