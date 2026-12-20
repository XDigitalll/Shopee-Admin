// Tipos e regras de apresentacao da facturacao, reembolsos e comunicacoes (E7).
// Nenhuma regra financeira e calculada aqui: os valores, limites e permissoes vem do backend.
// As funcoes "can*" apenas escondem botoes que o backend recusaria de qualquer forma.

export type Money = number | string | null;

export type OrderLinePrice = {
  pricingId: number;
  pricingVersion: number | null;
  currency: string | null;
  /** Cotacao com varias rotas: grupo e rota deste produto (null numa cotacao de uma so rota). */
  routeGroupNo?: number | null;
  routeId?: number | null;
  unitPriceOrigin: Money;
  productAmountOrigin: Money;
  productAmountMzn: Money;
  shippingMzn: Money;
  riskMzn: Money;
  customsMzn: Money;
  commissionMzn: Money;
  urgentMzn: Money;
  totalMzn: Money;
};

export type OrderLine = {
  id: number;
  lineNo: number;
  link: string | null;
  store: string | null;
  quantity: number;
  description: string | null;
  photoUrls: string[] | null;
  source: string;
  status: string;
  removedAt: string | null;
  removalReason: string | null;
  price: OrderLinePrice | null;
};

export type PriceAdjustment = {
  id: number;
  lineId: number;
  lineNo: number;
  currency: string | null;
  quantity: number;
  oldUnitPriceOrigin: Money;
  newUnitPriceOrigin: Money;
  changePercent: Money;
  differenceMzn: Money;
  outcome: string;
  decisionDeadline: string | null;
  decidedAt: string | null;
  createdAt: string | null;
  createdBy: string | null;
  note: string | null;
};

export type ChargeProof = {
  id: number;
  status: string;
  paymentMethod: string | null;
  declaredAmount: Money;
  expectedAmount: Money;
  submittedAt: string | null;
  reviewNote: string | null;
  transactionReference: string | null;
  payerName: string | null;
  payerPhone: string | null;
  submittedBy: string | null;
  receivedAmount: Money;
  reviewedBy: string | null;
  reviewedAt: string | null;
  evidenceSha256: string | null;
  evidenceContentType: string | null;
  evidenceSizeBytes: number | null;
};

export type SupplementaryCharge = {
  id: number;
  orderId: number;
  chargeNo: number;
  reasonType: string;
  adjustmentId: number | null;
  lineId: number | null;
  lineNo: number | null;
  amount: Money;
  currency: string | null;
  status: string;
  dueAt: string | null;
  createdAt: string | null;
  paidAt: string | null;
  expiredAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  proofs: ChargeProof[];
};

export type Waiver = {
  id: number;
  chargeId: number;
  orderId: number;
  amount: Money;
  reason: string;
  status: string;
  requestedBy: string | null;
  requestedAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  selfApproval: boolean;
  postReviewDueAt: string | null;
  postReviewedBy: string | null;
  rejectedBy: string | null;
  rejectReason: string | null;
};

export type Receipt = {
  id: number;
  orderId: number;
  component: string;
  source: string;
  paymentId: number | null;
  submissionId: number | null;
  expectedAmount: Money;
  declaredAmount: Money;
  receivedAmount: Money;
  status: string;
  reference: string | null;
  hasEvidence: boolean;
  note: string | null;
  createdBy: string | null;
  createdAt: string | null;
  reconciledBy: string | null;
  reconciledAt: string | null;
  voidedBy: string | null;
  voidReason: string | null;
};

export type RefundDestination = {
  id: number;
  method: string;
  masked: string | null;
  source: string;
  status: string;
  confirmedAt: string | null;
};

export type RefundAttempt = {
  id: number;
  attemptNo: number;
  status: string;
  startedBy: string | null;
  startedAt: string | null;
  finishedBy: string | null;
  finishedAt: string | null;
  reference: string | null;
  failureReason: string | null;
  hasEvidence: boolean;
};

