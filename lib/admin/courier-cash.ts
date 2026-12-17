// Fluxo B (etapa 2): dinheiro vivo recebido pelo estafeta.
// O dinheiro vivo e uma excepcao. O estafeta transfere tudo para a conta da empresa e o financeiro confirma.
// Ha um aviso quando ha dinheiro em mao ha mais de 24h; nada e bloqueado.

export const COURIER_CASH_ALERT_HOURS = 24;

/** Tipo de cada valor em mao, tal como o backend o classifica (pelo componente do recibo). */
export type CourierCashKind = "COD" | "DELIVERY_FEE" | "WEIGHT_CHARGE";

export type CourierCashPayment = {
  /** Pagamento COD em dinheiro (null quando e um recibo: taxa de entrega ou cobranca por peso). */
  paymentId: number | null;
  /** Recibo em dinheiro (taxa de entrega de encomenda ja paga ou cobranca por peso); null quando e COD. */
  receiptId?: number | null;
  kind?: CourierCashKind | null;
  orderId: number | null;
  orderCode: string | null;
  amount: number;
  collectedAt: string | null;
  note: string | null;
  handoverId: number | null;
};

export type CourierCashHandoverStatus = "SUBMITTED" | "CONFIRMED" | "REJECTED";

export type CourierCashHandover = {
  id: number;
  holderEmail: string;
  holderName: string | null;
  amount: number;
  paymentCount: number;
  transferReference: string;
  transferChannel: string | null;
  note: string | null;
  status: CourierCashHandoverStatus;
  submittedBy: string;
  submittedAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  payments: CourierCashPayment[];
};

export type CourierCashSummary = {
  holderEmail: string;
  holderName: string | null;
  cashInHand: number;
  cashInHandCount: number;
  pendingConfirmation: number;
  oldestCollectedAt: string | null;
  overdue: boolean;
  alertHours: number | null;
  inHand: CourierCashPayment[];
  handovers: CourierCashHandover[];
};

export const TRANSFER_CHANNEL_OPTIONS = [
  { value: "MPESA", label: "M-Pesa" },
  { value: "EMOLA", label: "e-Mola" },
  { value: "BANK_TRANSFER", label: "Banco" },
] as const;

export const HANDOVER_STATUS_LABELS: Record<CourierCashHandoverStatus, string> = {
  SUBMITTED: "Por confirmar",
  CONFIRMED: "Confirmada",
  REJECTED: "Rejeitada",
};

export function transferChannelLabel(value: string | null | undefined) {
  if (!value) return "Transferencia";
  return TRANSFER_CHANNEL_OPTIONS.find((option) => option.value === value)?.label ?? value;
}

/** Horas inteiras desde que o dinheiro foi recebido (null se a data for invalida). */
export function hoursHeld(collectedAt: string | null | undefined, now: Date = new Date()) {
  if (!collectedAt) return null;
  const time = new Date(collectedAt).getTime();
  if (Number.isNaN(time)) return null;
  return Math.max(0, Math.floor((now.getTime() - time) / 3_600_000));
}

/** Texto curto "ha 3 h" / "ha 2 dias" para o tempo com o dinheiro em mao. */
export function formatHeldFor(collectedAt: string | null | undefined, now: Date = new Date()) {
  const hours = hoursHeld(collectedAt, now);
  if (hours === null) return "";
  if (hours < 1) return "ha menos de 1 h";
  if (hours < 48) return `ha ${hours} h`;
  return `ha ${Math.floor(hours / 24)} dias`;
}

/** Chave unica de cada valor em mao: "p<id>" para pagamento COD, "r<id>" para recibo (taxa de entrega ou peso). */
export function cashItemKey(item: CourierCashPayment) {
  if (item.receiptId != null) return `r${item.receiptId}`;
  return `p${item.paymentId}`;
}

/** Taxa de entrega cobrada em dinheiro numa encomenda ja paga. So pelo tipo indicado pelo backend: um recibo nao e,
 *  por si, uma taxa de entrega. */
export function isDeliveryFeeItem(item: CourierCashPayment) {
  return item.kind === "DELIVERY_FEE";
}

/** Cobranca por peso paga em dinheiro ao estafeta. */
export function isWeightChargeItem(item: CourierCashPayment) {
  return item.kind === "WEIGHT_CHARGE";
}

/**
 * Fase 3.0: uma transferencia com dinheiro da cobranca por peso segue INTEIRA as regras do peso (so Financas; o
 * SUPER_ADMIN com motivo; nunca o detentor do dinheiro). Usado so para esconder o botao e pedir o motivo.
 */
export function handoverHasWeightCash(handover: Pick<CourierCashHandover, "payments">) {
  return (handover.payments ?? []).some(isWeightChargeItem);
}

/** Rotulo do tipo de valor (null para COD ou tipo desconhecido: nada e assumido). */
export function cashKindLabel(item: CourierCashPayment) {
  if (isDeliveryFeeItem(item)) return "Taxa de entrega (encomenda ja paga)";
  if (isWeightChargeItem(item)) return "Cobrança por peso";
  return null;
}

/** Total dos valores escolhidos (o backend calcula o mesmo valor a partir dos pagamentos e recibos). */
export function sumSelected(payments: CourierCashPayment[], selected: ReadonlySet<string>) {
  return payments
    .filter((payment) => selected.has(cashItemKey(payment)))
    .reduce((total, payment) => total + Number(payment.amount || 0), 0);
}

/** Separa a escolha em ids de pagamentos COD e ids de recibos (taxa de entrega ou peso) para o backend. */
export function splitSelection(payments: CourierCashPayment[], selected: ReadonlySet<string>) {
  const paymentIds: number[] = [];
  const receiptIds: number[] = [];
  for (const item of payments) {
    if (!selected.has(cashItemKey(item))) continue;
    if (item.receiptId != null) receiptIds.push(item.receiptId);
    else if (item.paymentId != null) paymentIds.push(item.paymentId);
  }
  return { paymentIds, receiptIds };
}

/** Motivo do dinheiro vivo guardado na nota do pagamento ("... DELIVERY_CASH_RECEIVED (excepcao): motivo"). */
export function cashReasonFromNote(note: string | null | undefined) {
  if (!note) return null;
  const marker = "DELIVERY_CASH_RECEIVED (excepcao):";
  const index = note.indexOf(marker);
  if (index < 0) return null;
  const reason = note.slice(index + marker.length).trim();
  return reason || null;
}
