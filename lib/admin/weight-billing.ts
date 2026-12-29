// Cobrança por peso — tipos das respostas REAIS do backend e etiquetas para o painel.
//
// Fonte dos tipos (backend, ramo feat/cobranca-por-peso, fase 0):
//   WeightBillingQueryService.WeightOrderView e registos internos (PackageView, ChargeView, ...),
//   WeightBillingQueryService.RatesView / RateView, WeightBillingAccess.AllowedOperation,
//   WeightSettlementService.Position. Ficheiros privados: bytes (Fase 3.0), sem ligações.
// O Jackson usa os nomes dos componentes dos registos (camelCase), datas LocalDateTime em ISO sem fuso
// ("2026-12-16T18:52:59.724") e BigDecimal como número JSON.
//
// Regra do backend: um campo a null = o cargo de quem pergunta não o pode ver. O painel nunca deduz dados em falta.

import type { Money } from "./billing";

// ───────────────────────────── estados (enums do backend) ─────────────────────────────

export type PackagePhysicalStatus = "RECEIVED" | "VOIDED";
export type PackageBillingStatus = "UNBILLED" | "IN_CHARGE" | "PAID" | "PAYMENT_WAIVED";
export type PackagePickupStatus = "AWAITING_PICKUP" | "PICKED_UP";
/** Fase 3.7: como os pacotes saíram do armazém. */
export type PackagePickupKind = "COUNTER" | "HOME_DELIVERY";
export type PackagePhotoKind = "ORIGINAL" | "CORRECTION";
export type WeightChargeStatus = "AWAITING_PAYMENT" | "PAYMENT_SUBMITTED" | "PAID" | "CANCELLED";
export type WeightChargeItemType = "PACKAGE" | "MINIMUM_TOP_UP" | "SETTLEMENT";
export type WeightChargeOrigin = "FINANCE" | "CUSTOMER_REQUEST";
export type WeightPaymentMethod = "BANK_TRANSFER" | "COUNTER" | "COURIER";
export type WeightPaymentStatus = "SUBMITTED" | "CONFIRMED" | "REJECTED" | "VOIDED";
export type WeightReceiptStatus = "PENDING_RECONCILIATION" | "RECONCILED" | "VOIDED";
export type CourierShortfallStatus = "OPEN" | "RESOLVED";
export type WaiverStatus = "PENDING" | "AUTHORIZED" | "REJECTED";
export type ChargeRequestKind = "CREATE_CHARGE" | "CANCEL_CHARGE";
export type ChargeRequestChannel = "CUSTOMER" | "COUNTER";
export type ChargeRequestStatus = "EXECUTED" | "REJECTED" | "PENDING_FINANCE";
export type SettlementReviewStatus = "PENDING" | "DECIDED" | "SUPERSEDED" | "UNDONE";
export type SettlementDecision = "REFUND" | "EXTRA_CHARGE" | "ABSORB";
export type WeightCorrectionStatus = "PENDING_APPROVAL" | "APPROVED" | "REJECTED";

/** WeightOperation do backend (a matriz de escrita). SWITCH_WEIGHT_BILLING e DEFINE_RATE nunca vêm na lista da encomenda. */
export type WeightOperation =
  | "SWITCH_WEIGHT_BILLING"
  | "DEFINE_RATE"
  | "SET_MINIMUM"
  | "REVIEW_WEIGHT_CORRECTION"
  | "DECIDE_SETTLEMENT"
  | "EXECUTE_SETTLEMENT"
  | "APPROVE_WEIGHT_REFUND"
  | "REQUEST_CANCELLATION_REFUND"
  | "REVIEW_TRANSFER"
  | "RECORD_COUNTER_PAYMENT"
  | "MANAGE_CHARGES"
  | "AUTHORIZE_PAYMENT_WAIVER"
  | "RECEIVE_PACKAGE"
  | "CORRECT_WEIGHT"
  | "VOID_PACKAGE"
  | "DECLARE_ALL_RECEIVED"
  | "REOPEN_RECEPTION"
  | "HAND_OVER_PACKAGES"
  | "REQUEST_PAYMENT_WAIVER"
  | "REGISTER_CHARGE_REQUEST"
  | "RECORD_COURIER_PAYMENT"
  | "VOID_WEIGHT_PAYMENT"
  | "RESOLVE_COURIER_SHORTFALL"
  | "REGENERATE_PICKUP_CODE"
  | "NOTIFY_ARRIVAL"
  | "CLOSE_WITHOUT_WEIGHING";

/** OrderStatus do backend (conjunto grande, partilhado com as encomendas): mantido como texto. */
export type OrderStatusCode = string;

// ───────────────────────────── vista da encomenda ─────────────────────────────

export type WeightPhotoView = { id: number; kind: PackagePhotoKind; uploadedAt: string | null };

export type WeightPackageView = {
  id: number;
  packageNo: number;
  physicalStatus: PackagePhysicalStatus | null;
  billingStatus: PackageBillingStatus | null;
  pickupStatus: PackagePickupStatus | null;
  readyForPickup: boolean | null;
  trackingCode: string | null;
  carrier: string | null;
  receivedAt: string | null;
  /** Funcionário que recebeu e pesou (fase 2): só ADMIN, ORDER_MANAGER, FINANCE_MANAGER e SUPER_ADMIN o recebem. */
  receivedBy: string | null;
  correctionPending: boolean | null;
  weightKg: Money;
  ratePerKg: Money;
  amountMzn: Money;
  photos: WeightPhotoView[] | null;
};

export type WeightMinimumView = { minimumAmountMzn: Money; referenceWeightKg: Money; topUpDueMzn: Money };

export type WeightChargeItemView = {
  type: WeightChargeItemType;
  packageNo: number | null;
  weightKg: Money;
  ratePerKg: Money;
  amountMzn: Money;
  active: boolean;
};

export type WeightChargeView = {
  id: number;
  chargeNo: number;
  status: WeightChargeStatus;
  createdAt: string | null;
  paidAt: string | null;
  cancelledAt: string | null;
  totalAmountMzn: Money;
  packagesAmountMzn: Money;
  minimumTopUpMzn: Money;
  items: WeightChargeItemView[] | null;
  origin: WeightChargeOrigin | null;
  createdBy: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
};

export type WeightPaymentView = {
  id: number;
  chargeId: number;
  method: WeightPaymentMethod;
  status: WeightPaymentStatus;
  submittedAt: string | null;
  expectedAmountMzn: Money;
  declaredAmountMzn: Money;
  receivedAmountMzn: Money;
  transactionReference: string | null;
  cashHolder: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  /** null = não pode abrir comprovativos; false = não há ficheiro. */
  proofFileAvailable: boolean | null;
  /** Fase 3.4 (só para quem revê pagamentos): anulação e estado do recibo. */
  voidedBy?: string | null;
  voidedAt?: string | null;
  voidReason?: string | null;
  /** Recibo activo do pagamento confirmado: só se anula enquanto está por reconciliar. */
  receiptStatus?: WeightReceiptStatus | null;
  /** O dinheiro está numa transferência do estafeta por confirmar (não se anula). */
  inCourierHandover?: boolean | null;
};

/** Falta do estafeta (decisão 9): o cliente pagou o valor certo; nunca é dívida dele. */
export type WeightShortfallView = {
  id: number;
  orderId: number;
  orderCode: string | null;
  receiptId: number;
  courier: string;
  expectedAmountMzn: Money;
  receivedAmountMzn: Money;
  shortfallMzn: Money;
  status: CourierShortfallStatus;
  createdBy: string;
  createdAt: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
};

/** Cobrança por pagar que o estafeta pode receber na porta (só para quem vê o valor a receber na entrega). */
export type WeightDueChargeView = { chargeId: number; chargeNo: number; totalAmountMzn: Money };

export type WeightPickupView = {
  id: number;
  pickedUpAt: string | null;
  recipientName: string | null;
  packageCount: number | null;
  handedOverBy: string | null;
  exceptional: boolean | null;
  exceptionAuthorizedBy: string | null;
  exceptionReason: string | null;
  /** Fase 3.7: balcão ou domicílio (ausente em respostas antigas). */
  kind?: PackagePickupKind | null;
  /** Fase 3.7: estafeta que entregou ao domicílio. */
  courierName?: string | null;
  /** Fase 3.7: falso quando quem levantou no balcão não era o cliente (só para quem vê o histórico). */
  recipientIsCustomer?: boolean | null;
  /** Fase 3.7: só os 3 últimos caracteres do documento (o número completo nunca sai do backend). */
  documentMasked?: string | null;
};

export type WeightDeliveryView = {
  orderStatus: OrderStatusCode | null;
  assignedDriverName: string | null;
  address: string | null;
  phone: string | null;
  recipientName: string | null;
};

export type WeightWaiverView = {
  id: number;
  status: WaiverStatus;
  packageNos: Array<number | null>;
  totalAmountMzn: Money;
  justification: string | null;
  requestedBy: string | null;
  requestedAt: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
};

export type WeightRequestView = {
  id: number;
  kind: ChargeRequestKind;
  channel: ChargeRequestChannel;
  status: ChargeRequestStatus;
  packageNos: Array<number | null>;
  targetChargeId: number | null;
  reason: string | null;
  outcomeNote: string | null;
  createdAt: string | null;
  decidedAt: string | null;
  /** "Sistema" ou "Financas" (texto do backend). */
  decidedByLabel: string | null;
  registeredBy: string | null;
  decidedBy: string | null;
};

export type WeightSettlementPosition = {
  countedWeightKg: Money;
  countedPackagesMzn: Money;
  requiredTopUpMzn: Money;
  topUpDueMzn: Money;
  chargedTopUpMzn: Money;
  expectedTotalMzn: Money;
  coveredTotalMzn: Money;
  differenceMzn: Money;
};

export type WeightReviewView = {
  id: number;
  status: SettlementReviewStatus;
  expectedTotalMzn: Money;
  coveredTotalMzn: Money;
  differenceMzn: Money;
  triggerReason: string | null;
  triggeredBy: string | null;
  createdAt: string | null;
  decision: SettlementDecision | null;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  supersededAt: string | null;
  /** Fase 3.8: decisão desfeita (reembolso rejeitado/anulado ou cobrança adicional cancelada). */
  undoneAt?: string | null;
  undoneBy?: string | null;
  undoneReason?: string | null;
  /** Fase 3.8: reembolso ou cobrança adicional criados a partir da decisão (incluindo os anulados). */
  executions?: WeightExecutionView[];
};

export type WeightExecutionKind = "REFUND" | "EXTRA_CHARGE";

export type WeightExecutionView = {
  kind: WeightExecutionKind;
  id: number;
  number: number | null;
  /** Estado do reembolso (REQUESTED, APPROVED, PROCESSING, PAID, REJECTED, CANCELLED) ou da cobrança. */
  status: string;
  amountMzn: Money;
  /** Ainda conta (não rejeitado, anulado nem cancelado). */
  active: boolean;
  createdBy: string | null;
  createdAt: string | null;
};

export type WeightCorrectionView = {
  id: number;
  packageId: number;
  packageNo: number | null;
  status: WeightCorrectionStatus;
  oldWeightKg: Money;
  newWeightKg: Money;
  ratePerKg: Money;
  /** Preço por kg do escalão do novo peso (igual ao anterior se não mudou de escalão). */
  newRatePerKg?: Money;
  oldAmountMzn: Money;
  newAmountMzn: Money;
  differenceMzn: Money;
  reason: string | null;
  newPhotoAttached: boolean;
  /** Fotografia exacta desta correcção (abre por /photos/{id}/file); null se não houve fotografia nova. */
  photoId: number | null;
  requestedBy: string | null;
  requestedAt: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
};