export type AdminRefund = {
  id: number;
  orderId: number;
  refundNo: number;
  reasonType: string;
  lineId: number | null;
  adjustmentId: number | null;
  goodsAmount: Money;
  deliveryAmount: Money;
  amount: Money;
  status: string;
  requestReason: string | null;
  hasEvidence: boolean;
  requestedBy: string | null;
  requestedAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  selfApproval: boolean;
  selfApprovalReason: string | null;
  postReviewDueAt: string | null;
  postReviewedBy: string | null;
  postReviewedAt: string | null;
  rejectedBy: string | null;
  rejectReason: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
  paidAt: string | null;
  paidReference: string | null;
  providerFeeAmount: Money;
  destination: RefundDestination | null;
  attempts: RefundAttempt[];
  relatedRefundId: number | null;
  /** Fase 3.8: componente "peso" (só nos reembolsos WEIGHT_SETTLEMENT). Opcional: backends antigos não o enviam. */
  weightAmount?: Money;
  /** Fase 3.8: revisão da diferença de peso que o reembolso executa. */
  weightSettlementReviewId?: number | null;
};

export type RefundBalance = { received: Money; reserved: Money; paid: Money; available: Money };

export type RefundSuggestion = {
  reasonType: string;
  lineId: number | null;
  adjustmentId: number | null;
  goodsAmount: Money;
  deliveryAmount: Money;
  description: string;
};

export type RefundSummary = {
  orderId: number;
  orderStatus: string;
  goods: RefundBalance;
  delivery: RefundBalance;
  pendingReceipts: number;
  deliveryRefundableOnCancellation: boolean;
  suggestions: RefundSuggestion[];
};

export type Page<T> = { content: T[]; totalElements: number; totalPages: number; number: number };

// ── Comunicacoes ──────────────────────────────────────────────────────────────

export type OutboxSettings = { mode: string; enabledEventTypes: string[] };

