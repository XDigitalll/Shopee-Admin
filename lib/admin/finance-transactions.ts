export type FinanceTransactionStatus = "PAID" | "PENDING" | "REFUNDED";

/** Estados do backend (PaymentStatus) em que o dinheiro já está confirmado. */
const CONFIRMED = new Set(["SUCCESS", "COD_COLLECTED"]);

export function financeTransactionStatus(status: string | null | undefined): FinanceTransactionStatus {
  if (status && CONFIRMED.has(status)) return "PAID";
  if (status === "REFUNDED") return "REFUNDED";
  return "PENDING";
}