export type WeightFinanceView = {
  position: WeightSettlementPosition;
  reviews: WeightReviewView[];
  corrections: WeightCorrectionView[];
  courierShortfalls?: WeightShortfallView[];
};

export type WeightAllowedOperation = { operation: WeightOperation; label: string; exceptional: boolean };

export type WeightOrderView = {
  orderId: number;
  orderCode: string | null;
  packageCount: number | null;
  packagesAwaitingPickup: number | null;
  /** Data (do servidor) em que a recepção foi encerrada; null = recepção aberta (ou cargo sem acesso à contagem). */
  allPackagesReceivedAt: string | null;
  totalWeightKg: Money;
  packages: WeightPackageView[] | null;
  minimum: WeightMinimumView | null;
  charges: WeightChargeView[] | null;
  amountDueOnDelivery: Money;
  payments: WeightPaymentView[] | null;
  pickups: WeightPickupView[] | null;
  /** Só o cliente o vê: no painel vem sempre a null. */
  pickupCode: string | null;
  delivery: WeightDeliveryView | null;
  waivers: WeightWaiverView[] | null;
  requests: WeightRequestView[] | null;
  finance: WeightFinanceView | null;
  allowedOperations: WeightAllowedOperation[];
  /** Fase 3.4: cobranças por pagar a receber na entrega (null = cargo sem acesso ao valor a receber). */
  chargesDueOnDelivery?: WeightDueChargeView[] | null;
  /** Fase 3.12: a encomenda foi cancelada (já não aceita cobranças, dispensas nem pagamentos). */
  orderCancelled?: boolean;
  /** Devolução do peso em curso ou paga numa encomenda cancelada: nenhum pacote é entregue. */
  pickupBlockedByRefund?: boolean;
  /** Fase 3.12: peso já pago numa encomenda cancelada (só quem vê a parte interna das Finanças). */
  cancellationRefund?: WeightCancellationRefundView | null;
  /** Fase 3.14: aviso ao cliente e escolha de entrega ou levantamento (null = cargo sem acesso). */
  handover?: WeightHandoverView | null;
  /** Fecho excepcional sem pesagem (só para a gestão de encomendas; ausente em backends antigos). */
  exceptionalClose?: WeightExceptionalClose | null;
};

export type HandoverChoice = "DELIVERY" | "STORE_PICKUP";

export type WeightNoticeDeliveryView = {
  channel: string | null;
  status: string | null;
  /** Vem sempre mascarado do backend. */
  recipientMasked: string | null;
  detail: string | null;
  createdAt: string | null;
  sentAt: string | null;
};

export type WeightHandoverView = {
  /** Recepção encerrada e nenhuma correcção de peso por aprovar. */
  weighingComplete: boolean;
  /** Tudo o que é devido pelo peso está pago ou dispensado. */
  paymentSettled: boolean;
  choice: HandoverChoice | null;
  chosenAt: string | null;
  /** null = o cliente pode escolher agora. */
  choiceProblem: string | null;
  /** Porque não pode avançar (só com a encomenda na sede); null = pode. */
  advanceProblem: string | null;
  /** summary, notice e noticeProblem só para quem pode avisar o cliente. */
  summary: {
    packageCount: number;
    totalWeightKg: Money;
    totalAmountMzn: Money;
    toPayMzn: Money;
    proofUnderReview: boolean;
    lines: { packageNo: number; weightKg: Money; ratePerKg: Money; amountMzn: Money }[];
  } | null;
  notice: {
    notifiedAt: string | null;
    notifiedBy: string | null;
    /** false = o peso ou as cobranças mudaram depois do aviso. */
    upToDate: boolean;
    deliveries: WeightNoticeDeliveryView[];
  } | null;
  noticeProblem: string | null;
};

export type WeightCancellationRefundView = {
  /** Peso pago e reconciliado. */
  receivedMzn: Money;
  /** O que ainda se pode devolver (descontadas as devoluções pedidas ou pagas). */
  availableMzn: Money;
  /** Recibos de peso ainda por reconciliar: não contam até lá. */
  pendingReceipts: number;
  refunds: WeightExecutionView[];
};

// ───────────────────────────── tarifas e ligações ─────────────────────────────

export type WeightRateView = {
  id: number;
  ratePerKg: Money;
  /** Escalões por peso do pacote; um preço único é um só escalão. `ratePerKg` é o do primeiro. */
  tiers?: { upToKg: number | string | null; ratePerKg: Money }[] | null;
  currency: string | null;
  effectiveFrom: string | null;
  /** Interna das Finanças: só FINANCE_MANAGER e SUPER_ADMIN a recebem. */
  note: string | null;
  /** Interno das Finanças: só FINANCE_MANAGER e SUPER_ADMIN o recebem. */
  createdBy: string | null;
  createdAt: string | null;
  superAdminIntervention: boolean;
};

export type WeightRatesView = {
  current: WeightRateView | null;
  history: WeightRateView[];
  canDefine: boolean;
  defineIsExceptional: boolean;
};

// ───────────────────────────── caminhos no BFF ─────────────────────────────

export const WEIGHT_API = "/api/admin/weight";

const ID = /^\d{1,18}$/;

export function isWeightId(value: unknown): value is string | number {
  return (typeof value === "number" && Number.isSafeInteger(value) && value > 0) || (typeof value === "string" && ID.test(value));
}

function idOrThrow(value: string | number) {
  if (!isWeightId(value)) throw new Error("Identificador invalido.");
  return String(value);
}

export function weightOrderPath(orderId: string | number) {
  return `${WEIGHT_API}/orders/${idOrThrow(orderId)}`;
}

export function weightRatesPath() {
  return `${WEIGHT_API}/rates`;
}

/**
 * Ficheiros privados (Fase 3.0): o BFF devolve os BYTES do ficheiro (nunca uma ligação). Cada abertura é um pedido
 * novo, autorizado e registado no backend (adminFetchFile não usa cache).
 */
export function weightFilePath(
  target: { kind: "scale"; packageId: string | number } | { kind: "photo"; photoId: string | number } | { kind: "proof"; paymentId: string | number },
) {
  const base =
    target.kind === "scale"
      ? `packages/${idOrThrow(target.packageId)}/scale-photo`
      : target.kind === "photo"
        ? `photos/${idOrThrow(target.photoId)}/file`
        : `payments/${idOrThrow(target.paymentId)}/proof`;
  return `${WEIGHT_API}/${base}`;
}

/** Fase 2: POST multipart que regista o próximo pacote recebido e pesado. */
export function weightReceivePackagePath(orderId: string | number) {
  return `${WEIGHT_API}/orders/${idOrThrow(orderId)}/packages`;
}

/** Resposta do backend ao registar um pacote (AdminWeightBillingController.PackageReceived). */
export type WeightPackageReceived = { packageId: number; packageNo: number };

// Fases 3.1 e 3.2: escritas (POST, Idempotency-Key estável via billingWrite).

/** Nova tarifa por kg (JSON {tiers, effectiveFrom?, note?}). Mesmo caminho da consulta, método POST. */
export function weightDefineRatePath() {
  return `${WEIGHT_API}/rates`;
}

export function weightMinimumPath(orderId: string | number) {
  return `${WEIGHT_API}/orders/${idOrThrow(orderId)}/minimum`;
}

/** Correcção do peso (multipart: weightKg, reason, photo). */
export function weightCorrectionPath(packageId: string | number) {
  return `${WEIGHT_API}/packages/${idOrThrow(packageId)}/corrections`;
}

export function weightVoidPackagePath(packageId: string | number) {
  return `${WEIGHT_API}/packages/${idOrThrow(packageId)}/void`;
}

export function weightReceptionPath(orderId: string | number, action: "complete" | "reopen") {
  return `${WEIGHT_API}/orders/${idOrThrow(orderId)}/reception/${action}`;
}

// Fase 3.3: cobranças (Finanças) e pedidos do cliente registados ao balcão.

/** Criar cobrança (Finanças) — JSON {packageIds}. */
export function weightChargesPath(orderId: string | number) {
  return `${WEIGHT_API}/orders/${idOrThrow(orderId)}/charges`;
}

/** Cancelar cobrança (Finanças) — JSON {reason}. */
export function weightCancelChargePath(chargeId: string | number) {
  return `${WEIGHT_API}/charges/${idOrThrow(chargeId)}/cancel`;
}

/** Decidir um pedido de cancelamento (Finanças) — JSON {approve, note}. */
export function weightRequestDecisionPath(requestId: string | number) {
  return `${WEIGHT_API}/charge-requests/${idOrThrow(requestId)}/decision`;
}

/** Pedido de cobrança do cliente registado ao balcão — JSON {packageIds}. */
export function weightChargeRequestPath(orderId: string | number) {
  return `${WEIGHT_API}/orders/${idOrThrow(orderId)}/charge-requests`;
}

/** Pedido de cancelamento do cliente registado ao balcão — JSON {reason}. */
export function weightCancelRequestPath(chargeId: string | number) {
  return `${WEIGHT_API}/charges/${idOrThrow(chargeId)}/cancel-requests`;
}

export type WeightChargeResult = { chargeId: number; chargeNo: number; status: WeightChargeStatus; totalAmountMzn: Money };
/** Um pedido recusado pelo sistema é uma resposta normal: status REJECTED com o motivo em outcomeNote. */
export type WeightRequestResult = {
  requestId: number;
  kind: ChargeRequestKind;
  status: ChargeRequestStatus;
  outcomeNote: string | null;
  charge: WeightChargeResult | null;
};

/** Respostas do backend (AdminWeightBillingController). */
export type WeightRateDefined = { rateId: number; ratePerKg: Money; effectiveFrom: string | null };
export type WeightCorrectionResult = { packageId: number; applied: boolean; correctionId: number | null };

/** Caminho da página de detalhe (painel). */
export function weightOrderPagePath(orderId: string | number) {
  return `/admin/weight/orders/${idOrThrow(orderId)}`;
}

// ───────────────────────────── etiquetas ─────────────────────────────

export type WeightTone = "neutral" | "info" | "success" | "warning" | "danger";
type Meta = { label: string; tone: WeightTone };