export type DispatchReviewItem = {
  id: number;
  orderId: number;
  orderCode: string | null;
  eventId: string | null;
  eventType: string;
  channel: string;
  audience: string | null;
  templateKey: string | null;
  status: string;
  financial: boolean | null;
  possibleDuplicate: boolean;
  uncertainCount: number;
  reviewReason: string | null;
  lastError: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

export type ShadowCriterion = { code: string; name: string; target: string; achieved: string; status: string };

export type ShadowReport = {
  window: {
    from: string | null;
    to: string | null;
    days: number;
    mode: string;
    enabledEventTypes: string[];
    windowStartedAt: string | null;
    frequentBaselineRegistered: boolean;
  };
  totalEvents: number;
  totalCompared: number;
  volumeByEventType: Array<{
    eventType: string;
    financial: boolean;
    events: number;
    matched: number;
    expectedDifference: number;
    divergent: number;
    pendingComparison: number;
    provisionalMissingLegacy: number;
    missingInLegacy: number;
  }>;
  combinations: Array<{
    eventType: string;
    channel: string;
    audience: string;
    templateKey: string | null;
    templateVersion: string | null;
    events: number;
    sendDecisions: number;
    skipDecisions: number;
    realDivergences: Record<string, number>;
    expectedDifferences: number;
    frequent: boolean;
    target: number | null;
    status: string;
  }>;
  realDivergences: Array<{ eventType: string; channel: string; audience: string; kind: string; total: number }>;
  expectedDifferences: Array<{ eventType: string; channel: string; audience: string; kind: string; total: number }>;
  unmatched: {
    legacyEventsWithoutShadowCapture: Record<string, number>;
    shadowEventsStillWithoutLegacy: number;
    shadowEventsDefinitivelyMissingInLegacy: number;
  };
  duplicates: { duplicatedDispatchGroups: number; dispatchesFlaggedPossibleDuplicate: number; duplicatedShadowRecipients: number };
  comparatorLag: { pendingComparison: number; pendingOverFifteenMinutes: number; oldestPendingMinutes: number | null };
  relay: {
    published: number;
    lagP95Seconds: number | null;
    lagP99Seconds: number | null;
    oldestPendingSeconds: number | null;
    failed: number;
    dead: number;
    tableBytes: Record<string, number>;
  };
  uncertain: { uncertain: number; reviewRequired: number; financialReviewRequired: number };
  criteria: ShadowCriterion[];
  recommendations: Array<{ eventType: string; financial: boolean; events: number; verdict: string; reasons: string[] }>;
  overall: string;
};

export type ShadowDivergence = {
  id: number;
  kind: string;
  channel: string | null;
  audience: string | null;
  recipient_key: string | null;
  detail: string | null;
  created_at: string | null;
  order_id: number | null;
  timeline_event_id: number | null;
  event_type: string | null;
};

// ── Etiquetas ─────────────────────────────────────────────────────────────────

export type Tone = "neutral" | "info" | "success" | "warning" | "danger";

const LABELS: Record<string, { label: string; tone: Tone }> = {
  // linhas
  ACTIVE: { label: "Activo", tone: "success" },
  REMOVED_BY_CUSTOMER: { label: "Removido pelo cliente", tone: "neutral" },
  REMOVED_BY_ADMIN: { label: "Removido pela equipa", tone: "neutral" },
  // mudancas de preco
  ABSORBED: { label: "Suportado pela ShopeeMz (até 3%)", tone: "info" },
  PRICE_DECREASE: { label: "Descida de preço", tone: "success" },
  CUSTOMER_DECISION_PENDING: { label: "A aguardar decisão do cliente", tone: "warning" },
  CUSTOMER_ACCEPTED: { label: "Cliente aceitou pagar a diferença", tone: "success" },
  CUSTOMER_REMOVED: { label: "Cliente retirou o produto", tone: "neutral" },
  EXPIRED_REMOVED: { label: "Prazo terminou: produto retirado", tone: "neutral" },
  UNAVAILABLE: { label: "Indisponível", tone: "neutral" },
  // cobrancas
  AWAITING_PAYMENT: { label: "A aguardar pagamento", tone: "warning" },
  PROOF_SUBMITTED: { label: "Comprovativo em análise", tone: "info" },
  PAID: { label: "Pago", tone: "success" },
  EXPIRED: { label: "Prazo terminado", tone: "danger" },
  CANCELLED: { label: "Anulado", tone: "neutral" },
  WAIVED: { label: "Isento", tone: "info" },
  // comprovativos / isencoes / reembolsos
  SUBMITTED: { label: "Em análise", tone: "info" },
  APPROVED: { label: "Aprovado", tone: "success" },
  REJECTED: { label: "Rejeitado", tone: "danger" },
  REQUESTED: { label: "Pedido — aguarda aprovação", tone: "warning" },
  PROCESSING: { label: "Em pagamento", tone: "info" },
  // recibos
  PENDING_RECONCILIATION: { label: "Por reconciliar", tone: "warning" },
  RECONCILED: { label: "Reconciliado", tone: "success" },
  VOIDED: { label: "Anulado", tone: "neutral" },
  // tentativas / envios
  SUCCEEDED: { label: "Enviado", tone: "success" },
  FAILED: { label: "Falhou", tone: "danger" },
  UNCERTAIN: { label: "Resultado desconhecido", tone: "warning" },
  SENT: { label: "Enviado", tone: "success" },
  SKIPPED: { label: "Não enviado (decisão)", tone: "neutral" },
  REVIEW_REQUIRED: { label: "Precisa de revisão manual", tone: "danger" },
  DEAD: { label: "Sem publicação após 10 tentativas", tone: "danger" },
  PENDING: { label: "Pendente", tone: "info" },
  // destino
  PROPOSED: { label: "Sugerido — por confirmar", tone: "warning" },
  CONFIRMED: { label: "Confirmado pelo cliente", tone: "success" },
  SUPERSEDED: { label: "Substituído", tone: "neutral" },
  // criterios SHADOW
  CUMPRIDO: { label: "Cumprido", tone: "success" },
  NAO_CUMPRIDO: { label: "Não cumprido", tone: "danger" },
  VERIFICACAO_MANUAL: { label: "Verificação manual", tone: "warning" },
  SEM_DADOS: { label: "Sem dados", tone: "neutral" },
  NAO_PRONTO: { label: "Não pronto", tone: "danger" },
  ELEGIVEL_APOS_CRITERIOS_MANUAIS: { label: "Elegível após critérios manuais", tone: "warning" },
};

export function statusMeta(status: string | null | undefined): { label: string; tone: Tone } {
  if (!status) return { label: "--", tone: "neutral" };
  return LABELS[status] ?? { label: status.replaceAll("_", " ").toLowerCase(), tone: "neutral" };
}

const REASON_LABELS: Record<string, string> = {
  ORDER_CANCELLED: "Encomenda cancelada",
  PRODUCT_REMOVED: "Produto removido depois do pagamento",
  PRICE_DECREASE: "Descida de preço antes da compra",
  DELIVERY_FEE_EXCEPTION: "Excepção de taxa de entrega",
  OTHER: "Outro (adicional)",
  WEIGHT_SETTLEMENT: "Diferença de peso",
  WEIGHT_ORDER_CANCELLED: "Peso pago numa encomenda cancelada",
  LINE_PRICE_INCREASE: "Subida de preço do fornecedor",
  GOODS: "Bens",
  DELIVERY: "Entrega",
  WEIGHT: "Cobrança por peso",
  PAYSUITE: "PaySuite",
  MANUAL_PROOF: "Comprovativo manual",
  CASH_ON_DELIVERY: "Dinheiro na entrega",
  COUNTER: "Balcão",
  BANK_STATEMENT: "Extracto bancário",
  MPESA: "M-Pesa",
  EMOLA: "e-Mola",
  MKESH: "mKesh",
  BANK_TRANSFER: "Transferência bancária",
  ORDER_PHONE: "Telefone da encomenda",
  CUSTOMER_ENTERED: "Indicado pelo cliente",
  MISSING_IN_OUTBOX: "Em falta no sistema novo",
  EXTRA_IN_OUTBOX: "A mais no sistema novo",
  DIFFERENT_TEMPLATE: "Template diferente",
  DIFFERENT_RECIPIENT: "Destinatário diferente",
  DIFFERENT_SKIP_DECISION: "Decisão de envio diferente",
  MISSING_IN_LEGACY: "Em falta no sistema antigo",
  EXPECTED_DIFFERENCE: "Diferença esperada",
};

export function reasonLabel(code: string | null | undefined) {
  if (!code) return "--";
  return REASON_LABELS[code] ?? code.replaceAll("_", " ").toLowerCase();
}

export const REFUND_REASONS = ["ORDER_CANCELLED", "PRODUCT_REMOVED", "PRICE_DECREASE", "DELIVERY_FEE_EXCEPTION", "OTHER"] as const;
export const RECEIPT_COMPONENTS = ["GOODS", "DELIVERY"] as const;
export const RECEIPT_SOURCES = ["PAYSUITE", "MANUAL_PROOF", "CASH_ON_DELIVERY", "BANK_STATEMENT"] as const;
export const OUTBOX_MODES = ["OFF", "SHADOW", "ON"] as const;

export function toNumber(value: Money) {
  if (value === null || value === undefined || value === "") return 0;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function sameActor(a: string | null | undefined, b: string | null | undefined) {
  return Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());
}

// ── Accoes disponiveis (so para esconder botoes; o backend decide sempre) ─────

export type RefundAction = "approve" | "reject" | "cancel" | "post-review" | "start-payout" | "payout-result" | "reveal-destination";

export function openAttempt(refund: Pick<AdminRefund, "attempts">) {
  return (refund.attempts ?? []).find((attempt) => attempt.status === "PROCESSING" || attempt.status === "UNCERTAIN") ?? null;
}

/** Fase 3.12: devolução do peso pago numa encomenda cancelada (pedida na página da cobrança por peso). */
export function isWeightCancellationRefund(refund: Pick<AdminRefund, "reasonType">) {
  return refund.reasonType === "WEIGHT_ORDER_CANCELLED";
}

/** Reembolso de dinheiro do peso: as mesmas regras de aprovação (decisão 20), seja diferença ou cancelamento. */
export function isWeightRefund(refund: Pick<AdminRefund, "reasonType">) {
  return isWeightSettlementRefund(refund) || isWeightCancellationRefund(refund);
}

/** Fase 3.8: reembolso de uma diferença de peso (criado a partir da revisão na encomenda por peso). */
export function isWeightSettlementRefund(refund: Pick<AdminRefund, "reasonType">) {
  return refund.reasonType === "WEIGHT_SETTLEMENT";
}

/**
 * Fase 3.8 (decisão 20) — quem aprova, rejeita ou anula um reembolso de diferença de peso: as Finanças ("routine"); o
 * SUPER_ADMIN só como intervenção, com motivo ("intervention"); o ADMIN e os restantes não (null). Nunca auto-aprovado.
 */
export function weightRefundMode(roles: readonly string[]): WeightReconcileMode {
  if (roles.includes("FINANCE_MANAGER")) return "routine";
  if (roles.includes("SUPER_ADMIN")) return "intervention";
  return null;
}

/**
 * Acções de um reembolso. Com {@code roles}, um reembolso de diferença de peso segue a decisão 20 (sem ADMIN; quem pediu
 * não aprova). Sem {@code roles}, as regras de sempre.
 */
export function refundActions(refund: AdminRefund, actorEmail: string | null | undefined, roles?: readonly string[]): RefundAction[] {
  const base = baseRefundActions(refund, actorEmail);
  if (!roles || !isWeightRefund(refund)) return base;
  const mode = weightRefundMode(roles);
  return base.filter((action) => {
    if (action === "approve") return mode !== null && !sameActor(refund.requestedBy, actorEmail);
    if (action === "reject" || action === "cancel") return mode !== null;
    return true;
  });
}

function baseRefundActions(refund: AdminRefund, actorEmail: string | null | undefined): RefundAction[] {
  const actions: RefundAction[] = [];
  const attempt = openAttempt(refund);
  const destinationConfirmed = refund.destination?.status === "CONFIRMED";
  if (refund.status === "REQUESTED") actions.push("approve", "reject", "cancel");
  if (refund.status === "APPROVED") {
    if (destinationConfirmed && !attempt) actions.push("start-payout");
    if (!attempt) actions.push("cancel");
  }
  // So uma tentativa em curso aceita resultado; uma tentativa UNCERTAIN fica bloqueada ate ser esclarecida.
  if (refund.status === "PROCESSING" && attempt?.status === "PROCESSING") actions.push("payout-result");
  if (destinationConfirmed && (refund.status === "APPROVED" || refund.status === "PROCESSING")) actions.push("reveal-destination");
  if (needsPostReview(refund) && !sameActor(refund.approvedBy, actorEmail)) actions.push("post-review");
  return actions;
}

export function needsPostReview(item: { selfApproval: boolean; postReviewDueAt: string | null; postReviewedBy: string | null }) {
  return Boolean(item.selfApproval && item.postReviewDueAt && !item.postReviewedBy);
}

/** Quem pediu so pode aprovar por auto-aprovacao justificada (regra D4, validada no backend). */
export function isOwnRequest(item: { requestedBy: string | null }, actorEmail: string | null | undefined) {
  return sameActor(item.requestedBy, actorEmail);
}

export type WaiverAction = "approve" | "reject" | "post-review";

export function waiverActions(waiver: Waiver, actorEmail: string | null | undefined): WaiverAction[] {
  if (waiver.status === "REQUESTED") return ["approve", "reject"];
  if (waiver.status === "APPROVED" && needsPostReview(waiver) && !sameActor(waiver.approvedBy, actorEmail)) return ["post-review"];
  return [];
}

export function canRequestWaiver(charge: SupplementaryCharge, waivers: Waiver[]) {
  return charge.status === "AWAITING_PAYMENT" && !waivers.some((waiver) => waiver.chargeId === charge.id);
}

export function canReviewProof(proof: ChargeProof) {
  return proof.status === "SUBMITTED";
}

/** Recibos da cobrança por peso nunca se anulam (o backend recusa com WEIGHT_RECEIPT_VOID_NOT_SUPPORTED). */
export function isWeightReceipt(receipt: Pick<Receipt, "component">) {
  return receipt.component === "WEIGHT";
}

/**
 * Fase 3.0 — quem pode reconciliar dinheiro da cobrança por peso (recibo WEIGHT ou transferência do estafeta com
 * dinheiro de peso). Só para esconder botões e pedir o motivo: o backend decide sempre (e também verifica quem enviou
 * ou validou o pagamento, que o painel não conhece).
 * - "routine": FINANCE_MANAGER;
 * - "intervention": SUPER_ADMIN sem cargo das Finanças (motivo obrigatório, fica na auditoria);
 * - null: ADMIN e restantes cargos, ou quem participou no pagamento (registou o recibo ou tem o dinheiro).
 */
export type WeightReconcileMode = "routine" | "intervention" | null;
export const WEIGHT_INTERVENTION_REASON_MIN = 10;

export function weightReconcileMode(
  roles: readonly string[],
  actorEmail: string | null | undefined,
  involved: ReadonlyArray<string | null | undefined>,
): WeightReconcileMode {
  if (!actorEmail || involved.some((person) => sameActor(person, actorEmail))) return null;
  if (roles.includes("FINANCE_MANAGER")) return "routine";
  if (roles.includes("SUPER_ADMIN")) return "intervention";
  return null;
}

export type ReceiptActor = { roles: readonly string[]; email: string | null | undefined };

export function receiptActions(
  receipt: Pick<Receipt, "status"> & Partial<Pick<Receipt, "component" | "createdBy">>,
  actor?: ReceiptActor,
): Array<"reconcile" | "void"> {
  const weight = receipt.component === "WEIGHT";
  const canVoid = !weight;
  const canReconcile = !weight || !actor || weightReconcileMode(actor.roles, actor.email, [receipt.createdBy]) !== null;
  if (receipt.status === "PENDING_RECONCILIATION") {
    return [...(canReconcile ? ["reconcile" as const] : []), ...(canVoid ? ["void" as const] : [])];
  }
  if (receipt.status === "RECONCILED") return canVoid ? ["void"] : [];
  return [];
}

export type DispatchReviewAction = "MARK_SENT" | "RESEND" | "DISCARD";

export function dispatchReviewActions(item: Pick<DispatchReviewItem, "status">): DispatchReviewAction[] {
  return item.status === "UNCERTAIN" || item.status === "REVIEW_REQUIRED" ? ["MARK_SENT", "RESEND", "DISCARD"] : [];
}

/** Um envio sem classificacao conta como financeiro (lado seguro), tal como no backend. */
export function isFinancialDispatch(item: Pick<DispatchReviewItem, "financial">) {
  return item.financial !== false;
}

// ── Idempotencia ──────────────────────────────────────────────────────────────
// A mesma intencao (mesma operacao + mesmos dados) reutiliza a chave ate ter sucesso: um segundo clique ou
// uma repeticao depois de erro de rede nunca cria uma segunda operacao. Dados diferentes = chave nova.

const pendingKeys = new Map<string, string>();

function randomKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function idempotencyKeyFor(scope: string, signature: string) {
  const id = `${scope}::${signature}`;
  let key = pendingKeys.get(id);
  if (!key) {
    key = randomKey();
    pendingKeys.set(id, key);
  }
  return key;
}

export function releaseIdempotencyKey(scope: string, signature: string) {
  pendingKeys.delete(`${scope}::${signature}`);
}

/** Assinatura estavel de um corpo JSON ou multipart (ficheiros: nome, tamanho e data). */
export function payloadSignature(body: unknown): string {
  if (typeof FormData !== "undefined" && body instanceof FormData) {
    const parts: string[] = [];
    body.forEach((value, key) => {
      parts.push(
        typeof value === "string" ? `${key}=${value}` : `${key}=file:${value.name}:${value.size}:${(value as File).lastModified ?? 0}`
      );
    });
    return parts.sort().join("&");
  }
  return JSON.stringify(body ?? null);
}

// ───────────────────────────── E7.1 ─────────────────────────────

/** Comprovativo na fila: os campos de ChargeProof mais a encomenda, o cliente e a cobranca (vindos do backend). */
export type QueueProof = ChargeProof & {
  orderId: number;
  orderCode: string | null;
  customerName: string | null;
  chargeId: number;
  chargeNo: number | null;
  chargeAmount: Money;
  chargeStatus: string | null;
  currency: string | null;
  dueAt: string | null;
};

export const APPROVAL_KINDS = ["REFUND", "WAIVER", "PROOF", "CHARGE", "REFUND_POST_REVIEW", "WAIVER_POST_REVIEW", "RECEIPT"] as const;
export type ApprovalKind = (typeof APPROVAL_KINDS)[number];

export type ApprovalItem = {
  kind: ApprovalKind;
  id: number;
  orderId: number;
  orderCode: string | null;
  customerName: string | null;
  amount: Money;
  currency: string | null;
  status: string;
  createdAt: string | null;
  responsible: string | null;
  dueAt: string | null;
  overdue: boolean;
  chargeId: number | null;
  detail: string | null;
};

const APPROVAL_KIND_META: Record<ApprovalKind, { label: string; action: string; responsible: string }> = {
  REFUND: { label: "Reembolsos por aprovar", action: "Reembolso por aprovar", responsible: "Pedido por" },
  WAIVER: { label: "Isenções por aprovar", action: "Isenção por aprovar", responsible: "Pedida por" },
  PROOF: { label: "Comprovativos por analisar", action: "Comprovativo por analisar", responsible: "Enviado por" },
  CHARGE: { label: "Cobranças adicionais pendentes", action: "Cobrança adicional por pagar", responsible: "Criada por" },
  REFUND_POST_REVIEW: { label: "Revisões D4 de reembolsos", action: "Reembolso auto-aprovado por rever", responsible: "Auto-aprovado por" },
  WAIVER_POST_REVIEW: { label: "Revisões D4 de isenções", action: "Isenção auto-aprovada por rever", responsible: "Auto-aprovada por" },
  RECEIPT: { label: "Recebimentos por reconciliar", action: "Recebimento por reconciliar", responsible: "Registado por" },
};

export function approvalKindMeta(kind: string) {
  return APPROVAL_KIND_META[kind as ApprovalKind] ?? { label: kind, action: kind, responsible: "Responsável" };
}

export type ApprovalFilters = { kind: string; q: string; from: string; to: string; overdue: boolean; page: number; size: number };

/** Data do filtro (AAAA-MM-DD) convertida no instante que o backend espera; "fim" inclui o dia inteiro. */
export function dayBoundary(day: string, end: boolean) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? `${day}T${end ? "23:59:59" : "00:00:00"}` : "";
}

