export type FinanceTransactionStatus = "PAID" | "PENDING" | "REVIEW" | "FAILED" | "CANCELLED" | "REFUNDED";

/** Estados do backend (PaymentStatus) fora do grupo "ainda por pagar ou confirmar". */
const GROUPS: Record<string, FinanceTransactionStatus> = {
  SUCCESS: "PAID",
  COD_COLLECTED: "PAID",
  AMOUNT_MISMATCH: "REVIEW",
  COD_AMOUNT_MISMATCH: "REVIEW",
  // Pago depois de a encomenda falhar ou ser cancelada: é preciso devolver.
  LATE_PAYMENT: "REVIEW",
  FAILED: "FAILED",
  COD_NOT_COLLECTED: "FAILED",
  CANCELLED: "CANCELLED",
  REFUNDED: "REFUNDED",
};

const LABELS: Record<FinanceTransactionStatus, string> = {
  PAID: "Pago",
  PENDING: "Pendente",
  REVIEW: "Por rever",
  FAILED: "Falhado",
  CANCELLED: "Cancelado",
  REFUNDED: "Reembolsado",
};

export function financeTransactionStatus(status: string | null | undefined): FinanceTransactionStatus {
  return status && Object.hasOwn(GROUPS, status) ? GROUPS[status] : "PENDING";
}

export function financeTransactionLabel(status: FinanceTransactionStatus) {
  return LABELS[status];
}