const STATUS: Record<string, Record<string, Meta>> = {
  physical: {
    RECEIVED: { label: "Recebido", tone: "success" },
    VOIDED: { label: "Anulado", tone: "neutral" },
  },
  billing: {
    UNBILLED: { label: "Por cobrar", tone: "neutral" },
    IN_CHARGE: { label: "Em cobrança", tone: "info" },
    PAID: { label: "Pago", tone: "success" },
    PAYMENT_WAIVED: { label: "Pagamento dispensado", tone: "warning" },
  },
  pickup: {
    AWAITING_PICKUP: { label: "Por levantar", tone: "info" },
    PICKED_UP: { label: "Levantado", tone: "success" },
  },
  photo: {
    ORIGINAL: { label: "Original", tone: "neutral" },
    CORRECTION: { label: "Correcção", tone: "warning" },
  },
  charge: {
    AWAITING_PAYMENT: { label: "A aguardar pagamento", tone: "warning" },
    PAYMENT_SUBMITTED: { label: "Comprovativo em análise", tone: "info" },
    PAID: { label: "Paga", tone: "success" },
    CANCELLED: { label: "Cancelada", tone: "neutral" },
  },
  item: {
    PACKAGE: { label: "Pacote", tone: "neutral" },
    MINIMUM_TOP_UP: { label: "Acerto da taxa mínima", tone: "neutral" },
    SETTLEMENT: { label: "Diferença de peso", tone: "neutral" },
  },
  origin: {
    FINANCE: { label: "Finanças", tone: "neutral" },
    CUSTOMER_REQUEST: { label: "Pedido do cliente", tone: "neutral" },
  },
  method: {
    BANK_TRANSFER: { label: "Transferência", tone: "neutral" },
    COUNTER: { label: "Balcão", tone: "neutral" },
    COURIER: { label: "Dinheiro ao estafeta", tone: "neutral" },
  },
  payment: {
    SUBMITTED: { label: "Em análise", tone: "info" },
    CONFIRMED: { label: "Confirmado", tone: "success" },
    REJECTED: { label: "Rejeitado", tone: "danger" },
    VOIDED: { label: "Anulado", tone: "neutral" },
  },
  receipt: {
    PENDING_RECONCILIATION: { label: "Por reconciliar", tone: "warning" },
    RECONCILED: { label: "Reconciliado", tone: "success" },
    VOIDED: { label: "Anulado", tone: "neutral" },
  },
  shortfall: {
    OPEN: { label: "Por resolver", tone: "warning" },
    RESOLVED: { label: "Resolvida", tone: "success" },
  },
  waiver: {
    PENDING: { label: "Pendente", tone: "warning" },
    AUTHORIZED: { label: "Autorizada", tone: "success" },
    REJECTED: { label: "Rejeitada", tone: "danger" },
  },
  requestKind: {
    CREATE_CHARGE: { label: "Pedido de cobrança", tone: "neutral" },
    CANCEL_CHARGE: { label: "Pedido de cancelamento", tone: "neutral" },
  },
  channel: {
    CUSTOMER: { label: "Cliente", tone: "neutral" },
    COUNTER: { label: "Balcão", tone: "neutral" },
  },
  request: {
    EXECUTED: { label: "Executado", tone: "success" },
    REJECTED: { label: "Rejeitado", tone: "danger" },
    PENDING_FINANCE: { label: "À espera das Finanças", tone: "warning" },
  },
  review: {
    PENDING: { label: "Por decidir", tone: "warning" },
    DECIDED: { label: "Decidida", tone: "success" },
    SUPERSEDED: { label: "Substituída", tone: "neutral" },
    UNDONE: { label: "Decisão desfeita", tone: "neutral" },
  },
  executionKind: {
    REFUND: { label: "Reembolso", tone: "neutral" },
    EXTRA_CHARGE: { label: "Cobrança adicional", tone: "neutral" },
  },
  refund: {
    REQUESTED: { label: "Por aprovar", tone: "warning" },
    APPROVED: { label: "Aprovado", tone: "info" },
    PROCESSING: { label: "Em pagamento", tone: "info" },
    PAID: { label: "Pago", tone: "success" },
    REJECTED: { label: "Rejeitado", tone: "danger" },
    CANCELLED: { label: "Anulado", tone: "neutral" },
  },
  decision: {
    REFUND: { label: "Devolver ao cliente", tone: "neutral" },
    EXTRA_CHARGE: { label: "Cobrar a diferença", tone: "neutral" },
    ABSORB: { label: "Absorver", tone: "neutral" },
  },
  correction: {
    PENDING_APPROVAL: { label: "À espera das Finanças", tone: "warning" },
    APPROVED: { label: "Aprovada", tone: "success" },
    REJECTED: { label: "Rejeitada", tone: "danger" },
  },
};

export type WeightStatusGroup = keyof typeof STATUS;

/** Etiqueta e tom de um estado; um código desconhecido aparece tal como veio (nunca é escondido). */
export function weightStatus(group: WeightStatusGroup, code: string | null | undefined): Meta {
  if (!code) return { label: "--", tone: "neutral" };
  return STATUS[group]?.[code] ?? { label: code, tone: "neutral" };
}

const OPERATION_LABELS: Record<WeightOperation, string> = {
  SWITCH_WEIGHT_BILLING: "Ligar ou desligar a cobrança por peso",
  DEFINE_RATE: "Definir a tarifa por kg",
  SET_MINIMUM: "Definir a taxa mínima da encomenda",
  REVIEW_WEIGHT_CORRECTION: "Aprovar ou rejeitar correcções de peso",
  DECIDE_SETTLEMENT: "Decidir diferenças sobre valores já pagos",
  EXECUTE_SETTLEMENT: "Criar o reembolso ou a cobrança adicional de uma diferença",
  APPROVE_WEIGHT_REFUND: "Aprovar, rejeitar ou anular reembolsos de diferenças de peso",
  REQUEST_CANCELLATION_REFUND: "Pedir a devolução do peso pago numa encomenda cancelada",
  REVIEW_TRANSFER: "Confirmar ou rejeitar transferências",
  RECORD_COUNTER_PAYMENT: "Registar pagamentos ao balcão",
  MANAGE_CHARGES: "Criar ou cancelar cobranças",
  AUTHORIZE_PAYMENT_WAIVER: "Autorizar ou rejeitar dispensas de pagamento",
  RECEIVE_PACKAGE: "Receber, pesar e registar pacotes",
  CORRECT_WEIGHT: "Corrigir o peso de pacotes",
  VOID_PACKAGE: "Anular pacotes registados por engano",
  DECLARE_ALL_RECEIVED: "Declarar que chegaram todos os pacotes",
  REOPEN_RECEPTION: "Reabrir a recepção de pacotes",
  HAND_OVER_PACKAGES: "Entregar pacotes no armazém (levantamento)",
  REQUEST_PAYMENT_WAIVER: "Pedir a dispensa de pagamento de pacotes",
  REGISTER_CHARGE_REQUEST: "Registar ao balcão pedidos do cliente",
  RECORD_COURIER_PAYMENT: "Registar dinheiro recebido pelo estafeta",
  VOID_WEIGHT_PAYMENT: "Anular pagamentos confirmados por engano",
  RESOLVE_COURIER_SHORTFALL: "Resolver faltas de dinheiro do estafeta",
  REGENERATE_PICKUP_CODE: "Gerar um código de levantamento novo (a pedido do cliente)",
  NOTIFY_ARRIVAL: "Avisar o cliente da chegada, do peso e do valor",
  CLOSE_WITHOUT_WEIGHING: "Fechar uma entrega já feita sem pesagem",
};

/** Etiqueta da operação; uma operação nova do backend usa o texto que o backend enviou. */
export function operationLabel(operation: WeightAllowedOperation) {
  const known = OPERATION_LABELS[operation.operation];
  if (known) return known;
  const text = (operation.label ?? "").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : operation.operation;
}

// ───────────────────────────── formatação ─────────────────────────────

