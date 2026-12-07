import { describe, it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Runs the real lib/admin/billing*.ts (Node strips the TypeScript types).
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const load = (file) => import(pathToFileURL(path.join(root, file)).href);

const { resolveBillingBackendPath, resolveCommunicationsBackendPath, forwardQuery } = await load("lib/admin/billing-proxy.ts");
const billing = await load("lib/admin/billing.ts");

const seg = (value) => value.split("/");

describe("billing BFF allowlist", () => {
  it("maps every finance and order endpoint to the same backend path", () => {
    const allowed = [
      ["GET", "orders/12/external-lines"],
      ["POST", "orders/12/external-lines"],
      ["PUT", "orders/12/external-lines/7"],
      ["POST", "orders/12/external-lines/7/remove"],
      ["GET", "orders/12/price-adjustments"],
      ["POST", "orders/12/price-adjustments"],
      ["GET", "orders/12/supplementary-charges"],
      ["GET", "finance/supplementary-charges/proofs/open"],
      ["GET", "finance/supplementary-charges/orders/12"],
      ["GET", "finance/supplementary-charges/proofs/3/evidence-url"],
      ["POST", "finance/supplementary-charges/proofs/3/approve"],
      ["POST", "finance/supplementary-charges/proofs/3/reject"],
      ["GET", "finance/supplementary-charges/orders/12/waivers"],
      ["POST", "finance/supplementary-charges/5/waivers"],
      ["POST", "finance/supplementary-charges/waivers/9/approve"],
      ["POST", "finance/supplementary-charges/waivers/9/reject"],
      ["POST", "finance/supplementary-charges/waivers/9/post-review"],
      ["GET", "finance/receipts/pending"],
      ["GET", "finance/receipts/orders/12"],
      ["POST", "finance/receipts/orders/12"],
      ["POST", "finance/receipts/4/reconcile"],
      ["POST", "finance/receipts/4/void"],
      ["GET", "finance/orders/12/refund-summary"],
      ["GET", "finance/orders/12/refunds"],
      ["POST", "finance/orders/12/refunds"],
      ["POST", "finance/refunds/8/approve"],
      ["POST", "finance/refunds/8/reject"],
      ["POST", "finance/refunds/8/cancel"],
      ["POST", "finance/refunds/8/post-review"],
      ["GET", "finance/refunds/post-review/pending"],
      ["GET", "finance/refunds/8/destination"],
      ["POST", "finance/refunds/8/payouts"],
      ["POST", "finance/refunds/8/payouts/2/result"],
    ];
    for (const [method, target] of allowed) {
      assert.equal(resolveBillingBackendPath(method, seg(target)), `/admin/${target}`, `${method} ${target}`);
    }
  });

  it("refuses anything outside the list", () => {
    const refused = [
      ["DELETE", "finance/refunds/8"],
      ["PUT", "finance/refunds/8/approve"],
      ["GET", "finance/refunds/8/approve"],
      ["POST", "finance/refunds/abc/approve"],
      ["POST", "finance/refunds/8/pay-now"],
      ["GET", "orders/12"],
      ["GET", "users"],
      ["GET", "finance/../orders/12/external-lines"],
      ["GET", "finance/receipts/orders/12%2F..%2Fpending"],
      ["POST", "finance/refunds/-1/approve"],
      ["POST", "finance/refunds/8/payouts/2/result/extra"],
    ];
    for (const [method, target] of refused) {
      assert.equal(resolveBillingBackendPath(method, seg(target)), null, `${method} ${target}`);
    }
    assert.equal(resolveBillingBackendPath("GET", []), null);
  });

  it("communications allowlist only exposes the existing super-admin endpoints", () => {
    const base = "/super-admin/communications/";
    for (const [method, target] of [
      ["GET", "outbox/settings"], ["PUT", "outbox/settings"], ["GET", "dispatches/review"], ["POST", "dispatches/44/review"],
      ["GET", "shadow/report"], ["GET", "shadow/summary"], ["GET", "shadow/divergences"], ["POST", "shadow/window/restart"],
      ["PUT", "shadow/frequent-combinations"],
    ]) {
      assert.equal(resolveCommunicationsBackendPath(method, seg(target)), base + target, `${method} ${target}`);
    }
    for (const [method, target] of [
      ["POST", "outbox/settings"], ["POST", "dispatches/44/send"], ["POST", "dispatches/send"], ["DELETE", "dispatches/44"],
      ["GET", "dispatches/44/review"], ["POST", "shadow/report"],
    ]) {
      assert.equal(resolveCommunicationsBackendPath(method, seg(target)), null, `${method} ${target}`);
    }
  });

  it("forwards only known, well-formed query parameters", () => {
    const query = new URLSearchParams("page=2&size=20&kind=MISSING_IN_LEGACY&evil=1&limit=100&from=2026-12-01T00:00:00&_=17");
    assert.equal(forwardQuery(query), "?page=2&size=20&limit=100&kind=MISSING_IN_LEGACY&from=2026-12-01T00%3A00%3A00");
    assert.equal(forwardQuery(new URLSearchParams("kind=a b")), "");
    assert.equal(forwardQuery(new URLSearchParams("")), "");
  });
});

const refund = (overrides = {}) => ({
  id: 1, status: "REQUESTED", requestedBy: "ana@x.mz", approvedBy: null, selfApproval: false, postReviewDueAt: null,
  postReviewedBy: null, destination: null, attempts: [], ...overrides,
});
const confirmed = { status: "CONFIRMED", method: "MPESA", masked: "84•••••12" };

describe("refund actions offered in the panel", () => {
  it("a requested refund can be approved, rejected or cancelled", () => {
    assert.deepEqual(billing.refundActions(refund(), "rui@x.mz"), ["approve", "reject", "cancel"]);
  });

  it("flags the requester so approval goes through justified self-approval", () => {
    assert.equal(billing.isOwnRequest(refund(), "ANA@x.mz "), true);
    assert.equal(billing.isOwnRequest(refund(), "rui@x.mz"), false);
    assert.equal(billing.isOwnRequest(refund(), null), false);
  });

  it("payout only starts after the customer confirmed the destination", () => {
    assert.deepEqual(billing.refundActions(refund({ status: "APPROVED" }), "rui@x.mz"), ["cancel"]);
    assert.deepEqual(billing.refundActions(refund({ status: "APPROVED", destination: { status: "PROPOSED" } }), "rui@x.mz"), ["cancel"]);
    assert.deepEqual(
      billing.refundActions(refund({ status: "APPROVED", destination: confirmed }), "rui@x.mz"),
      ["start-payout", "cancel", "reveal-destination"]
    );
  });

  it("a payout in progress only accepts its result; an uncertain one blocks everything", () => {
    const processing = refund({ status: "PROCESSING", destination: confirmed, attempts: [{ id: 5, status: "PROCESSING" }] });
    assert.deepEqual(billing.refundActions(processing, "rui@x.mz"), ["payout-result", "reveal-destination"]);
    const uncertain = refund({ status: "PROCESSING", destination: confirmed, attempts: [{ id: 5, status: "UNCERTAIN" }] });
    assert.deepEqual(billing.refundActions(uncertain, "rui@x.mz"), ["reveal-destination"]);
    assert.equal(billing.openAttempt(uncertain).id, 5);
  });

  it("closed refunds offer nothing", () => {
    for (const status of ["PAID", "REJECTED", "CANCELLED"]) {
      assert.deepEqual(billing.refundActions(refund({ status, destination: confirmed }), "rui@x.mz"), [], status);
    }
  });

  it("post-review is offered to someone other than the approver, once", () => {
    const self = refund({ status: "PAID", selfApproval: true, approvedBy: "ana@x.mz", postReviewDueAt: "2026-12-14T10:00:00" });
    assert.deepEqual(billing.refundActions(self, "rui@x.mz"), ["post-review"]);
    assert.deepEqual(billing.refundActions(self, "ana@x.mz"), []);
    assert.deepEqual(billing.refundActions({ ...self, postReviewedBy: "rui@x.mz" }, "rui@x.mz"), []);
  });
});

describe("charges, waivers, receipts and dispatches", () => {
  it("a waiver can only be requested for a charge awaiting payment without one", () => {
    const charge = { id: 3, status: "AWAITING_PAYMENT" };
    assert.equal(billing.canRequestWaiver(charge, []), true);
    assert.equal(billing.canRequestWaiver(charge, [{ chargeId: 3 }]), false);
    assert.equal(billing.canRequestWaiver({ id: 3, status: "PROOF_SUBMITTED" }, []), false);
    assert.equal(billing.canRequestWaiver({ id: 3, status: "PAID" }, []), false);
  });

  it("waiver decisions follow the same separation of duties", () => {
    const waiver = { status: "REQUESTED", selfApproval: false, postReviewDueAt: null, postReviewedBy: null, approvedBy: null };
    assert.deepEqual(billing.waiverActions(waiver, "rui@x.mz"), ["approve", "reject"]);
    const approved = { status: "APPROVED", selfApproval: true, postReviewDueAt: "2026-12-14T10:00:00", postReviewedBy: null, approvedBy: "ana@x.mz" };
    assert.deepEqual(billing.waiverActions(approved, "rui@x.mz"), ["post-review"]);
    assert.deepEqual(billing.waiverActions(approved, "ana@x.mz"), []);
    assert.deepEqual(billing.waiverActions({ ...waiver, status: "REJECTED" }, "rui@x.mz"), []);
  });

  it("only a submitted proof can be reviewed", () => {
    assert.equal(billing.canReviewProof({ status: "SUBMITTED" }), true);
    assert.equal(billing.canReviewProof({ status: "APPROVED" }), false);
    assert.equal(billing.canReviewProof({ status: "REJECTED" }), false);
  });

  it("receipt actions depend on the reconciliation state", () => {
    assert.deepEqual(billing.receiptActions({ status: "PENDING_RECONCILIATION" }), ["reconcile", "void"]);
    assert.deepEqual(billing.receiptActions({ status: "RECONCILED" }), ["void"]);
    assert.deepEqual(billing.receiptActions({ status: "VOIDED" }), []);
  });

  it("only doubtful dispatches can be reviewed and unclassified ones count as financial", () => {
    assert.deepEqual(billing.dispatchReviewActions({ status: "REVIEW_REQUIRED" }), ["MARK_SENT", "RESEND", "DISCARD"]);
    assert.deepEqual(billing.dispatchReviewActions({ status: "UNCERTAIN" }), ["MARK_SENT", "RESEND", "DISCARD"]);
    for (const status of ["SENT", "FAILED", "SKIPPED", "PENDING", "CANCELLED"]) {
      assert.deepEqual(billing.dispatchReviewActions({ status }), [], status);
    }
    assert.equal(billing.isFinancialDispatch({ financial: null }), true);
    assert.equal(billing.isFinancialDispatch({ financial: true }), true);
    assert.equal(billing.isFinancialDispatch({ financial: false }), false);
  });

  it("every state the user must recognise has a label", () => {
    for (const status of ["SENT", "FAILED", "SKIPPED", "UNCERTAIN", "REVIEW_REQUIRED", "DEAD", "CUSTOMER_DECISION_PENDING",
      "AWAITING_PAYMENT", "PROOF_SUBMITTED", "WAIVED", "PENDING_RECONCILIATION", "NAO_PRONTO"]) {
      assert.notEqual(billing.statusMeta(status).label.toUpperCase(), status.replaceAll("_", " "), status);
    }
    assert.equal(billing.statusMeta("SOMETHING_NEW").label, "something new");
    assert.equal(billing.statusMeta(null).label, "--");
  });
});

describe("idempotency keys", () => {
  it("the same intent reuses its key until it succeeds; different data gets a new key", () => {
    const first = billing.idempotencyKeyFor("POST /refunds/1/approve", '{"selfApproval":false}');
    assert.equal(billing.idempotencyKeyFor("POST /refunds/1/approve", '{"selfApproval":false}'), first);
    assert.notEqual(billing.idempotencyKeyFor("POST /refunds/1/approve", '{"selfApproval":true}'), first);
    assert.notEqual(billing.idempotencyKeyFor("POST /refunds/2/approve", '{"selfApproval":false}'), first);
    billing.releaseIdempotencyKey("POST /refunds/1/approve", '{"selfApproval":false}');
    assert.notEqual(billing.idempotencyKeyFor("POST /refunds/1/approve", '{"selfApproval":false}'), first);
  });

  it("the signature of a form covers its fields and the attached file", () => {
    const build = (amount, name) => {
      const data = new FormData();
      data.set("receivedAmount", amount);
      data.set("file", new File(["x"], name, { lastModified: 1 }));
      return billing.payloadSignature(data);
    };
    assert.equal(build("100", "a.pdf"), build("100", "a.pdf"));
    assert.notEqual(build("100", "a.pdf"), build("101", "a.pdf"));
    assert.notEqual(build("100", "a.pdf"), build("100", "b.pdf"));
    assert.equal(billing.payloadSignature(undefined), "null");
  });

  it("amounts arrive as numbers or strings and are never NaN", () => {
    assert.equal(billing.toNumber("120.50"), 120.5);
    assert.equal(billing.toNumber(null), 0);
    assert.equal(billing.toNumber("abc"), 0);
  });
});
