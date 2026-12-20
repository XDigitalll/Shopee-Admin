// Fase 3.13 — dinheiro da cobrança por peso na página Finanças. Sempre à parte da receita das encomendas.

export const WEIGHT_FINANCE_API = "/api/admin/finance/weight";
export const WEIGHT_FINANCE_BACKEND = "/admin/finance/weight";

export type WeightFinanceMovement = {
  type: "RECEIVED" | "REFUNDED";
  id: number;
  orderId: number;
  orderNumber: string;
  method: string | null;
  amountMzn: number;
  date: string;
};

export type WeightFinanceReport = {
  /** Falso só com a cobrança desligada e sem nenhum movimento de peso: então não se mostra nada. */
  visible: boolean;
  enabled: boolean;
  receivedMzn: number;
  receivedCount: number;
  refundedMzn: number;
  refundedCount: number;
  balanceMzn: number;
  unreconciledMzn: number;
  unreconciledCount: number;
  receivableMzn: number;
  receivableCount: number;
  proofsMzn: number;
  proofsCount: number;
  refundsDueMzn: number;
  refundsDueCount: number;
  methods: { method: string | null; amountMzn: number; count: number }[];
  movements: WeightFinanceMovement[];
  movementsTotal: number;
};

const PERIOD_LABELS: Record<string, string> = {
  week: "últimos 7 dias",
  month: "último mês",
  quarter: "últimos 3 meses",
  year: "último ano",
};

/** O backend trata um período desconhecido como "month". */
export function weightPeriod(period: string | null | undefined) {
  return period && Object.hasOwn(PERIOD_LABELS, period) ? period : "month";
}

export function weightPeriodLabel(period: string | null | undefined) {
  return PERIOD_LABELS[weightPeriod(period)];
}

export function weightMethodLabel(method: string | null | undefined) {
  if (method === "BANK_TRANSFER") return "Transferência";
  if (method === "COUNTER") return "Balcão";
  if (method === "COURIER") return "Estafeta";
  return "Outro";
}

export function weightMovementLabel(type: WeightFinanceMovement["type"]) {
  return type === "REFUNDED" ? "Devolvido" : "Recebido e conferido";
}

/** Valor com sinal: o que se devolveu é saída. */
export function weightMovementAmount(movement: Pick<WeightFinanceMovement, "type" | "amountMzn">) {
  return movement.type === "REFUNDED" ? -Number(movement.amountMzn) : Number(movement.amountMzn);
}

export type WeightFinanceRow = { label: string; amount: number; count: number | null; hint: string };

/** Linhas do período escolhido (usadas no ecrã, no extracto e no CSV). */
export function weightPeriodRows(report: WeightFinanceReport): WeightFinanceRow[] {
  return [
    { label: "Recebido e conferido", amount: Number(report.receivedMzn), count: report.receivedCount, hint: "Pela data da conferência, com o valor que entrou." },
    { label: "Devolvido", amount: Number(report.refundedMzn), count: report.refundedCount, hint: "Pela data em que se pagou ao cliente." },
    { label: "Saldo do peso", amount: Number(report.balanceMzn), count: null, hint: "Conferido menos devolvido." },
  ];
}

/** Linhas da situação actual: não dependem do período. */
export function weightCurrentRows(report: WeightFinanceReport): WeightFinanceRow[] {
  return [
    { label: "Recebido, por conferir", amount: Number(report.unreconciledMzn), count: report.unreconciledCount, hint: "Já pago pelo cliente, à espera de conferência." },
    {
      label: "Por receber",
      amount: Number(report.receivableMzn),
      count: report.receivableCount,
      hint: report.proofsCount > 0 ? `Cobranças em aberto; ${report.proofsCount} com comprovativo por validar.` : "Cobranças em aberto.",
    },
    { label: "Devoluções por pagar", amount: Number(report.refundsDueMzn), count: report.refundsDueCount, hint: "Pedidas ou aprovadas, ainda não pagas." },
  ];
}