/** Query da fila de aprovacoes. So inclui o que foi preenchido; a filtragem e toda feita no backend. */
export function approvalsQuery(filters: ApprovalFilters) {
  const params = new URLSearchParams();
  params.set("page", String(Math.max(0, filters.page)));
  params.set("size", String(filters.size));
  if (filters.kind) params.set("kind", filters.kind);
  if (filters.q.trim()) params.set("q", filters.q.trim());
  const from = dayBoundary(filters.from, false);
  const to = dayBoundary(filters.to, true);
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  if (filters.overdue) params.set("overdue", "true");
  return params.toString();
}

export type FinanceOrderOverview = {
  orderId: number;
  code: string | null;
  type: string | null;
  status: string | null;
  customerName: string | null;
  totalAmount: Money;
  createdAt: string | null;
};

export type EvidenceTarget =
  | { kind: "proof"; proofId: number }
  | { kind: "receipt"; receiptId: number }
  | { kind: "refund"; refundId: number }
  | { kind: "attempt"; refundId: number; attemptId: number };

/**
 * Caminho (relativo a /api/admin/billing/finance) da ligacao temporaria de uma evidencia. Leva sempre a encomenda
 * em que o utilizador esta a trabalhar: o backend recusa se o registo for de outra encomenda.
 */
