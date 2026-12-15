// Fluxo B (etapa 2): dinheiro vivo recebido pelo estafeta.
// O dinheiro vivo e uma excepcao. O estafeta transfere tudo para a conta da empresa e o financeiro confirma.
// Ha um aviso quando ha dinheiro em mao ha mais de 24h; nada e bloqueado.

export const COURIER_CASH_ALERT_HOURS = 24;

export type CourierCashPayment = {
  paymentId: number;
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

/** Total dos pagamentos escolhidos (o backend calcula o mesmo valor a partir dos pagamentos). */
export function sumSelected(payments: CourierCashPayment[], selected: ReadonlySet<number>) {
  return payments
    .filter((payment) => selected.has(payment.paymentId))
    .reduce((total, payment) => total + Number(payment.amount || 0), 0);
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