function toNumber(value: Money) {
  if (value === null || value === undefined || value === "") return null;
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

/** Peso em kg com 3 casas (o backend guarda gramas). */
export function formatKg(value: Money) {
  const number = toNumber(value);
  if (number === null) return "--";
  return `${new Intl.NumberFormat("pt-PT", { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(number)} kg`;
}

/** Diferença com sinal (positivo = o cliente deve; negativo = a devolver). */
export function signedDifference(value: Money) {
  const number = toNumber(value);
  if (number === null) return null;
  return number > 0 ? "positive" : number < 0 ? "negative" : "zero";
}

/** Tarifa em vigor, já usada, ou agendada para o futuro. */
export function rateTiming(rate: WeightRateView, current: WeightRateView | null, now = Date.now()): "current" | "future" | "past" {
  if (current && rate.id === current.id) return "current";
  const from = rate.effectiveFrom ? new Date(rate.effectiveFrom).getTime() : Number.NaN;
  return Number.isFinite(from) && from > now ? "future" : "past";
}

// ───────────────────────────── balcão: encontrar a encomenda ─────────────────────────────

/** Procura pelo código que o cliente mostra ou pelo número da encomenda — JSON {query}. Não altera nada. */
export const weightOrderLookupPath = `${WEIGHT_API}/order-lookup`;

/** byPickupCode: era o código do cliente. customerName só vem nesse caso. */
export type WeightOrderLookup = { orderId: number; orderCode: string | null; byPickupCode: boolean; customerName: string | null };

/** Quem entrega pacotes no balcão (a autorização é sempre do backend). */
export const WEIGHT_COUNTER_ROLES = ["ORDER_MANAGER", "ADMIN", "SUPER_ADMIN"] as const;

/**
 * O que a pessoa do balcão pode fazer com esta encomenda: os pacotes que já podem sair, e porque é que os outros não.
 * ready = pode entregar agora; problem = o que dizer ao cliente quando não pode (ou quando só sai uma parte).
 */
export function counterStatus(view: WeightOrderView): { ready: WeightPackageView[]; problem: string | null } {
  const packages = activePackages(view);
  const waiting = packages.filter((pkg) => pkg.pickupStatus === "AWAITING_PICKUP");
  const ready = pickupActions(view).handOver ? pickablePackages(view) : [];
  if (packages.length === 0) return { ready: [], problem: "Esta encomenda ainda não foi pesada." };
  if (waiting.length === 0) return { ready: [], problem: "Todos os pacotes desta encomenda já foram entregues." };
  if (view.pickupBlockedByRefund) return { ready: [], problem: "Não entregar: a encomenda foi cancelada e há uma devolução do peso." };
  const held = waiting.length - ready.length;
  if (held === 0) return { ready, problem: null };
  if (pickablePackages(view).length > ready.length) return { ready, problem: "O seu cargo não entrega pacotes." };
  const totals = weightTotals(view);
  const due = totals.toChargeMzn === null ? null : totals.toChargeMzn + Number(view.handover?.summary?.toPayMzn ?? 0);
  const amount = due && due > 0 ? ` ${due.toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MZN` : "";
  const review = view.handover?.summary?.proofUnderReview ? " Há um comprovativo à espera das Finanças." : "";
  return {
    ready,
    problem: ready.length > 0
      ? `Falta pagar${amount}: ${held === 1 ? "1 pacote fica" : `${held} pacotes ficam`} na sede.${review}`
      : `Falta pagar${amount}. Só se entrega depois do pagamento confirmado.${review}`,
  };
}

// ───────────────────────────── recepção de pacotes (fase 2) ─────────────────────────────
// As mesmas regras do backend (WeightMath.exactWeight, OrderPackageService.validatePhoto): o painel avisa antes de
// enviar, mas quem decide é sempre o backend.

export const SCALE_PHOTO_MAX_BYTES = 10 * 1024 * 1024;
export const SCALE_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const SCALE_PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp";
export const PACKAGE_TEXT_MAX = 120;

export const WEIGHT_INPUT_ERROR = "Indique o peso em kg (maior que zero), no máximo com 3 casas decimais.";

/**
 * Peso escrito pelo funcionário ("1,25", "0.5", "12") → texto com ponto para o backend, sem arredondar.
 * Devolve null se não for um peso válido: > 0, no máximo 3 casas decimais e 9 dígitos inteiros.
 */
export function parseWeightKgInput(raw: string) {
  const text = String(raw ?? "").trim().replace(",", ".");
  const match = /^(\d{1,9})(?:\.(\d{1,3}))?$/.exec(text);
  if (!match) return null;
  const integer = match[1].replace(/^0+(?=\d)/, "");
  const decimals = match[2] ?? "";
  if (/^0+$/.test(integer) && /^0*$/.test(decimals)) return null;
  return decimals ? `${integer}.${decimals}` : integer;
}

/** Mensagem de erro para a fotografia da balança, ou null se puder ser enviada. */
export function scalePhotoError(file: { type: string; size: number } | null | undefined) {
  if (!file) return "Anexe a fotografia da balança.";
  if (!(SCALE_PHOTO_TYPES as readonly string[]).includes(file.type)) return "A fotografia da balança tem de ser JPG, PNG ou WebP.";
  if (file.size <= 0) return "A fotografia da balança está vazia.";
  if (file.size > SCALE_PHOTO_MAX_BYTES) return "A fotografia da balança excede 10 MB.";
  return null;
}

/** Texto curto opcional (rastreio, transportadora): sem espaços nas pontas; erro se passar do limite. */
export function optionalPackageText(raw: string | null | undefined, label: string) {
  const value = String(raw ?? "").trim();
  if (value.length > PACKAGE_TEXT_MAX) return { value, error: `${label} tem no máximo ${PACKAGE_TEXT_MAX} caracteres.` };
  return { value, error: null };
}

/** Mensagem a mostrar quando o registo falha: a do backend, excepto quando o mesmo pedido ainda está a decorrer. */
export function receivePackageErrorMessage(failure: unknown) {
  return weightWriteErrorMessage(failure, "Não foi possível registar o pacote.");
}

/** Mensagem de uma escrita que falhou: a do backend, excepto quando o mesmo pedido ainda está a decorrer. */
export function weightWriteErrorMessage(failure: unknown, fallback: string) {
  const code = failure && typeof failure === "object" && "code" in failure ? (failure as { code?: unknown }).code : undefined;
  if (code === "IDEMPOTENCY_IN_PROGRESS") {
    return "Este pedido ainda está a ser processado. Aguarde uns segundos e actualize a página antes de tentar de novo.";
  }
  const message = failure instanceof Error ? failure.message.trim() : "";
  return message || fallback;
}

// ───────────────────────────── fases 3.1 e 3.2: tarifa, mínimo e operação dos pacotes ─────────────────────────────
// As mesmas regras do backend (decisões de 2026-12-17); o painel avisa antes de enviar, quem decide é o backend.

/** Motivo mínimo (correcção, anulação, reabertura) e motivo da intervenção excepcional do SUPER_ADMIN. */
export const WEIGHT_REASON_MIN = 10;

export const MONEY_INPUT_ERROR = "Indique um valor em MZN maior que zero, no máximo com 2 casas decimais.";

/**
 * Valor em MZN escrito no painel ("1 250,50", "850", "850.5") → texto com ponto para o backend, sem arredondar.
 * Devolve null se não for válido: > 0, no máximo 2 casas decimais e 12 dígitos inteiros.
 */
export function parseMoneyInput(raw: string) {
  const text = String(raw ?? "").trim().replace(/[\s ]/g, "").replace(",", ".");
  const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const integer = match[1].replace(/^0+(?=\d)/, "");
  const decimals = match[2] ?? "";
  if (/^0+$/.test(integer) && /^0*$/.test(decimals)) return null;
  return decimals ? `${integer}.${decimals}` : integer;
}

/**
 * Data e hora do campo do navegador ("2026-12-18T08:00", hora local) → ISO-8601 com fuso, para o backend converter
 * para o seu. Vazio → null (= agora). Inválida → undefined.
 */
export function localDateTimeToIso(raw: string | null | undefined): string | null | undefined {
  const value = String(raw ?? "").trim();
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** Texto obrigatório com mínimo de caracteres (motivos); devolve o texto limpo ou a mensagem de erro. */
export function requiredReason(raw: string | null | undefined, message: string, min = WEIGHT_REASON_MIN) {
  const value = String(raw ?? "").trim();
  return value.length >= min ? { value, error: null } : { value, error: message };
}

/** A operação vem na lista do backend para este utilizador (null = não pode). */
export function allowedOperation(view: Pick<WeightOrderView, "allowedOperations">, operation: WeightOperation) {
  return (view.allowedOperations ?? []).find((item) => item.operation === operation) ?? null;
}

/** Pacotes activos (não anulados). */
export function activePackages(view: Pick<WeightOrderView, "packages">) {
  return (view.packages ?? []).filter((pkg) => pkg.physicalStatus !== "VOIDED");
}

/**
 * Botões por pacote. Só aparecem quando o cargo pode e o estado o permite (o backend volta a verificar tudo):
 * - corrigir: pacote activo, fora de uma cobrança aberta e sem correcção à espera das Finanças;
 * - anular: pacote activo, por cobrar e por levantar.
 */
export function packageActions(view: Pick<WeightOrderView, "allowedOperations">, pkg: WeightPackageView) {
  const active = pkg.physicalStatus !== "VOIDED";
  return {
    correct: Boolean(allowedOperation(view, "CORRECT_WEIGHT")) && active && pkg.billingStatus !== "IN_CHARGE" && !pkg.correctionPending,
    void:
      Boolean(allowedOperation(view, "VOID_PACKAGE")) &&
      active &&
      pkg.billingStatus === "UNBILLED" &&
      pkg.pickupStatus === "AWAITING_PICKUP",
  };
}

/** Declarar todos recebidos (recepção aberta e há pacotes activos) e reabrir (recepção encerrada). */
export function receptionActions(view: Pick<WeightOrderView, "allowedOperations" | "allPackagesReceivedAt" | "packages">) {
  const open = view.allPackagesReceivedAt === null;
  return {
    complete: open && Boolean(allowedOperation(view, "DECLARE_ALL_RECEIVED")) && activePackages(view).length > 0,
    reopen: !open && Boolean(allowedOperation(view, "REOPEN_RECEPTION")),
  };
}

// ───────────────────────────── fase 3.3: cobranças e pedidos ao balcão ─────────────────────────────
// Regras do backend (WeightChargeService / WeightChargeRequestService); o painel só mostra o que faz sentido.

/** Motivo de cancelamento (backend: mínimo 5) e nota da decisão das Finanças (backend: mínimo 10). */
export const CANCEL_REASON_MIN = 5;
export const DECISION_NOTE_MIN = 10;

/** Pacotes com pedido de dispensa à espera das Finanças (não se cobram). */
function packagesInPendingWaiver(view: Pick<WeightOrderView, "waivers">) {
  const numbers = new Set<number>();
  for (const waiver of view.waivers ?? []) {
    if (waiver.status !== "PENDING") continue;
    for (const no of waiver.packageNos) if (no !== null) numbers.add(no);
  }
  return numbers;
}

/** Pacotes que podem entrar numa cobrança agora: activos, por cobrar, por levantar e sem dispensa pendente. */
export function chargeablePackages(view: Pick<WeightOrderView, "packages" | "waivers">) {
  const waiting = packagesInPendingWaiver(view);
  return activePackages(view).filter(
    (pkg) => pkg.billingStatus === "UNBILLED" && pkg.pickupStatus === "AWAITING_PICKUP" && !waiting.has(pkg.packageNo),
  );
}

/** Acerto da taxa mínima ainda por cobrar (só quem vê os valores o sabe; os outros recebem 0). */
export function topUpDue(view: Pick<WeightOrderView, "minimum">) {
  const value = Number(view.minimum?.topUpDueMzn ?? 0);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Ids escolhidos nos campos "pkg_<id>" do diálogo, por ordem crescente. */
export function selectedPackageIds(values: Record<string, string>) {
  return Object.entries(values)
    .filter(([name, value]) => /^pkg_\d{1,18}$/.test(name) && value === "true")
    .map(([name]) => Number(name.slice(4)))
    .sort((a, b) => a - b);
}

/** Cobranças por pedido aberto de cancelamento à espera das Finanças. */
function pendingCancelRequests(view: Pick<WeightOrderView, "requests">) {
  return new Set(
    (view.requests ?? [])
      .filter((request) => request.kind === "CANCEL_CHARGE" && request.status === "PENDING_FINANCE" && request.targetChargeId !== null)
      .map((request) => request.targetChargeId as number),
  );
}

/**
 * Botões da secção «Cobranças»:
 * - criar (Finanças) e registar pedido ao balcão: há pacotes que se podem cobrar ou acerto do mínimo em falta;
 * - por cobrança: cancelar (Finanças, só por pagar e sem pedido de cancelamento pendente) e pedir o cancelamento ao
 *   balcão (por pagar ou com comprovativo em análise; o sistema decide se é automático ou vai às Finanças).
 */
export function chargeActions(
  view: Pick<WeightOrderView, "allowedOperations" | "packages" | "waivers" | "minimum" | "requests" | "orderCancelled">,
) {
  const something = !view.orderCancelled && (chargeablePackages(view).length > 0 || topUpDue(view) > 0);
  const manage = allowedOperation(view, "MANAGE_CHARGES");
  const counter = allowedOperation(view, "REGISTER_CHARGE_REQUEST");
  const pending = pendingCancelRequests(view);
  return {
    create: Boolean(manage) && something,
    createExceptional: Boolean(manage?.exceptional),
    request: Boolean(counter) && something,
    cancel: (charge: Pick<WeightChargeView, "id" | "status">) =>
      Boolean(manage) && charge.status === "AWAITING_PAYMENT" && !pending.has(charge.id),
    requestCancel: (charge: Pick<WeightChargeView, "id" | "status">) =>
      Boolean(counter) && (charge.status === "AWAITING_PAYMENT" || charge.status === "PAYMENT_SUBMITTED") && !pending.has(charge.id),
  };
}

/** Aprovar ou recusar um pedido de cancelamento: Finanças (ou SUPER_ADMIN) e pedido à espera delas. */
export function canDecideRequest(view: Pick<WeightOrderView, "allowedOperations">, request: Pick<WeightRequestView, "kind" | "status">) {
  return Boolean(allowedOperation(view, "MANAGE_CHARGES")) && request.kind === "CANCEL_CHARGE" && request.status === "PENDING_FINANCE";
}

/** Mensagem para o resultado de um pedido registado ao balcão (o sistema pode recusar: não é um erro). */
export function requestOutcomeMessage(result: Pick<WeightRequestResult, "kind" | "status" | "outcomeNote" | "charge">) {
  const create = result.kind === "CREATE_CHARGE";
  if (result.status === "REJECTED") {
    return `Pedido recusado pelo sistema: ${result.outcomeNote ?? "sem motivo indicado"}`;
  }
  if (result.status === "PENDING_FINANCE") {
    return "Pedido de cancelamento registado: fica à espera da decisão das Finanças.";
  }
  if (create) {
    return result.charge ? `Pedido registado: cobrança ${result.charge.chargeNo} criada pelo sistema.` : "Pedido registado.";
  }
  return "Pedido registado: cobrança cancelada automaticamente.";
}

// ───────────────────────────── fase 3.4: pagamentos, dinheiro do estafeta e faltas ─────────────────────────────
// Regras do backend (WeightChargePaymentService / WeightCourierShortfallService); o painel só mostra o que faz sentido
// e o backend volta a verificar tudo (cargo, separação de funções, estado, valor exacto).

/** Motivo da rejeição (backend: mínimo 5); anulação, dinheiro do estafeta e resolução de faltas (mínimo 10). */
export const REJECT_NOTE_MIN = 5;
export const VOID_REASON_MIN = 10;
export const COURIER_NOTE_MIN = 10;
export const SHORTFALL_NOTE_MIN = 10;

/** Cargos que vêem o dinheiro da equipa (TEAM_CASH no backend): só para decidir se a lista aparece. */
export const WEIGHT_TEAM_CASH_ROLES = ["FINANCE_MANAGER", "DELIVERY_MANAGER", "ADMIN", "SUPER_ADMIN"] as const;

/** Encomendas em entrega (o dinheiro do estafeta só se regista aqui; o backend confirma). */
const IN_DELIVERY = new Set(["OUT_FOR_DELIVERY", "AWAITING_DELIVERY_PAYMENT"]);

/** Confirmar transferência (Finanças) — JSON {receivedAmountMzn, note}. */
export function weightConfirmPaymentPath(paymentId: string | number) {
  return `${WEIGHT_API}/payments/${idOrThrow(paymentId)}/confirm`;
}

/** Rejeitar transferência (Finanças) — JSON {note}. */
export function weightRejectPaymentPath(paymentId: string | number) {
  return `${WEIGHT_API}/payments/${idOrThrow(paymentId)}/reject`;
}

/** Anular pagamento confirmado por engano (Finanças) — JSON {reason}. */
export function weightVoidPaymentPath(paymentId: string | number) {
  return `${WEIGHT_API}/payments/${idOrThrow(paymentId)}/void`;
}

/** Pagamento ao balcão (Finanças) — JSON {amountMzn, reference, note}. */
export function weightCounterPaymentPath(chargeId: string | number) {
  return `${WEIGHT_API}/charges/${idOrThrow(chargeId)}/counter-payments`;
}

/** Dinheiro recebido pelo estafeta (excepção, com motivo) — JSON {amountMzn, note}. */
export function weightCourierPaymentPath(chargeId: string | number) {
  return `${WEIGHT_API}/charges/${idOrThrow(chargeId)}/courier-payments`;
}

/** Lista das faltas do estafeta: por resolver (omissão) ou todas. */
export function weightShortfallsPath(scope: "OPEN" | "ALL" = "OPEN") {
  return `${WEIGHT_API}/courier-shortfalls${scope === "ALL" ? "/all" : ""}`;
}

/** Resolver uma falta do estafeta (Finanças) — JSON {note}. */
export function weightResolveShortfallPath(shortfallId: string | number) {
  return `${WEIGHT_API}/courier-shortfalls/${idOrThrow(shortfallId)}/resolve`;
}

export type WeightPaymentResult = {
  paymentId: number;
  chargeId: number;
  method: WeightPaymentMethod;
  status: WeightPaymentStatus;
};

export type WeightShortfallResult = { shortfallId: number; status: CourierShortfallStatus };

/**
 * Botões de um pagamento:
 * - confirmar/rejeitar: transferência em análise e o cargo revê transferências;
 * - anular: confirmado, recibo ainda por reconciliar e fora de uma transferência do estafeta (decisão 10).
 */
export function paymentActions(
  view: Pick<WeightOrderView, "allowedOperations">,
  payment: Pick<WeightPaymentView, "method" | "status" | "receiptStatus" | "inCourierHandover">,
) {
  const review = Boolean(allowedOperation(view, "REVIEW_TRANSFER"));
  const pendingTransfer = payment.method === "BANK_TRANSFER" && payment.status === "SUBMITTED";
  return {
    confirm: review && pendingTransfer,
    reject: review && pendingTransfer,
    void:
      Boolean(allowedOperation(view, "VOID_WEIGHT_PAYMENT")) &&
      payment.status === "CONFIRMED" &&
      payment.receiptStatus === "PENDING_RECONCILIATION" &&
      payment.inCourierHandover !== true,
  };
}

/** Pagamento ao balcão: Finanças e cobrança por pagar. */
export function canRecordCounterPayment(
  view: Pick<WeightOrderView, "allowedOperations" | "orderCancelled">,
  charge: Pick<WeightChargeView, "status">,
) {
  return !view.orderCancelled && Boolean(allowedOperation(view, "RECORD_COUNTER_PAYMENT")) && charge.status === "AWAITING_PAYMENT";
}

/** Cobranças a receber na porta: só com a encomenda em entrega (quando o estado é visível) e o cargo pode. */
export function courierDueCharges(view: Pick<WeightOrderView, "allowedOperations" | "chargesDueOnDelivery" | "delivery">) {
  if (!allowedOperation(view, "RECORD_COURIER_PAYMENT")) return [];
  const status = view.delivery?.orderStatus ?? null;
  if (status !== null && !IN_DELIVERY.has(status)) return [];
  return view.chargesDueOnDelivery ?? [];
}

/** Valor recebido tem de ser exactamente o da cobrança (decisão 11). Devolve a mensagem de erro ou null. */
export function exactAmountError(raw: string, expected: Money) {
  const parsed = parseMoneyInput(raw);
  if (parsed === null) return MONEY_INPUT_ERROR;
  const want = toNumber(expected);
  if (want === null || Math.round(Number(parsed) * 100) !== Math.round(want * 100)) {
    // Mesmo formato do resto do painel (formatMoney): 850,00 MZN.
    const label =
      want === null
        ? "o valor da cobrança"
        : new Intl.NumberFormat("pt-PT", { style: "currency", currency: "MZN", maximumFractionDigits: 2 }).format(want);
    return `O valor tem de ser exactamente ${label}. Um valor diferente não é aceite.`;
  }
  return null;
}

/** Resolver uma falta: Finanças e falta por resolver. */
export function canResolveShortfall(
  view: Pick<WeightOrderView, "allowedOperations"> | null,
  shortfall: Pick<WeightShortfallView, "status">,
  roleAllows = false,
) {
  const allowed = view ? Boolean(allowedOperation(view, "RESOLVE_COURIER_SHORTFALL")) : roleAllows;
  return allowed && shortfall.status === "OPEN";
}

// ───────────────────────────── fase 3.6: dispensas de pagamento e motivo do SUPER_ADMIN ─────────────────────────────
// Regras do backend (WeightPaymentWaiverService): a operação pede (justificação ≥ 20), as Finanças decidem sempre com
// nota (≥ 10, decisão 13), quem pede nunca decide. Decisão 12: o SUPER_ADMIN indica sempre o motivo (≥ 10) quando faz
// uma operação das Finanças. O painel só ajuda a preencher; o backend volta a verificar tudo.

export const WAIVER_JUSTIFICATION_MIN = 20;
export const WAIVER_NOTE_MIN = 10;

/** Cargos que vêem as dispensas (WAIVER_STATUS no backend): decide se a fila aparece na visão geral. */
export const WEIGHT_WAIVER_READERS = ["ORDER_MANAGER", "FINANCE_MANAGER", "ADMIN", "SUPER_ADMIN"] as const;

/** Mínimo de uma nota/motivo: numa intervenção do SUPER_ADMIN nunca menos de WEIGHT_REASON_MIN (decisão 12). */
export function interventionMin(exceptional: boolean, base = 0) {
  return exceptional ? Math.max(base, WEIGHT_REASON_MIN) : base;
}

/** Pedir dispensa (operação) — JSON {packageIds, justification}. */
export function weightRequestWaiverPath(orderId: string | number) {
  return `${WEIGHT_API}/orders/${idOrThrow(orderId)}/waivers`;
}

/** Autorizar dispensa (Finanças) — JSON {note}. */
export function weightAuthorizeWaiverPath(waiverId: string | number) {
  return `${WEIGHT_API}/waivers/${idOrThrow(waiverId)}/authorize`;
}

/** Rejeitar dispensa (Finanças) — JSON {note}. */
export function weightRejectWaiverPath(waiverId: string | number) {
  return `${WEIGHT_API}/waivers/${idOrThrow(waiverId)}/reject`;
}

/** Fila das dispensas à espera de decisão (todas as encomendas). */
export const weightPendingWaiversPath = `${WEIGHT_API}/waivers/pending`;

export type WeightWaiverResult = { waiverId: number; status: WaiverStatus; packageCount: number; totalAmountMzn: Money };

export type WeightPendingWaiverView = {
  id: number;
  orderId: number;
  orderCode: string | null;
  packageNos: Array<number | null>;
  packageCount: number;
  totalAmountMzn: Money;
  justification: string | null;
  requestedBy: string | null;
  requestedAt: string | null;
};

/** Pacotes que se podem dispensar: os mesmos que se podem cobrar (por cobrar, por levantar, sem dispensa pendente). */
export function waivablePackages(view: Pick<WeightOrderView, "packages" | "waivers">) {
  return chargeablePackages(view);
}

/**
 * Botões das dispensas:
 * - pedir: a operação (ou o SUPER_ADMIN) e há pacotes que se podem dispensar;
 * - decidir: Finanças (ou SUPER_ADMIN, excepcional), pedido pendente e não foi a mesma pessoa a pedir.
 */
export function waiverActions(
  view: Pick<WeightOrderView, "allowedOperations" | "packages" | "waivers" | "orderCancelled">,
  me: string | null,
) {
  const decide = allowedOperation(view, "AUTHORIZE_PAYMENT_WAIVER");
  const mine = (me ?? "").trim().toLowerCase();
  return {
    request: !view.orderCancelled && Boolean(allowedOperation(view, "REQUEST_PAYMENT_WAIVER")) && waivablePackages(view).length > 0,
    decideExceptional: Boolean(decide?.exceptional),
    decide: (waiver: Pick<WeightWaiverView, "status" | "requestedBy">) =>
      Boolean(decide) && waiver.status === "PENDING" && (mine === "" || (waiver.requestedBy ?? "").trim().toLowerCase() !== mine),
  };
}

// ───────────────────────────── fase 3.5: correcções depois do pagamento e diferenças ─────────────────────────────
// Regras do backend (OrderPackageService.approveCorrection/rejectCorrection, WeightSettlementService.decide): as Finanças
// aprovam ou rejeitam a correcção de um pacote já pago (quem pediu nunca); a diferença líquida da encomenda é decidida
// pelas Finanças — reembolso, cobrança adicional ou absorção — e quem a causou nunca decide. Quem aprovou a correcção
// pode decidir a diferença (decisão 16); a absorção não tem limite (decisão 17). O reembolso e a cobrança adicional
// executam-se depois, por botão à parte (fase 3.8). O painel só ajuda a preencher; o backend volta a verificar tudo.

/** Rejeitar uma correcção: motivo de 5 ou mais (10 para o SUPER_ADMIN). */
export const CORRECTION_REJECT_MIN = 5;
/** Justificação da decisão de uma diferença. */
export const SETTLEMENT_NOTE_MIN = 10;

/** Quem vê a parte interna das Finanças (INTERNAL_FINANCE no backend): decide se as filas aparecem na visão geral. */
export const WEIGHT_FINANCE_QUEUE_READERS = ["FINANCE_MANAGER", "ADMIN", "SUPER_ADMIN"] as const;

/** Aprovar a correcção de peso de um pacote já pago (Finanças) — JSON {note?}. */
export function weightApproveCorrectionPath(correctionId: string | number) {
  return `${WEIGHT_API}/corrections/${idOrThrow(correctionId)}/approve`;
}

/** Rejeitar a correcção (Finanças) — JSON {note}. */
export function weightRejectCorrectionPath(correctionId: string | number) {
  return `${WEIGHT_API}/corrections/${idOrThrow(correctionId)}/reject`;
}

/** Decidir uma diferença (Finanças) — JSON {decision, note}. */
export function weightSettlementDecisionPath(reviewId: string | number) {
  return `${WEIGHT_API}/settlement-reviews/${idOrThrow(reviewId)}/decision`;
}

/** Filas das Finanças (todas as encomendas). */
export const weightPendingCorrectionsPath = `${WEIGHT_API}/corrections/pending`;
export const weightPendingReviewsPath = `${WEIGHT_API}/settlement-reviews/pending`;

export type WeightCorrectionReviewResult = { correctionId: number; packageId: number; status: WeightCorrectionStatus };
export type WeightSettlementResult = {
  reviewId: number;
  status: SettlementReviewStatus;
  decision: SettlementDecision | null;
  differenceMzn: Money;
};

export type WeightPendingCorrectionView = {
  id: number;
  orderId: number;
  orderCode: string | null;
  packageNo: number | null;
  oldWeightKg: Money;
  newWeightKg: Money;
  differenceMzn: Money;
  reason: string | null;
  requestedBy: string | null;
  requestedAt: string | null;
};

export type WeightPendingReviewView = {
  id: number;
  orderId: number;
  orderCode: string | null;
  differenceMzn: Money;
  triggerReason: string | null;
  triggeredBy: string | null;
  createdAt: string | null;
};

/** Texto das escolhas da diferença, como aparecem na janela e na auditoria. */
export const SETTLEMENT_CHOICE_LABELS: Record<SettlementDecision, string> = {
  EXTRA_CHARGE: "Cobrar a diferença ao cliente",
  REFUND: "Devolver a diferença ao cliente",
  ABSORB: "A ShopeeMz assume a diferença",
};

/**
 * Escolhas válidas para uma diferença (o backend recusa as outras): o cliente pagou a menos (positivo) → cobrar ou
 * absorver; pagou a mais (negativo) → devolver ou absorver.
 */
export function settlementChoices(differenceMzn: Money, orderCancelled = false): SettlementDecision[] {
  const direction = signedDifference(differenceMzn);
  // Fase 3.12: numa encomenda cancelada já não se cobra mais nada ao cliente.
  if (direction === "positive") return orderCancelled ? ["ABSORB"] : ["EXTRA_CHARGE", "ABSORB"];
  if (direction === "negative") return ["REFUND", "ABSORB"];
  return ["ABSORB"];
}

function samePerson(a: string | null | undefined, me: string | null) {
  const mine = (me ?? "").trim().toLowerCase();
  return mine !== "" && (a ?? "").trim().toLowerCase() === mine;
}

/**
 * Botões da parte interna das Finanças:
 * - tratar correcção: Finanças (ou SUPER_ADMIN, excepcional), correcção pendente e não foi a mesma pessoa a pedir;
 * - decidir diferença: Finanças (ou SUPER_ADMIN, excepcional), revisão pendente e não foi a mesma pessoa a causar.
 */
export function financeReviewActions(view: Pick<WeightOrderView, "allowedOperations">, me: string | null) {
  const correction = allowedOperation(view, "REVIEW_WEIGHT_CORRECTION");
  const settlement = allowedOperation(view, "DECIDE_SETTLEMENT");
  return {
    correctionExceptional: Boolean(correction?.exceptional),
    settlementExceptional: Boolean(settlement?.exceptional),
    reviewCorrection: (item: Pick<WeightCorrectionView, "status" | "requestedBy">) =>
      Boolean(correction) && item.status === "PENDING_APPROVAL" && !samePerson(item.requestedBy, me),
    decideReview: (item: Pick<WeightReviewView, "status" | "triggeredBy">) =>
      Boolean(settlement) && item.status === "PENDING" && !samePerson(item.triggeredBy, me),
  };
}

// ───────────────────────────── fase 3.8: executar as diferenças decididas ─────────────────────────────
// Regras do backend (WeightSettlementExecutionService, decisões 19–22): botão à parte, uma só execução por decisão.
// Reembolso: só do que entrou e foi reconciliado; aprova OUTRA pessoa das Finanças (sem auto-aprovação, sem ADMIN; o
// SUPER_ADMIN com motivo) na ficha financeira. Cobrança adicional: cobrança por peso normal com a diferença; enquanto
// não estiver paga, os pacotes no armazém não são levantados nem entregues. Reembolso rejeitado/anulado ou cobrança
// adicional cancelada desfaz a decisão e a diferença volta a «por decidir».

/** Criar o reembolso de uma diferença decidida como reembolso — JSON {note?}. */
export function weightSettlementRefundPath(reviewId: string | number) {
  return `${WEIGHT_API}/settlement-reviews/${idOrThrow(reviewId)}/refund`;
}

/** Criar a cobrança adicional de uma diferença decidida como cobrança adicional — JSON {note?}. */
export function weightSettlementExtraChargePath(reviewId: string | number) {
  return `${WEIGHT_API}/settlement-reviews/${idOrThrow(reviewId)}/extra-charge`;
}

export type WeightExecutionResult = {
  reviewId: number;
  kind: WeightExecutionKind;
  id: number;
  number: number | null;
  status: string;
  amountMzn: Money;
};

/** Execução que ainda conta (no máximo uma, garantido pelo backend). */
export function activeExecution(review: Pick<WeightReviewView, "executions">): WeightExecutionView | null {
  return (review.executions ?? []).find((execution) => execution.active) ?? null;
}

/** Tipo de execução que a decisão pede (null para a absorção ou sem decisão). */
export function executionKindFor(decision: SettlementDecision | null): WeightExecutionKind | null {
  if (decision === "REFUND") return "REFUND";
  if (decision === "EXTRA_CHARGE") return "EXTRA_CHARGE";
  return null;
}

/** Decidida como reembolso ou cobrança adicional e ainda sem execução activa: aparece «por executar». */
export function awaitingExecution(review: Pick<WeightReviewView, "status" | "decision" | "executions">) {
  return review.status === "DECIDED" && executionKindFor(review.decision) !== null && activeExecution(review) === null;
}

/** Estado de uma execução, com a etiqueta do grupo certo (reembolso ou cobrança). */
export function executionStatus(execution: Pick<WeightExecutionView, "kind" | "status">): Meta {
  return weightStatus(execution.kind === "EXTRA_CHARGE" ? "charge" : "refund", execution.status);
}

/** Botão «Criar reembolso» / «Criar cobrança adicional»: Finanças (ou SUPER_ADMIN, excepcional), uma só vez. */
export function settlementExecutionActions(view: Pick<WeightOrderView, "allowedOperations" | "orderCancelled">) {
  const execute = allowedOperation(view, "EXECUTE_SETTLEMENT");
  return {
    exceptional: Boolean(execute?.exceptional),
    execute: (review: Pick<WeightReviewView, "status" | "decision" | "executions">) =>
      Boolean(execute) && awaitingExecution(review) && !(view.orderCancelled && review.decision === "EXTRA_CHARGE"),
  };
}

// ───────────────────────────── fase 3.7: levantamento no balcão e código novo ─────────────────────────────
// Regras do backend (PackagePickupService): no balcão, sempre nome + código; se quem levanta não é o cliente, também o
// nº do documento (BI ou outro: 5 a 30 letras e algarismos; espaços, pontos e traços são limpos). Só saem pacotes
// pagos ou dispensados, e nenhum com uma cobrança adicional por pagar. O código novo (Apoio ao Cliente, com motivo)
// anula o antigo; quem o gera não o vê. A entrega ao domicílio é marcada pela confirmação do estafeta (não aqui).

export const PICKUP_KIND_LABELS: Record<PackagePickupKind, string> = {
  COUNTER: "Balcão",
  HOME_DELIVERY: "Domicílio",
};

/** Nome de quem levanta: pelo menos 3 caracteres. */
export const PICKUP_NAME_MIN = 3;
/** Motivo do código novo (Apoio ao Cliente). */
export const REGENERATE_REASON_MIN = 10;

/** Levantamento no balcão (operação) — JSON {packageIds, recipientName, pickupCode, notCustomer, document}. */
export function weightPickupPath(orderId: string | number) {
  return `${WEIGHT_API}/orders/${idOrThrow(orderId)}/pickups`;
}

/** Código de levantamento novo (Apoio ao Cliente) — JSON {reason}. */
export function weightRegeneratePickupCodePath(orderId: string | number) {
  return `${WEIGHT_API}/orders/${idOrThrow(orderId)}/pickup-code/regenerate`;
}

export type WeightPickupResult = { pickupId: number; kind: PackagePickupKind; packageCount: number; exceptional: boolean };
export type WeightPickupCodeRegenerated = { orderId: number; regenerated: boolean };

/** Pacotes que podem sair no balcão: o backend marca-os como prontos (activos, por levantar, pagos ou dispensados). */
export function pickablePackages(view: Pick<WeightOrderView, "packages">) {
  return (view.packages ?? []).filter((pkg) => pkg.readyForPickup === true && pkg.pickupStatus === "AWAITING_PICKUP");
}

/** Nº do documento como o backend o guarda: sem espaços, pontos, traços nem barras; maiúsculas. */
export function normalizePickupDocument(value: string | null | undefined) {
  return String(value ?? "").replace(/[\s./-]/g, "").toUpperCase();
}

/** Erro do nº do documento (ou null): 5 a 30 letras e algarismos depois de limpo. */
export function pickupDocumentError(value: string | null | undefined) {
  return /^[A-Z0-9]{5,30}$/.test(normalizePickupDocument(value))
    ? null
    : "Indique o número do documento (BI ou outro) de quem levanta: 5 a 30 letras e algarismos.";
}

/** Código como o cliente o mostra: 8 caracteres, sem espaços, maiúsculas (o backend confere). */
export function normalizePickupCode(value: string | null | undefined) {
  return String(value ?? "").replace(/\s/g, "").toUpperCase();
}

/**
 * Pedido do levantamento no balcão a partir dos campos do diálogo ("pkg_<id>", "recipient", "code", "notCustomer",
 * "document"): valida como o backend e devolve o corpo JSON, ou o erro a mostrar no próprio diálogo.
 */
export function pickupRequest(values: Record<string, string>):
  | { error: string }
  | { body: { packageIds: number[]; recipientName: string; pickupCode: string; notCustomer: boolean; document: string | null } } {
  const packageIds = selectedPackageIds(values);
  if (packageIds.length === 0) return { error: "Escolha pelo menos um pacote." };
  const recipientName = String(values.recipient ?? "").trim();
  if (recipientName.length < PICKUP_NAME_MIN) {
    return { error: `Indique o nome de quem levanta (mínimo ${PICKUP_NAME_MIN} caracteres).` };
  }
  const code = normalizePickupCode(values.code);
  if (!code) return { error: "Indique o código de levantamento." };
  const notCustomer = values.notCustomer === "true";
  if (notCustomer) {
    const documentError = pickupDocumentError(values.document);
    if (documentError) return { error: documentError };
  }
  return {
    body: { packageIds, recipientName, pickupCode: code, notCustomer, document: notCustomer ? normalizePickupDocument(values.document) : null },
  };
}

/** Texto do tipo de levantamento para a lista (o backend antigo não envia o tipo: balcão). */
export function pickupKindLabel(pickup: Pick<WeightPickupView, "kind" | "courierName">) {
  if (pickup.kind === "HOME_DELIVERY") {
    return pickup.courierName ? `Domicílio · estafeta ${pickup.courierName}` : "Domicílio";
  }
  return "Balcão";
}

/**
 * Botões dos levantamentos:
 * - entregar no balcão: quem tem HAND_OVER_PACKAGES e há pacotes prontos;
 * - código novo: quem tem REGENERATE_PICKUP_CODE (Apoio ao Cliente) e a encomenda já tem pacotes.
 */
export function pickupActions(view: Pick<WeightOrderView, "allowedOperations" | "packages" | "pickupBlockedByRefund">) {
  return {
    handOver: !view.pickupBlockedByRefund && Boolean(allowedOperation(view, "HAND_OVER_PACKAGES")) && pickablePackages(view).length > 0,
    regenerate: Boolean(allowedOperation(view, "REGENERATE_PICKUP_CODE")) && (view.packages ?? []).length > 0,
  };
}

// ───────────────────────────── fase 3.10: mensagens ao cliente e lembretes ─────────────────────────────
// Interruptor próprio (começa desligado) e dias dos lembretes depois de criada a cobrança (decisão E: 3 e 7 por
// omissão). Só o SUPER_ADMIN lê e altera, sempre com motivo (≥ 10); o backend valida tudo outra vez e guarda o histórico.

export const WEIGHT_NOTIFICATIONS_API = "/api/super-admin/weight-billing/notifications";

export type WeightNotificationSettingsView = { enabled: boolean; reminderDays: number[] };

/** Regras do backend: 1 a 5 dias, cada um de 1 a 90, por ordem crescente e sem repetições. */
export const WEIGHT_REMINDER_DAYS_MAX = 5;
export const WEIGHT_REMINDER_DAY_LIMIT = 90;

/** Texto dos dias para o campo («3, 7»). */
export function formatReminderDays(days: readonly number[] | null | undefined) {
  return (days ?? []).join(", ");
}

/**
 * Lê «3, 7» (vírgulas, espaços ou ponto e vírgula). Devolve os dias ou a mensagem de erro; não reordena nem remove
 * repetidos, para não guardar algo diferente do que a pessoa escreveu.
 */
export function parseReminderDays(input: string): { days: number[] } | { error: string } {
  const parts = input.split(/[\s,;]+/).filter(Boolean);
  if (parts.length === 0) return { error: "Indique pelo menos um dia (ex.: 3, 7)." };
  if (parts.length > WEIGHT_REMINDER_DAYS_MAX) return { error: `No máximo ${WEIGHT_REMINDER_DAYS_MAX} lembretes.` };
  const days: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return { error: "Use só números inteiros de dias, separados por vírgulas." };
    const day = Number(part);
    if (day < 1 || day > WEIGHT_REMINDER_DAY_LIMIT) return { error: `Cada dia tem de estar entre 1 e ${WEIGHT_REMINDER_DAY_LIMIT}.` };
    if (days.length > 0 && day <= days[days.length - 1]) return { error: "Escreva os dias por ordem crescente e sem repetir." };
    days.push(day);
  }
  return { days };
}

/** Frase curta dos lembretes («3 e 7 dias»). */
export function describeReminderDays(days: readonly number[]) {
  if (days.length === 0) return "sem lembretes";
  if (days.length === 1) return `${days[0]} dia${days[0] === 1 ? "" : "s"}`;
  return `${days.slice(0, -1).join(", ")} e ${days[days.length - 1]} dias`;
}

// ───────────────────────────── fase 3.12: interruptor e encomendas canceladas ─────────────────────────────

/** Interruptor da cobrança por peso para encomendas externas novas (decisão D): só SUPER_ADMIN, com motivo. */
export const WEIGHT_SWITCH_API = "/api/super-admin/weight-billing/switch";

export type WeightSwitchView = {
  enabled: boolean;
  currentRatePerKg: Money;
  currentRateTiers?: { upToKg: number | string | null; ratePerKg: Money }[] | null;
  lastChange: { changedBy: string | null; changedAt: string | null; reason: string | null } | null;
};

/** Só se liga com uma tarifa em vigor (o backend recusa com WEIGHT_RATE_MISSING). */
export function canSwitchOn(view: Pick<WeightSwitchView, "currentRatePerKg">) {
  const rate = toNumber(view.currentRatePerKg);
  return rate !== null && rate > 0;
}

/** Pedir a devolução do peso pago numa encomenda cancelada (decisão C) — JSON {amountMzn, reason}. */
export function weightCancellationRefundPath(orderId: string | number) {
  return `${WEIGHT_API}/orders/${idOrThrow(orderId)}/cancellation-refunds`;
}

export type WeightCancellationRefundResult = { refundId: number; refundNo: number; status: string; amountMzn: Money };

/** Motivo da devolução (fica na auditoria e no reembolso). */
export const CANCELLATION_REFUND_REASON_MIN = 10;

/**
 * Devolução do peso numa encomenda cancelada: Finanças (ou SUPER_ADMIN, excepcional), há dinheiro reconciliado por
 * devolver e nenhuma devolução em curso (o backend só aceita uma de cada vez).
 */
export function cancellationRefundActions(view: Pick<WeightOrderView, "allowedOperations" | "orderCancelled" | "cancellationRefund">) {
  const operation = allowedOperation(view, "REQUEST_CANCELLATION_REFUND");
  const refund = view.cancellationRefund;
  const available = toNumber(refund?.availableMzn ?? null) ?? 0;
  const inProgress = (refund?.refunds ?? []).some((item) => item.active && item.status !== "PAID");
  return {
    exceptional: Boolean(operation?.exceptional),
    inProgress,
    request: Boolean(operation) && Boolean(view.orderCancelled) && available > 0 && !inProgress,
  };
}

/** Valor escrito a devolver: válido e até ao disponível (parcial ou total). Comparação em cêntimos. */
export function parseRefundAmount(raw: string, available: Money): { amount: string } | { error: string } {
  const amount = parseMoneyInput(raw);
  if (!amount) return { error: MONEY_INPUT_ERROR };
  const max = toNumber(available) ?? 0;
  if (Math.round(Number(amount) * 100) > Math.round(max * 100)) return { error: "O valor é maior do que o que ainda se pode devolver." };
  return { amount };
}

// ───────────────────────────── fase 3.11: filas da equipa (só leitura) ─────────────────────────────

/** Quem vê o estado das cobranças (CHARGE_STATUS no backend): decide se a lista das cobranças paradas aparece. */
export const WEIGHT_OVERDUE_READERS = ["FINANCE_MANAGER", "ORDER_MANAGER", "CUSTOMER_SUPPORT", "ADMIN", "SUPER_ADMIN"] as const;

/** Encomendas por peso em curso e o passo em falta em cada uma (mesmos cargos das cobranças paradas). */
export const weightOpenOrdersPath = `${WEIGHT_API}/open-orders`;

export type WeightOpenStage = "ON_THE_WAY" | "TO_WEIGH" | "TO_NOTIFY" | "WAITING_CUSTOMER" | "CUSTOMER_CHOSE";
export type WeightOpenOrderView = {
  orderId: number;
  orderCode: string | null;
  status: string;
  stage: WeightOpenStage;
  orderedAt: string | null;
};

export const WEIGHT_OPEN_STAGES: Record<WeightOpenStage, { label: string; hint: string; action: string; ours: boolean }> = {
  TO_WEIGH: { label: "Por pesar", hint: "Pese cada pacote e declare que chegaram todos.", action: "Pesar agora", ours: true },
  TO_NOTIFY: { label: "Cliente por avisar", hint: "Já está pesada: avise o cliente do peso e do valor.", action: "Avisar cliente", ours: true },
  CUSTOMER_CHOSE: { label: "Cliente já escolheu", hint: "Confirme o pagamento do peso e avance a encomenda.", action: "Abrir encomenda", ours: false },
  WAITING_CUSTOMER: { label: "À espera do cliente", hint: "O cliente ainda não escolheu entrega ou levantamento.", action: "Abrir encomenda", ours: false },
  ON_THE_WAY: { label: "A caminho", hint: "Ainda não chegou à sede.", action: "Abrir encomenda", ours: false },
};

/** Quantas precisam já da equipa (contador do menu): por pesar ou com o cliente por avisar. */
export function weightOrdersNeedingTeam(orders: readonly Pick<WeightOpenOrderView, "stage">[]) {
  return orders.filter((order) => WEIGHT_OPEN_STAGES[order.stage]?.ours).length;
}

/** Cobranças por pagar há mais de 7 dias (todas as encomendas não canceladas). */
export const weightOverdueChargesPath = `${WEIGHT_API}/charges/overdue`;
/** Comprovativos de transferência por validar (todas as encomendas). */
export const weightPendingPaymentsPath = `${WEIGHT_API}/payments/pending`;

/** Máximo de linhas que o backend devolve em cada fila (as mais antigas primeiro). */
export const WEIGHT_QUEUE_LIMIT = 200;

export type WeightOverdueChargeView = {
  id: number;
  orderId: number;
  orderCode: string | null;
  chargeNo: number | null;
  /** null para quem não vê valores (ORDER_MANAGER). */
  totalAmountMzn: Money | null;
  createdAt: string | null;
  waitingDays: number;
  remindersSent: number | null;
};

export type WeightPendingPaymentView = {
  id: number;
  orderId: number;
  orderCode: string | null;
  chargeNo: number | null;
  expectedAmountMzn: Money;
  declaredAmountMzn: Money;
  submittedAt: string | null;
  waitingDays: number;
};

/** Tempo de espera em dias completos. */
export function waitingLabel(days: number) {
  if (days <= 0) return "há menos de 1 dia";
  return days === 1 ? "há 1 dia" : `há ${days} dias`;
}

export function remindersLabel(count: number | null | undefined) {
  if (!count) return "sem lembretes enviados";
  return count === 1 ? "1 lembrete enviado" : `${count} lembretes enviados`;
}

// --- Escalões da tarifa por kg ---
// Tarifa por kg com escalões de peso. Cada pacote paga todo o seu peso ao preço do escalão em que cai; o limite pertence
// ao escalão de baixo ("até 5 kg" inclui os 5 kg). O último escalão nunca tem limite.

export const MAX_WEIGHT_TIERS = 10;

/** Como vem do backend; um preço único é um só escalão sem limite. */
export type WeightTier = { upToKg: number | string | null; ratePerKg: number | string | null };

/** Uma linha do formulário, tal como foi escrita. `upToKg` do último escalão é ignorado. */
export type TierRow = { upToKg: string; ratePerKg: string };

const kgText = (value: number | string) =>
  `${new Intl.NumberFormat("pt-PT", { maximumFractionDigits: 3, useGrouping: false }).format(Number(value))} kg`;

/** "Até 5 kg", "Mais de 5 até 10 kg", "Acima de 10 kg" ou "Qualquer peso". */
export function tierRangeLabel(tiers: readonly { upToKg: number | string | null }[], index: number) {
  const from = index > 0 ? tiers[index - 1].upToKg : null;
  const to = index < tiers.length - 1 ? tiers[index].upToKg : null;
  const has = (value: number | string | null): value is number | string => value !== null && value !== "";
  if (has(from) && has(to)) return `Mais de ${kgText(from).replace(" kg", "")} até ${kgText(to)}`;
  if (has(to)) return `Até ${kgText(to)}`;
  if (has(from)) return `Acima de ${kgText(from)}`;
  return tiers.length === 1 ? "Qualquer peso" : "Sem limite de peso";
}

export function rateTiers(rate: { tiers?: WeightTier[] | null; ratePerKg: number | string | null }): WeightTier[] {
  return rate.tiers?.length ? rate.tiers : [{ upToKg: null, ratePerKg: rate.ratePerKg }];
}

/** Decimal exacto → inteiro com `scale` casas (ex.: 1.25 kg, 3 → 1250n). Null se tiver mais casas ou não for número. */
function scaledInteger(value: number | string | null | undefined, scale: number) {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(String(value ?? "").trim());
  if (!match) return null;
  const decimals = (match[2] ?? "").replace(/0+$/, "");
  return decimals.length > scale ? null : BigInt(match[1] + decimals.padEnd(scale, "0"));
}

/**
 * Previsão do valor de um pacote, com a regra do backend (WeightRateTier.rateFor e WeightMath.packageAmount): todo o peso
 * paga o preço do primeiro escalão em que cabe (limite incluído) e só o dinheiro arredonda, ao centavo, meio para cima.
 */
export function estimatePackageAmount(rate: { tiers?: WeightTier[] | null; ratePerKg: number | string | null }, weightKg: string) {
  const grams = scaledInteger(weightKg, 3);
  if (!grams) return null;
  const tiers = rateTiers(rate);
  const tierIndex = tiers.findIndex((tier) => {
    if (tier.upToKg === null || tier.upToKg === "") return true;
    const limit = scaledInteger(tier.upToKg, 3);
    return limit !== null && grams <= limit;
  });
  const cents = tierIndex < 0 ? null : scaledInteger(tiers[tierIndex].ratePerKg, 2);
  if (cents === null) return null;
  const digits = ((grams * cents + BigInt(500)) / BigInt(1000)).toString().padStart(3, "0");
  return { tierIndex, ratePerKg: tiers[tierIndex].ratePerKg, amountMzn: `${digits.slice(0, -2)}.${digits.slice(-2)}` };
}

const inputText = (value: number | string | null) => (value === null || value === "" ? "" : String(Number(value)).replace(".", ","));

/** Começa com a tabela em vigor, para se editar; sem tarifa, três linhas vazias. */
export function initialTierRows(tiers: WeightTier[] | null | undefined): TierRow[] {
  if (!tiers?.length) return Array.from({ length: 3 }, () => ({ upToKg: "", ratePerKg: "" }));
  return tiers.map((tier) => ({ upToKg: inputText(tier.upToKg), ratePerKg: inputText(tier.ratePerKg) }));
}

export type ParsedTiers = { tiers: { upToKg: string | null; ratePerKg: string }[]; error: null } | { tiers: null; error: string };

export function parseTierRows(rows: readonly TierRow[]): ParsedTiers {
  const fail = (error: string): ParsedTiers => ({ tiers: null, error });
  if (rows.length === 0 || rows.length > MAX_WEIGHT_TIERS) return fail(`Indique entre 1 e ${MAX_WEIGHT_TIERS} escalões.`);
  const tiers: { upToKg: string | null; ratePerKg: string }[] = [];
  for (const [index, row] of rows.entries()) {
    const last = index === rows.length - 1;
    const upToKg = last ? null : parseWeightKgInput(row.upToKg);
    if (!last && !upToKg) return fail(`Escalão ${index + 1}: indique até quantos kg vai (ex.: 5 ou 7,5).`);
    const ratePerKg = parseMoneyInput(row.ratePerKg);
    if (!ratePerKg) return fail(`Escalão ${index + 1}: indique o preço por kg (ex.: 300,00).`);
    const previous = tiers.at(-1)?.upToKg;
    if (upToKg && previous && Number(upToKg) <= Number(previous)) {
      return fail(`Escalão ${index + 1}: o limite tem de ser maior do que ${kgText(previous)}.`);
    }
    tiers.push({ upToKg, ratePerKg });
  }
  return { tiers, error: null };
}

/** Limites em que um pacote um pouco mais pesado paga menos no total (para avisar antes de guardar). */
export function tierPriceDrops(rows: readonly TierRow[]) {
  const { tiers } = parseTierRows(rows);
  if (!tiers) return [];
  return tiers.slice(0, -1).flatMap((tier, index) => {
    const limit = Number(tier.upToKg);
    const at = limit * Number(tier.ratePerKg);
    const above = limit * Number(tiers[index + 1].ratePerKg);
    return above < at ? [{ limit: kgText(limit), at, above }] : [];
  });
}

// ───────────────────────────── fase 3.14: da pesagem à entrega ou ao levantamento ─────────────────────────────
// Chegar à sede nunca basta para avançar. O painel mostra cinco passos separados; quem decide o que falta é o backend
// (choiceProblem, noticeProblem e advanceProblem) e a escolha é sempre do cliente, na conta dele.

/** Avisar o cliente da chegada, do peso e do valor — POST sem corpo. Repetir com os mesmos valores não envia nada. */
export function weightArrivalNoticePath(orderId: string | number) {
  return `${WEIGHT_API}/orders/${idOrThrow(orderId)}/arrival-notice`;
}

/** Fechar, com motivo, uma entrega já feita que nunca foi pesada (só SUPER_ADMIN) — POST {reason}. */
export function weightCloseWithoutWeighingPath(orderId: string | number) {
  return `${WEIGHT_API}/orders/${idOrThrow(orderId)}/close-without-weighing`;
}

/** available: esta pessoa pode fechar agora; closedAt null = nunca foi fechada sem pesagem. */
export type WeightExceptionalClose = { available: boolean; closedAt: string | null; closedBy: string | null; reason: string | null };

export type WeightArrivalNoticeResult = { orderId: number; sent: boolean; notifiedAt: string | null };

export function handoverChoiceLabel(choice: HandoverChoice | null | undefined) {
  if (choice === "DELIVERY") return "Entrega ao domicílio";
  if (choice === "STORE_PICKUP") return "Levantamento na sede";
  return "Por escolher";
}

export type HandoverStepKey = "weigh" | "charge" | "notify" | "choice" | "payment" | "advance";
/** done = feito; todo = é a vez da equipa; waiting = à espera do cliente; blocked = falta um passo anterior. */
export type HandoverStepState = "done" | "todo" | "waiting" | "blocked";
export type HandoverStep = { key: HandoverStepKey; title: string; state: HandoverStepState; detail: string };

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

const BEFORE_ARRIVAL = new Set(["CREATED", "UNDER_REVIEW", "QUOTED", "APPROVED", "PENDING_PAYMENT", "PAID", "TO_PURCHASE", "PURCHASED", "ORDERED", "IN_TRANSIT"]);

/**
 * Peso e dinheiro da encomenda, para mostrar logo depois da primeira pesagem. O valor soma o que já está em cobranças com
 * o que ainda falta cobrar (pacotes e acerto do mínimo), todos calculados pelo backend. Null = o cargo não vê os valores.
 */
export function weightTotals(view: Pick<WeightOrderView, "handover" | "packages" | "charges" | "minimum" | "totalWeightKg">) {
  const cents = (value: Money) => Math.round(Number(value ?? 0) * 100);
  const packages = activePackages(view);
  const unbilled = packages.filter((pkg) => pkg.billingStatus === "UNBILLED");
  const summary = view.handover?.summary;
  const charges = view.charges?.filter((charge) => charge.status !== "CANCELLED");
  const known = Boolean(summary || charges) && packages.every((pkg) => pkg.amountMzn !== null);
  const charged = summary ? cents(summary.totalAmountMzn) : (charges ?? []).reduce((sum, charge) => sum + cents(charge.totalAmountMzn), 0);
  const toCharge = unbilled.reduce((sum, pkg) => sum + cents(pkg.amountMzn), 0) + Math.round(topUpDue(view) * 100);
  return {
    count: packages.length,
    weightKg: summary?.totalWeightKg ?? view.totalWeightKg,
    unbilledCount: unbilled.length,
    toChargeMzn: known ? toCharge / 100 : null,
    totalMzn: known ? (charged + toCharge) / 100 : null,
  };
}

/** Os seis passos, pela ordem em que acontecem. Vazio quando o cargo não os pode ver. */
export function handoverSteps(view: Pick<WeightOrderView, "handover" | "exceptionalClose" | "delivery" | "packageCount" | "orderCancelled"> & Partial<Pick<WeightOrderView, "packages" | "minimum" | "waivers" | "allPackagesReceivedAt">>): HandoverStep[] {
  const handover = view.handover;
  if (!handover || view.orderCancelled || view.exceptionalClose?.closedAt) return [];
  const status = view.delivery?.orderStatus ?? null;
  const early = status !== null && BEFORE_ARRIVAL.has(status);
  const arrived = status === "ARRIVED";
  const advanced = status !== null && !early && !arrived;
  const packages = view.packageCount ?? handover.summary?.packageCount ?? 0;
  const notice = handover.notice;
  const summary = handover.summary;

  const weigh: HandoverStep = {
    key: "weigh",
    title: packages > 0 && !handover.weighingComplete && !view.allPackagesReceivedAt ? "Fechar a pesagem" : "Pesar",
    ...(handover.weighingComplete
      ? { state: "done", detail: "Todos os pacotes estão pesados." }
      : early
        ? { state: "blocked", detail: "Começa quando a encomenda chegar à sede." }
        : {
            state: "todo",
            detail: view.allPackagesReceivedAt
              ? "Há uma correcção de peso à espera das Finanças."
              : packages > 0
              ? `${packages === 1 ? "1 pacote pesado" : `${packages} pacotes pesados`}. Já chegaram todos os desta encomenda?`
              : "Pese cada caixa ou saco (não cada peça) e fotografe a balança.",
          }),
  };
  const unbilled = activePackages({ packages: view.packages ?? null }).filter((pkg) => pkg.billingStatus === "UNBILLED");
  const chargeable = chargeablePackages({ packages: view.packages ?? null, waivers: view.waivers ?? null });
  const missingTopUp = topUpDue({ minimum: view.minimum ?? null }) > 0;
  const charge: HandoverStep = {
    key: "charge",
    title: "Criar cobrança",
    ...(advanced
      ? { state: "done", detail: "A encomenda já avançou." }
      : !handover.weighingComplete
        ? { state: "blocked", detail: "Primeiro feche a pesagem." }
        : chargeable.length > 0 || missingTopUp
          ? { state: "todo", detail: "O cliente só pode pagar e escolher a entrega depois de a cobrança existir." }
          : unbilled.length > 0
            ? { state: "blocked", detail: "Há um pedido de dispensa à espera das Finanças." }
            : { state: "done", detail: "O valor está cobrado." }),
  };
  const notify: HandoverStep = {
    key: "notify",
    title: "Avisar o cliente",
    ...(notice?.upToDate
      ? { state: "done", detail: "O cliente foi avisado com o peso e o valor actuais." }
      : advanced
        ? { state: notice ? "done" : "blocked", detail: notice ? "O cliente foi avisado." : "A encomenda avançou sem este aviso." }
        : handover.noticeProblem || !summary
          ? { state: "blocked", detail: handover.noticeProblem ?? "Só a gestão de encomendas avisa o cliente." }
          : { state: "todo", detail: notice ? "O peso ou o valor mudou depois do aviso: avise de novo." : "Confira os valores e avise o cliente." }),
  };
  const choice: HandoverStep = {
    key: "choice",
    title: "Cliente escolhe entrega ou levantamento",
    ...(handover.choice
      ? { state: "done", detail: `O cliente escolheu: ${handoverChoiceLabel(handover.choice).toLowerCase()}.` }
      : handover.choiceProblem
        ? { state: "blocked", detail: "O cliente escolhe depois de a pesagem e a cobrança estarem fechadas." }
        : { state: "waiting", detail: "À espera de que o cliente escolha entre entrega e levantamento." }),
  };
  const payment: HandoverStep = {
    key: "payment",
    title: "Pagamento do peso",
    ...(handover.paymentSettled
      ? { state: "done", detail: "O peso está pago ou dispensado." }
      : summary?.proofUnderReview
        ? { state: "todo", detail: "Há um comprovativo à espera de confirmação das Finanças." }
        : handover.weighingComplete && !handover.choiceProblem
          ? { state: "waiting", detail: "À espera do pagamento do cliente. Escolher a modalidade não conta como pagamento." }
          : { state: "blocked", detail: "Falta fechar a pesagem e a cobrança." }),
  };
  const advance: HandoverStep = {
    key: "advance",
    title: "Avançar com entrega ou levantamento",
    ...(advanced
      ? { state: "done", detail: "A encomenda já avançou." }
      : arrived && !handover.advanceProblem
        ? { state: "todo", detail: handover.choice === "STORE_PICKUP" ? "Pode ficar pronta para levantamento." : "Pode ficar pronta para entrega." }
        : { state: "blocked", detail: capitalize(handover.advanceProblem ?? "Só depois de a encomenda chegar à sede.") }),
  };
  return [weigh, charge, notify, choice, payment, advance];
}

const NOTICE_CHANNELS: Record<string, string> = { EMAIL: "Email", WHATSAPP: "WhatsApp", TELEGRAM: "Telegram", IN_APP: "Conta do cliente" };
const NOTICE_STATUS: Record<string, Meta> = {
  PENDING: { label: "Por enviar", tone: "info" },
  PROCESSING: { label: "A enviar", tone: "info" },
  SENT: { label: "Enviado", tone: "success" },
  FAILED: { label: "Falhou", tone: "danger" },
  CANCELLED: { label: "Cancelado", tone: "neutral" },
  SKIPPED: { label: "Não enviado", tone: "warning" },
  UNCERTAIN: { label: "Sem confirmação", tone: "warning" },
  REVIEW_REQUIRED: { label: "Por rever", tone: "warning" },
};

export function noticeChannelLabel(channel: string | null | undefined) {
  return channel ? NOTICE_CHANNELS[channel] ?? channel : "--";
}

export function noticeStatus(status: string | null | undefined): Meta {
  return status ? NOTICE_STATUS[status] ?? { label: status, tone: "neutral" } : { label: "--", tone: "neutral" };
}