export function evidencePath(target: EvidenceTarget, orderId: number | string) {
  const base =
    target.kind === "proof" ? `supplementary-charges/proofs/${target.proofId}`
      : target.kind === "receipt" ? `receipts/${target.receiptId}`
        : target.kind === "refund" ? `refunds/${target.refundId}`
          : `refunds/${target.refundId}/payouts/${target.attemptId}`;
  return `${base}/evidence-url?orderId=${orderId}`;
}

// ── Comunicacoes: envios, eventos e historico ──

/** Estados que a pagina de comunicacoes deixa filtrar. DEAD e de eventos do outbox, os outros de envios. */
export const DISPATCH_FILTER_STATUSES = ["SENT", "SKIPPED", "FAILED", "UNCERTAIN", "REVIEW_REQUIRED", "DEAD", "PENDING", "PROCESSING", "CANCELLED"] as const;
export const DISPATCH_CHANNELS = ["EMAIL", "WHATSAPP", "TELEGRAM", "IN_APP"] as const;

export type DispatchItem = {
  id: number;
  orderId: number;
  orderCode: string | null;
  eventId: string;
  eventType: string;
  channel: string;
  audience: string | null;
  templateKey: string;
  status: string;
  recipientMasked: string | null;
  attemptCount: number;
  lastError: string | null;
  skipReason: string | null;
  reviewReason: string | null;
  reviewAction: string | null;
  financial: boolean | null;
  manualResend: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  sentAt: string | null;
  failedAt: string | null;
};

