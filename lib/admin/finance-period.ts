// Períodos da página Finanças. O backend conta para trás a partir de hoje (não é "esta semana" nem "este mês").

export const FINANCE_PERIODS = ["week", "month", "quarter", "year"] as const;
export type FinancePeriod = (typeof FINANCE_PERIODS)[number];

const LABELS: Record<FinancePeriod, string> = {
  week: "últimos 7 dias",
  month: "último mês",
  quarter: "últimos 3 meses",
  year: "último ano",
};

/** O backend trata um período desconhecido como "month". */
export function financePeriod(period: string | null | undefined): FinancePeriod {
  return FINANCE_PERIODS.find((value) => value === period) ?? "month";
}

export function financePeriodLabel(period: string | null | undefined) {
  return LABELS[financePeriod(period)];
}

export function financePeriodTitle(period: string | null | undefined) {
  const label = financePeriodLabel(period);
  return label[0].toUpperCase() + label.slice(1);
}

/** Valores só do período escolhido (bloco `period` de GET /admin/finance/stats). */
export type FinancePeriodTotals = {
  revenue: number;
  commission: number;
  delivery: number;
  merchandise: number;
  estimatedMargin: number;
  orders: number;
  internalSales: number;
  externalSales: number;
  providerFees: number;
  providerFeePercentage: number;
  /** Devoluções de produtos já pagas; as de encomendas canceladas não entram (a encomenda já saiu da receita). */
  refunds: number;
  /** Só informação: a entrega devolvida foi cobrada à parte e não está na receita. */
  deliveryRefunds: number;
  /** Receita menos taxas e devoluções de produtos. */
  netRevenue: number;
};

/** Um backend antigo não traz o bloco: então devolve null e nada se apresenta como sendo do período. */
export function financePeriodTotals(raw: Partial<FinancePeriodTotals> | null | undefined): FinancePeriodTotals | null {
  if (!raw) return null;
  const value = (key: keyof FinancePeriodTotals) => Number(raw[key] ?? 0);
  return {
    revenue: value("revenue"),
    commission: value("commission"),
    delivery: value("delivery"),
    merchandise: value("merchandise"),
    estimatedMargin: value("estimatedMargin"),
    orders: value("orders"),
    internalSales: value("internalSales"),
    externalSales: value("externalSales"),
    providerFees: value("providerFees"),
    providerFeePercentage: value("providerFeePercentage"),
    refunds: value("refunds"),
    deliveryRefunds: value("deliveryRefunds"),
    netRevenue: value("netRevenue"),
  };
}