export type DispatchHistoryEntry = {
  id: number;
  previousStatus: string | null;
  status: string;
  attemptCount: number;
  lastError: string | null;
  responseCode: string | null;
  providerStatus: string | null;
  skipReason: string | null;
  reviewReason: string | null;
  reviewAction: string | null;
  actor: string | null;
  note: string | null;
  occurredAt: string | null;
};

export type DispatchDetail = {
  dispatch: DispatchItem;
  templateVersion: string | null;
  orderStatus: string | null;
  provider: string | null;
  providerStatus: string | null;
  responseCode: string | null;
  nextRetryAt: string | null;
  triggerSource: string | null;
  resendSequence: number;
  requestedBy: string | null;
  resendReason: string | null;
  possibleDuplicate: boolean;
  uncertainCount: number;
  uncertainAt: string | null;
  reviewNote: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  history: DispatchHistoryEntry[];
  related: DispatchItem[];
};

export type OutboxEventItem = {
  id: number;
  orderId: number;
  orderCode: string | null;
  eventType: string;
  financial: boolean;
  status: string;
  attempts: number;
  nextAttemptAt: string | null;
  lastError: string | null;
  dispatchCount: number | null;
  createdAt: string | null;
  publishedAt: string | null;
};

export type CommunicationAdminAction = {
  kind: string;
  actor: string | null;
  reason: string | null;
  occurredAt: string | null;
  oldValue: string | null;
  newValue: string | null;
  dispatchId: number | null;
  orderId: number | null;
  orderCode: string | null;
};

export const ADMIN_ACTION_KINDS = ["MODE_CHANGE", "EVENT_TYPES_CHANGE", "SHADOW_WINDOW_RESTART", "SHADOW_FREQUENT_COMBINATIONS", "REVIEW_MARK_SENT", "REVIEW_RESENT", "REVIEW_DISCARD"] as const;

const ADMIN_ACTION_LABELS: Record<string, string> = {
  MODE_CHANGE: "Alteração de modo",
  EVENT_TYPES_CHANGE: "Tipos de evento activos",
  SHADOW_WINDOW_RESTART: "Reinício da janela SHADOW",
  SHADOW_FREQUENT_COMBINATIONS: "Combinações frequentes (SHADOW)",
  REVIEW_MARK_SENT: "Marcado manualmente como enviado",
  REVIEW_RESENT: "Reenvio",
  REVIEW_DISCARD: "Descarte",
};

export function adminActionLabel(kind: string) {
  return ADMIN_ACTION_LABELS[kind] ?? kind;
}

export type DispatchFilters = {
  status: string;
  channel: string;
  eventType: string;
  recipient: string;
  from: string;
  to: string;
  page: number;
  size: number;
};

/**
 * Onde consultar e com que query. DEAD nao e um estado de envio: e o estado final de um evento do outbox que
 * nunca chegou a criar envios, por isso vai ao endpoint de eventos (que nao tem canal nem destinatario).
 */
export function dispatchSearch(filters: DispatchFilters): { target: "dispatches" | "events"; query: string } {
  const params = new URLSearchParams();
  params.set("page", String(Math.max(0, filters.page)));
  params.set("size", String(filters.size));
  const dead = filters.status === "DEAD";
  if (filters.status) params.set("status", filters.status);
  if (filters.eventType.trim()) params.set("eventType", filters.eventType.trim().toUpperCase());
  const from = dayBoundary(filters.from, false);
  const to = dayBoundary(filters.to, true);
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  if (!dead) {
    if (filters.channel) params.set("channel", filters.channel);
    if (filters.recipient.trim()) params.set("recipient", filters.recipient.trim());
  }
  return { target: dead ? "events" : "dispatches", query: params.toString() };
}

/** Texto de uma linha do historico de um envio: o que mudou, em palavras. */
export function dispatchHistoryText(entry: Pick<DispatchHistoryEntry, "previousStatus" | "status" | "reviewAction">) {
  if (entry.reviewAction) return `Decisão: ${adminActionLabel(`REVIEW_${entry.reviewAction}`)}`;
  if (!entry.previousStatus) return `Criado em ${statusMeta(entry.status).label}`;
  if (entry.previousStatus === entry.status) return `Nova tentativa (${statusMeta(entry.status).label})`;
  return `${statusMeta(entry.previousStatus).label} → ${statusMeta(entry.status).label}`;
}
