"use client";

import { useState, useEffect, useCallback } from "react";

import { FINANCE_PERIODS, financePeriodLabel, financePeriodTitle, type FinancePeriod, type FinancePeriodTotals } from "@/lib/admin/finance-period";
import { financeTransactionLabel, type FinanceTransactionStatus } from "@/lib/admin/finance-transactions";
import { formatMoney } from "@/lib/admin/format";
import { adminApiFetch } from "@/lib/admin/api-client";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { ExchangeRatesPanel } from "@/components/admin/exchange-rates-panel";
import { PricingConfigPanel } from "@/components/admin/pricing-config-panel";
import { WeightFinanceSection } from "@/components/admin/weight/weight-finance-section";
import {
  ArrowUpIcon,
  BoxIcon,
  ChartIcon,
  UsersIcon,
  WalletIcon,
} from "@/components/admin/icons";

// Types

const TRANSACTIONS_PAGE_SIZE = 5;

type FinanceChartItem = {
  date: string;
  label: string;
  revenue: number;
  weight: number;
  isToday: boolean;
};

type FinanceTransaction = {
  id: string;
  orderNumber: string;
  customer: string;
  totalAmount: number;
  providerFee: number;
  paymentMethod: string;
  status: FinanceTransactionStatus;
};

type FinanceKPIs = {
  cancellationRate: number;
  cancelledOrders: number;
};

type FinancialDiscountRecord = {
  id: number;
  orderId: number;
  orderCode: string;
  customerName: string;
  customerEmail: string;
  couponCode: string | null;
  discountType: "PERCENTAGE" | "FIXED_AMOUNT" | null;
  discountAmount: number;
  subtotalBeforeDiscount: number;
  totalAfterDiscount: number;
  appliedAt: string;
  source: "COUPON" | "ADMIN_ADJUSTMENT" | "PROMOTION" | "SYSTEM";
  status: "APPLIED" | "REVERSED" | "CANCELLED_ORDER";
};

type FinancialDiscountSummary = {
  totalToday: number;
  totalMonth: number;
  totalApplied: number;
  averageDiscount: number;
  grossRevenue: number;
  netRevenue: number;
  averageDiscountRate: number;
  topCoupons: Array<{ couponCode: string; usageCount: number; totalDiscount: number }>;
};

type TopClient = {
  rank: number;
  name: string;
  orderCount: number;
  totalSpent: number;
};

type PaymentMethodStat = {
  method: string;
  percentage: number;
  amount: number;
};

type CostBreakdown = {
  shipping: number;
  customs: number;
  insurance: number;
};

type FinanceOverviewResponse = {
  period: FinancePeriodTotals | null;
  today: FinancePeriodTotals | null;
  allTime: FinancePeriodTotals | null;
  revenueGrowth: number;
  chart: FinanceChartItem[];
  transactions: FinanceTransaction[];
  kpis: FinanceKPIs;
  topClients: TopClient[];
  methods: PaymentMethodStat[];
  costBreakdown: CostBreakdown;
};

type PaymentSettingsMethod = "MPESA" | "EMOLA" | "BANK_TRANSFER" | "VISA_MANUAL";

type PaymentSettings = {
  id?: number;
  method: PaymentSettingsMethod;
  accountNumber?: string | null;
  accountHolder?: string | null;
  bankName?: string | null;
  branch?: string | null;
  active: boolean;
  priority: number;
  instructions?: string | null;
  visible: boolean;
  internalNotes?: string | null;
};

type TreasuryEntry = {
  id: string;
  label: string;
  account: string;
  kind: "WITHDRAWAL" | "EXPENSE";
  note?: string;
  amount: number;
  addedAt: string;
};

const TREASURY_STORAGE_KEY = "xdigital_finance_treasury_entries";

// Constants

const PERIOD_OPTIONS = FINANCE_PERIODS.map((value) => ({ value, label: financePeriodTitle(value) }));

const METHOD_COLORS: Record<string, string> = {
  "M-Pesa": "#639922",
  "e-Mola": "#378ADD",
  "Visa": "#534AB7",
  "Mastercard": "#854F0B",
};

const TREASURY_ACCOUNTS = [
  "Caixa principal",
  "Banco BCI",
  "Banco Millennium",
  "M-Pesa",
  "e-Mola",
];

const PAYMENT_SETTING_META: Record<
  PaymentSettingsMethod,
  { label: string; accent: string; short: string }
> = {
  MPESA: { label: "M-Pesa", accent: "#639922", short: "M" },
  EMOLA: { label: "eMola", accent: "#378ADD", short: "E" },
  BANK_TRANSFER: { label: "Banco", accent: "#854F0B", short: "B" },
  VISA_MANUAL: { label: "Cartão manual", accent: "#534AB7", short: "V" },
};

const AVATAR_COLORS = ["#E8431A", "#639922", "#378ADD", "#534AB7", "#854F0B"];

const MONTH_LABEL = (() => {
  const raw = new Intl.DateTimeFormat("pt-PT", {
    month: "long",
    year: "numeric",
  }).format(new Date());
  return raw.charAt(0).toUpperCase() + raw.slice(1);
})();

// Helpers

function DeltaChip({ value }: { value: number }) {
  const pos = value >= 0;
  return (
    <div
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
        pos
          ? "bg-[rgba(22,163,74,0.12)] text-[#15803d]"
          : "bg-[rgba(220,38,38,0.1)] text-[#dc2626]"
      }`}
    >
      <ArrowUpIcon
        className={`h-3 w-3 ${pos ? "" : "rotate-180"}`}
      />
      {Math.abs(value).toFixed(1)}%
    </div>
  );
}

function txStatusStyle(status: FinanceTransactionStatus) {
  if (status === "PAID") return "bg-[#EAF3DE] text-[#173404]";
  if (status === "PENDING" || status === "REVIEW") return "bg-[#FAEEDA] text-[#633806]";
  if (status === "CANCELLED") return "bg-[#E5E7EB] text-[#374151]";
  return "bg-[#FCEBEB] text-[#791F1F]";
}

function initials(name: string) {
  return name
    .split(" ")
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

function SectionEyebrow({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[var(--color-danger)]">
      {children}
    </p>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="mt-1 font-[family-name:var(--font-sora)] text-xl font-semibold text-[var(--color-text-primary)]">
      {children}
    </h2>
  );
}

function PulseDot() {
  return (
    <div className="h-2 w-2 animate-pulse rounded-full bg-[var(--color-danger)]" />
  );
}

// Metric Cards

function MetricCards({
  data,
  growth,
  period,
  isLoading,
}: {
  data: FinancePeriodTotals | null;
  growth: number;
  period: FinancePeriod;
  isLoading: boolean;
}) {
  if (!isLoading && !data) {
    return (
      <p className="admin-card p-5 text-sm text-[var(--color-text-secondary)]">
        Não foi possível obter os totais do período escolhido.
      </p>
    );
  }
  if (isLoading || !data) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="admin-card animate-pulse p-5">
            <div className="h-24 rounded-2xl bg-[var(--color-background-tertiary)]" />
          </div>
        ))}
      </div>
    );
  }

  const cards = [
    {
      label: "Receita das encomendas",
      value: formatMoney(data.revenue),
      delta: growth,
      helper: "Sem o peso, que é pago à parte",
      Icon: WalletIcon,
      bg: "rgba(232,67,26,0.1)",
      fg: "#E8431A",
    },
    {
      label: "Taxas PaySuite",
      value: formatMoney(data.providerFees),
      delta: null,
      helper: `${data.providerFeePercentage.toFixed(2)}% da receita das encomendas`,
      Icon: ChartIcon,
      bg: "rgba(217,119,6,0.12)",
      fg: "#D97706",
    },
    {
      label: "Devoluções de produtos",
      value: formatMoney(data.refunds),
      delta: null,
      helper:
        data.deliveryRefunds > 0
          ? `Já pagas aos clientes. À parte: ${formatMoney(data.deliveryRefunds)} de taxas de entrega.`
          : "Já pagas aos clientes. As encomendas canceladas já não contam na receita.",
      Icon: UsersIcon,
      bg: "rgba(55,138,221,0.12)",
      fg: "#378ADD",
    },
    {
      label: "Receita líquida das encomendas",
      value: formatMoney(data.netRevenue),
      delta: null,
      helper: "Receita menos taxas PaySuite e devoluções de produtos",
      Icon: WalletIcon,
      bg: "rgba(99,153,34,0.12)",
      fg: "#639922",
    },
    {
      label: "Cobrança por peso",
      value: formatMoney(data.weightBalance),
      delta: null,
      helper:
        data.weightRefunded > 0
          ? `Conferido ${formatMoney(data.weightReceived)}, devolvido ${formatMoney(data.weightRefunded)}`
          : "Já recebido e conferido",
      Icon: BoxIcon,
      bg: "rgba(83,74,183,0.12)",
      fg: "#534AB7",
    },
    {
      label: "Total recebido",
      value: formatMoney(data.totalNet),
      delta: null,
      helper: "Receita líquida das encomendas mais o peso",
      Icon: WalletIcon,
      bg: "rgba(232,67,26,0.1)",
      fg: "#E8431A",
    },
  ];

  return (
    <section className="space-y-3">
      <p className="text-sm text-[var(--color-text-secondary)]">Valores do período: {financePeriodLabel(period)}</p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((c) => (
          <article key={c.label} className="admin-card p-5">
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--color-text-secondary)]">
                {c.label}
              </p>
              <div
                className="rounded-xl p-2.5"
                style={{ background: c.bg, color: c.fg }}
              >
                <c.Icon className="h-4 w-4" />
              </div>
            </div>
            <h3 className="mt-3 font-[family-name:var(--font-sora)] text-2xl font-semibold text-[var(--color-text-primary)]">
              {c.value}
            </h3>
            <div className="mt-3">
              <p className="text-xs font-semibold text-[var(--color-text-secondary)]">{c.helper}</p>
              {c.delta === null ? null : (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-secondary)]">
                  <DeltaChip value={c.delta} /> face ao período anterior
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

// Bar Chart

/** Um valor pequeno ainda se vê; um dia sem dinheiro não tem barra. */
function barHeight(value: number, max: number) {
  return value > 0 ? `${Math.max((value / max) * 100, 4)}%` : "0%";
}

function BarChart({
  items,
  period,
  isLoading,
}: {
  items: FinanceChartItem[] | null;
  period: FinancePeriod;
  isLoading: boolean;
}) {
  const [animated, setAnimated] = useState(false);

  useEffect(() => {
    setAnimated(false);
    const t = setTimeout(() => setAnimated(true), 80);
    return () => clearTimeout(t);
  }, [items]);

  const max = Math.max(
    ...(items?.flatMap((i) => [i.revenue, i.weight]) ?? [1]),
    1,
  );
  const weekTotal = (items ?? []).reduce((s, i) => s + i.revenue + i.weight, 0);

  return (
    <section className="admin-card p-6">
      <div className="mb-5 flex items-start justify-between gap-3">
        <div>
          <SectionEyebrow>Recebido por dia</SectionEyebrow>
          <SectionTitle>{financePeriodTitle(period)}</SectionTitle>
        </div>
        {isLoading && <PulseDot />}
      </div>

      {items && items.length > 0 ? (
        <>
          <div className="flex h-[168px] items-end gap-2 rounded-[18px] bg-[var(--color-background-tertiary)] p-4">
            {items.map((item) => (
              <div
                key={item.date}
                title={`${item.label}: encomendas ${formatMoney(item.revenue)}, peso ${formatMoney(item.weight)}`}
                className="flex h-full flex-1 flex-col items-center"
              >
                <div className="flex h-full w-full flex-1 items-end gap-0.5">
                  <div
                    className="flex-1 rounded-t-[6px] transition-all duration-700 ease-out"
                    style={{
                      height: animated
                        ? barHeight(item.revenue, max)
                        : "0%",
                      background: item.isToday ? "#378ADD" : "#E8431A",
                    }}
                  />
                  <div
                    className="flex-1 rounded-t-[6px] transition-all duration-700 ease-out"
                    style={{
                      height: animated
                        ? barHeight(item.weight, max)
                        : "0%",
                      background: "#534AB7",
                      transitionDelay: "60ms",
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-2 flex gap-2">
            {items.map((item) => (
              <div
                key={item.date}
                className="flex-1 text-center text-[10px] font-medium uppercase tracking-[0.1em] text-[var(--color-text-secondary)]"
              >
                {item.label}
              </div>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-5">
            <div className="flex items-center gap-2">
              <div className="h-2.5 w-2.5 rounded-sm bg-[#E8431A]" />
              <span className="text-xs text-[var(--color-text-secondary)]">
                Encomendas
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-2.5 w-2.5 rounded-sm bg-[#534AB7]" />
              <span className="text-xs text-[var(--color-text-secondary)]">
                Peso
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-2.5 w-2.5 rounded-sm bg-[#378ADD]" />
              <span className="text-xs text-[var(--color-text-secondary)]">
                Encomendas de hoje
              </span>
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between rounded-xl border border-[var(--color-border)] bg-[var(--color-background-tertiary)] px-4 py-3">
            <span className="text-sm text-[var(--color-text-secondary)]">
              Encomendas e peso no período
            </span>
            <strong className="font-[family-name:var(--font-sora)] text-lg text-[var(--color-text-primary)]">
              {formatMoney(weekTotal)}
            </strong>
          </div>
        </>
      ) : (
        <div className="flex h-[168px] items-center justify-center rounded-[18px] bg-[var(--color-background-tertiary)]">
          <p className="text-sm text-[var(--color-text-secondary)]">
            {isLoading ? "A carregar…" : "Sem dados para este período."}
          </p>
        </div>
      )}
    </section>
  );
}

// Donut Chart

function DonutChart({
  data,
  period,
  isLoading,
}: {
  data: FinancePeriodTotals | null;
  period: FinancePeriod;
  isLoading: boolean;
}) {
  // O que entrou antes de taxas e devoluções: loja local + encomendas externas + peso. Nada se conta duas vezes.
  const total = data ? data.revenue + data.weightReceived : 0;
  const share = (value: number) => (total > 0 ? value / total : 0);

  const r = 40;
  const C = 2 * Math.PI * r;

  const slices = [
    { color: "#E8431A", label: "Encomendas externas", value: data?.externalSales ?? 0 },
    { color: "#639922", label: "Loja local", value: data?.internalSales ?? 0 },
    { color: "#534AB7", label: "Peso", value: data?.weightReceived ?? 0 },
  ].map((slice) => ({ ...slice, pct: share(slice.value), length: share(slice.value) * C }));

  return (
    <section className="admin-card p-6">
      <div className="mb-5">
        <SectionEyebrow>Distribuição</SectionEyebrow>
        <SectionTitle>De onde vem o dinheiro ({financePeriodLabel(period)})</SectionTitle>
      </div>

      {isLoading ? (
        <div className="flex h-[220px] items-center justify-center">
          <div className="h-32 w-32 animate-pulse rounded-full bg-[var(--color-background-tertiary)]" />
        </div>
      ) : (
        <div className="flex flex-col items-center gap-6">
          <svg viewBox="0 0 110 110" className="h-36 w-36">
            <g transform="rotate(-90 55 55)">
              <circle
                cx="55"
                cy="55"
                r={r}
                fill="none"
                stroke="#f5f7fa"
                strokeWidth="14"
              />
              {slices.map((s, i) => {
                const offset = slices
                  .slice(0, i)
                  .reduce((sum, prev) => sum + prev.length, 0);
                return (
                  <circle
                    key={s.label}
                    cx="55"
                    cy="55"
                    r={r}
                    fill="none"
                    stroke={s.color}
                    strokeWidth="14"
                    strokeLinecap="butt"
                    strokeDasharray={`${s.length} ${C - s.length}`}
                    strokeDashoffset={`${-offset}`}
                  />
                );
              })}
            </g>
            <text
              x="55"
              y="52"
              textAnchor="middle"
              fontSize="8"
              fill="#5b6478"
              fontWeight="500"
            >
              Total
            </text>
            <text x="55" y="63" textAnchor="middle" fontSize="7.5" fill="var(--color-text-primary)" fontWeight="700">
              {total > 0 ? formatMoney(total) : "—"}
            </text>
          </svg>

          <div className="w-full space-y-3">
            {slices.map((s) => (
              <div
                key={s.label}
                className="flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2">
                  <div
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: s.color }}
                  />
                  <span className="text-sm text-[var(--color-text-secondary)]">
                    {s.label}
                  </span>
                </div>
                <div className="text-right">
                  <span className="font-[family-name:var(--font-sora)] text-sm font-semibold text-[var(--color-text-primary)]">
                    {Math.round(s.pct * 100)}%
                  </span>
                  <p className="text-xs text-[var(--color-text-secondary)]">
                    {data ? formatMoney(s.value) : "—"}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

// Transactions Table

function TransactionsTable({
  transactions,
  isLoading,
}: {
  transactions: FinanceTransaction[] | null;
  isLoading: boolean;
}) {
  const [page, setPage] = useState(1);
  const rows = transactions ?? [];
  const pageCount = Math.max(1, Math.ceil(rows.length / TRANSACTIONS_PAGE_SIZE));
  const paginatedRows = rows.slice((page - 1) * TRANSACTIONS_PAGE_SIZE, page * TRANSACTIONS_PAGE_SIZE);
  const heads = [
    "Nº Pedido",
    "Cliente",
    "Valor total",
    "Taxa PaySuite",
    "Método",
    "Estado",
  ];

  useEffect(() => {
    setPage((current) => Math.min(current, pageCount));
  }, [pageCount]);

  return (
    <section className="admin-card overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--color-border)] px-5 py-4">
        <div>
          <SectionEyebrow>Movimentos</SectionEyebrow>
          <SectionTitle>Transacções recentes</SectionTitle>
          <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
            Pagamentos das encomendas. Os do peso estão em «Cobrança por peso».
          </p>
        </div>
        {isLoading && <PulseDot />}
      </div>

      <div className="overflow-x-auto">
        <table className="min-w-full text-left">
          <thead className="border-b border-[var(--color-border)] text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--color-text-secondary)]">
            <tr>
              {heads.map((h) => (
                <th key={h} className="px-5 py-3 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading &&
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={i} className="border-b border-[var(--color-border)]">
                  {Array.from({ length: 6 }).map((__, j) => (
                    <td key={j} className="px-5 py-3">
                      <div className="h-4 animate-pulse rounded-lg bg-[var(--color-background-tertiary)]" />
                    </td>
                  ))}
                </tr>
              ))}

            {!isLoading &&
              paginatedRows.map((tx) => (
                <tr
                  key={tx.id}
                  className="border-b border-[var(--color-border)] transition-colors last:border-b-0 hover:bg-[var(--color-background-tertiary)]/60"
                >
                  <td className="px-5 py-3 font-[family-name:var(--font-sora)] text-sm font-semibold text-[var(--color-text-primary)]">
                    {tx.orderNumber}
                  </td>
                  <td className="px-5 py-3 text-sm text-[var(--color-text-secondary)]">
                    {tx.customer}
                  </td>
                  <td className="px-5 py-3 text-sm font-medium text-[var(--color-text-primary)]">
                    {formatMoney(tx.totalAmount)}
                  </td>
                  <td className="px-5 py-3 text-sm text-[var(--color-text-secondary)]">
                    {tx.providerFee > 0 ? formatMoney(tx.providerFee) : "—"}
                  </td>
                  <td className="px-5 py-3 text-sm text-[var(--color-text-secondary)]">
                    {tx.paymentMethod}
                  </td>
                  <td className="px-5 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${txStatusStyle(tx.status)}`}
                    >
                      {financeTransactionLabel(tx.status)}
                    </span>
                  </td>
                </tr>
              ))}

            {!isLoading && !transactions?.length && (
              <tr>
                <td
                  colSpan={6}
                  className="px-6 py-10 text-center text-sm text-[var(--color-text-secondary)]"
                >
                  Nenhuma transacção encontrada para este período.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {!isLoading && rows.length > TRANSACTIONS_PAGE_SIZE ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] px-5 py-3 text-xs text-[var(--color-text-secondary)]">
          <span>
            Página {page} de {pageCount}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={page === 1}
              className="rounded-full border border-[var(--color-border)] px-3 py-1.5 font-bold text-[var(--color-text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              Anterior
            </button>
            <button
              type="button"
              onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
              disabled={page === pageCount}
              className="rounded-full border border-[var(--color-border)] px-3 py-1.5 font-bold text-[var(--color-text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              Seguinte
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

// KPI Cards

function KPICards({
  data,
  allTime,
  isLoading,
}: {
  data: FinanceKPIs | null;
  allTime: FinancePeriodTotals | null;
  isLoading: boolean;
}) {
  const kpis =
    isLoading || !data || !allTime
      ? null
      : [
          {
            label: "Valor médio por encomenda",
            value: formatMoney(allTime.orders > 0 ? allTime.revenue / allTime.orders : 0),
            helper: "Sem o peso",
          },
          { label: "Encomendas pagas", value: String(allTime.orders), helper: `${allTime.internalOrders} da loja local` },
          { label: "Pedidos cancelados", value: String(data.cancelledOrders), helper: "Pagos ou não" },
          { label: "Taxa de cancelamento", value: `${data.cancellationRate.toFixed(1)}%`, helper: "Do total de pedidos" },
        ];

  return (
    <section className="admin-card p-6">
      <div className="mb-5">
        <SectionEyebrow>Performance</SectionEyebrow>
        <SectionTitle>Indicadores chave (desde o início)</SectionTitle>
      </div>
      <div className="grid grid-cols-2 gap-4">
        {kpis
          ? kpis.map((kpi) => (
              <div key={kpi.label} className="rounded-[18px] bg-[var(--color-background-tertiary)] p-4">
                <p className="text-xs font-medium uppercase tracking-[0.14em] text-[var(--color-text-secondary)]">
                  {kpi.label}
                </p>
                <p className="mt-2 font-[family-name:var(--font-sora)] text-2xl font-semibold text-[var(--color-text-primary)]">
                  {kpi.value}
                </p>
                <p className="mt-1.5 text-xs font-medium text-[var(--color-text-secondary)]">{kpi.helper}</p>
              </div>
            ))
          : Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className={`h-28 rounded-[18px] bg-[var(--color-background-tertiary)] ${isLoading ? "animate-pulse" : ""}`}
              />
            ))}
      </div>
    </section>
  );
}

// Top Clients

function TopClients({
  clients,
  isLoading,
}: {
  clients: TopClient[] | null;
  isLoading: boolean;
}) {
  return (
    <section className="admin-card p-6">
      <div className="mb-5">
        <SectionEyebrow>Ranking</SectionEyebrow>
        <SectionTitle>Melhores clientes (desde o início)</SectionTitle>
      </div>

      <div className="space-y-3">
        {isLoading
          ? Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-[60px] animate-pulse rounded-[16px] bg-[var(--color-background-tertiary)]"
              />
            ))
          : (clients ?? []).map((client) => (
              <div
                key={client.rank}
                className="flex items-center gap-4 rounded-[16px] border border-[var(--color-border)] bg-[var(--color-background-tertiary)] px-4 py-3"
              >
                <span className="w-4 shrink-0 text-center font-[family-name:var(--font-sora)] text-sm font-bold text-[var(--color-text-secondary)]">
                  {client.rank}
                </span>
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                  style={{
                    background:
                      AVATAR_COLORS[(client.rank - 1) % AVATAR_COLORS.length],
                  }}
                >
                  {initials(client.name)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[var(--color-text-primary)]">
                    {client.name}
                  </p>
                  <p className="text-xs text-[var(--color-text-secondary)]">
                    {client.orderCount} pedido(s)
                  </p>
                </div>
                <strong className="shrink-0 font-[family-name:var(--font-sora)] text-sm text-[var(--color-danger)]">
                  {formatMoney(client.totalSpent)}
                </strong>
              </div>
            ))}

        {!clients?.length && !isLoading && (
          <p className="rounded-[16px] border border-dashed border-[var(--color-border-strong)] px-4 py-6 text-center text-sm text-[var(--color-text-secondary)]">
            Ainda sem dados de clientes.
          </p>
        )}
      </div>
    </section>
  );
}

// Payment Methods

function PaymentMethods({
  methods,
  isLoading,
}: {
  methods: PaymentMethodStat[] | null;
  isLoading: boolean;
}) {
  const [animated, setAnimated] = useState(false);

  useEffect(() => {
    setAnimated(false);
    const t = setTimeout(() => setAnimated(true), 150);
    return () => clearTimeout(t);
  }, [methods]);

  return (
    <section className="admin-card p-6">
      <div className="mb-5">
        <SectionEyebrow>Pagamentos</SectionEyebrow>
        <SectionTitle>Métodos de pagamento (desde o início)</SectionTitle>
      </div>

      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {isLoading
          ? Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-[18px] bg-[var(--color-background-tertiary)]"
              />
            ))
          : (methods ?? []).map((m) => {
              const color = METHOD_COLORS[m.method] ?? "#E8431A";
              return (
                <div
                  key={m.method}
                  className="rounded-[18px] bg-[var(--color-background-tertiary)] p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--color-text-primary)]">
                      {m.method}
                    </span>
                    <span
                      className="font-[family-name:var(--font-sora)] text-sm font-bold"
                      style={{ color }}
                    >
                      {m.percentage}%
                    </span>
                  </div>
                  <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--color-border)]">
                    <div
                      className="h-full rounded-full transition-all duration-1000 ease-out"
                      style={{
                        width: animated ? `${m.percentage}%` : "0%",
                        background: color,
                      }}
                    />
                  </div>
                  <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
                    {formatMoney(m.amount)}
                  </p>
                </div>
              );
            })}
      </div>
    </section>
  );
}

function discountStatusLabel(status: FinancialDiscountRecord["status"]) {
  if (status === "APPLIED") return "Aplicado";
  if (status === "CANCELLED_ORDER") return "Pedido cancelado";
  return "Revertido";
}

function discountSourceLabel(source: FinancialDiscountRecord["source"]) {
  if (source === "COUPON") return "Cupão";
  if (source === "ADMIN_ADJUSTMENT") return "Ajuste admin";
  if (source === "PROMOTION") return "Promoção";
  return "Sistema";
}

function DiscountsSection({
  summary,
  records,
  isLoading,
}: {
  summary: FinancialDiscountSummary | null;
  records: FinancialDiscountRecord[] | null;
  isLoading: boolean;
}) {
  const cards = [
    { label: "Descontos hoje", value: formatMoney(summary?.totalToday ?? 0) },
    { label: "Descontos no mês", value: formatMoney(summary?.totalMonth ?? 0) },
    { label: "Desconto médio", value: formatMoney(summary?.averageDiscount ?? 0) },
    { label: "Taxa média", value: `${Number(summary?.averageDiscountRate ?? 0).toFixed(1)}%` },
  ];

  return (
    <section className="admin-card p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <SectionEyebrow>Auditoria</SectionEyebrow>
          <SectionTitle>Descontos</SectionTitle>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Registo financeiro permanente de cupões e ajustes aplicados no checkout.
          </p>
        </div>
        <div className="rounded-[16px] border border-[var(--color-border)] bg-[var(--color-background-tertiary)] px-4 py-3 text-right">
          <p className="text-xs uppercase tracking-[0.14em] text-[var(--color-text-secondary)]">Receita após descontos (desde o início)</p>
          <strong className="font-[family-name:var(--font-sora)] text-xl text-[var(--color-text-primary)]">
            {formatMoney(summary?.netRevenue ?? 0)}
          </strong>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-4">
        {cards.map((card) => (
          <div key={card.label} className="rounded-[16px] bg-[var(--color-background-tertiary)] p-4">
            <p className="text-xs uppercase tracking-[0.14em] text-[var(--color-text-secondary)]">{card.label}</p>
            <p className="mt-2 font-[family-name:var(--font-sora)] text-xl font-semibold text-[var(--color-text-primary)]">
              {isLoading ? "..." : card.value}
            </p>
          </div>
        ))}
      </div>

      <div className="mt-5 overflow-x-auto rounded-[18px] border border-[var(--color-border)]">
        <table className="w-full min-w-[860px] text-left text-sm">
          <thead className="bg-[var(--color-background-tertiary)] text-xs uppercase tracking-[0.12em] text-[var(--color-text-secondary)]">
            <tr>
              <th className="px-4 py-3">Data</th>
              <th className="px-4 py-3">Pedido</th>
              <th className="px-4 py-3">Cliente</th>
              <th className="px-4 py-3">Cupão</th>
              <th className="px-4 py-3">Subtotal</th>
              <th className="px-4 py-3">Desconto</th>
              <th className="px-4 py-3">Total final</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3">Origem</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--color-border)]">
            {isLoading
              ? Array.from({ length: 3 }).map((_, index) => (
                  <tr key={index}>
                    <td colSpan={9} className="px-4 py-4">
                      <div className="h-6 animate-pulse rounded bg-[var(--color-background-tertiary)]" />
                    </td>
                  </tr>
                ))
              : (records ?? []).map((record) => (
                  <tr key={record.id}>
                    <td className="px-4 py-3 text-[var(--color-text-secondary)]">
                      {record.appliedAt ? new Date(record.appliedAt).toLocaleDateString("pt-PT") : "-"}
                    </td>
                    <td className="px-4 py-3 font-semibold text-[var(--color-text-primary)]">{record.orderCode}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-[var(--color-text-primary)]">{record.customerName || "Cliente"}</p>
                      <p className="text-xs text-[var(--color-text-secondary)]">{record.customerEmail}</p>
                    </td>
                    <td className="px-4 py-3">{record.couponCode ?? "-"}</td>
                    <td className="px-4 py-3">{formatMoney(record.subtotalBeforeDiscount)}</td>
                    <td className="px-4 py-3 font-semibold text-[var(--color-danger)]">- {formatMoney(record.discountAmount)}</td>
                    <td className="px-4 py-3">{formatMoney(record.totalAfterDiscount)}</td>
                    <td className="px-4 py-3">{discountStatusLabel(record.status)}</td>
                    <td className="px-4 py-3">{discountSourceLabel(record.source)}</td>
                  </tr>
                ))}
          </tbody>
        </table>
      </div>

      {!isLoading && !records?.length && (
        <p className="mt-4 rounded-[16px] border border-dashed border-[var(--color-border-strong)] px-4 py-5 text-center text-sm text-[var(--color-text-secondary)]">
          Nenhum desconto financeiro registado ainda.
        </p>
      )}
    </section>
  );
}

// Hoje e desde o início

function RevenueBreakdown({
  today,
  allTime,
  isLoading,
}: {
  today: FinancePeriodTotals | null;
  allTime: FinancePeriodTotals | null;
  isLoading: boolean;
}) {
  if (isLoading) {
    return (
      <div className="grid gap-6 xl:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="admin-card animate-pulse p-6">
            <div className="h-52 rounded-2xl bg-[var(--color-background-tertiary)]" />
          </div>
        ))}
      </div>
    );
  }
  if (!today || !allTime) return null;

  const panels = [
    { title: "Hoje", copy: "O que foi pago hoje, já sem taxas PaySuite nem devoluções.", totals: today },
    { title: "Desde o início", copy: "Tudo o que já foi pago, já sem taxas PaySuite nem devoluções.", totals: allTime },
  ];

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      {panels.map(({ title, copy, totals }) => (
        <article key={title} className="admin-card p-6">
          <div className="mb-4">
            <SectionEyebrow>Recebido</SectionEyebrow>
            <SectionTitle>{title}</SectionTitle>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{copy}</p>
          </div>
          <dl className="space-y-2.5 text-sm">
            {[
              { label: `Encomendas externas (${totals.orders - totals.internalOrders})`, value: totals.externalSales },
              { label: `Loja local (${totals.internalOrders})`, value: totals.internalSales },
              { label: "Taxas PaySuite", value: -totals.providerFees },
              { label: "Devoluções de produtos", value: -totals.refunds },
              { label: "Peso, menos o devolvido", value: totals.weightBalance },
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-3">
                <dt className="text-[var(--color-text-secondary)]">{row.label}</dt>
                {/* O "+ 0" evita mostrar "-0,00". */}
                <dd className="font-semibold text-[var(--color-text-primary)]">{formatMoney(row.value + 0)}</dd>
              </div>
            ))}
            <div className="flex items-center justify-between gap-3 border-t border-[var(--color-border)] pt-3">
              <dt className="font-semibold text-[var(--color-text-primary)]">Total recebido</dt>
              <dd className="font-[family-name:var(--font-sora)] text-2xl font-semibold text-[var(--color-danger)]">
                {formatMoney(totals.totalNet)}
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-[var(--color-text-secondary)]">
            À parte, taxas de entrega marcadas nestas encomendas: {formatMoney(totals.delivery)}.
          </p>
        </article>
      ))}
    </div>
  );
}

// Guidance Sections

function GuidanceSections() {
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      {/* Guia de moedas */}
      <article className="admin-card p-6">
        <div className="mb-4">
          <SectionEyebrow>Referência</SectionEyebrow>
          <SectionTitle>Guia de moedas</SectionTitle>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Uma referência simples para toda a equipa usar a mesma leitura.
          </p>
        </div>
        <div className="space-y-3">
          {[
            {
              badge: "MZN",
              title: "Preço final para caixa e vendas",
              copy: "Todos os valores desta página estão em metical, incluindo o peso e as taxas de entrega.",
            },
            {
              badge: "ZAR",
              title: "Custo de compra em fornecedores da África do Sul",
              copy: "Use apenas em orçamentos e compras. Quando entra no painel financeiro, já deve estar convertido para MZN.",
            },
            {
              badge: "USD",
              title: "Custo de compra em links externos e fontes em dólar",
              copy: "Bom para o time de compras. Para a equipa comercial e de caixa, a referência oficial continua a ser o MZN.",
            },
          ].map((c) => (
            <div
              key={c.badge}
              className="flex gap-3 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-background-tertiary)] px-4 py-3"
            >
              <span className="mt-0.5 shrink-0 rounded-md bg-[rgba(232,67,26,0.1)] px-2 py-0.5 text-xs font-bold text-[var(--color-danger)]">
                {c.badge}
              </span>
              <div>
                <p className="text-sm font-semibold text-[var(--color-text-primary)]">{c.title}</p>
                <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">{c.copy}</p>
              </div>
            </div>
          ))}
        </div>
      </article>

      {/* Fluxo de leitura */}
      <article className="admin-card p-6">
        <div className="mb-4">
          <SectionEyebrow>Equipa</SectionEyebrow>
          <SectionTitle>Fluxo de leitura recomendado</SectionTitle>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Padrão recomendado para reduzir dúvidas no trabalho diário.
          </p>
        </div>
        <div className="space-y-3">
          {[
            {
              step: "1",
              title: "Vendas e caixa",
              copy: "Olhar para «Total recebido»: junta as encomendas e o peso, já sem taxas nem devoluções.",
            },
            {
              step: "2",
              title: "Custos de compra",
              copy: "Consultar ZAR ou USD apenas na fase de cotação e compra ao fornecedor.",
            },
            {
              step: "3",
              title: "Conferir o peso",
              copy: "Ver em «Cobrança por peso» o que falta conferir e o que ainda está por receber.",
            },
            {
              step: "4",
              title: "Ler canais",
              copy: "Separar loja interna e encomendas externas para saber onde a equipa está a vender melhor.",
            },
          ].map((s) => (
            <div
              key={s.step}
              className="flex gap-3 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-background-tertiary)] px-4 py-3"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--color-danger)] text-xs font-bold text-white">
                {s.step}
              </span>
              <div>
                <p className="text-sm font-semibold text-[var(--color-text-primary)]">{s.title}</p>
                <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">{s.copy}</p>
              </div>
            </div>
          ))}
        </div>
      </article>
    </div>
  );
}

// Cost Breakdown

const TREASURY_ACCENT_COLORS = ["#E8431A", "#639922", "#378ADD", "#534AB7", "#854F0B"];

const TREASURY_KIND_META: Record<
  TreasuryEntry["kind"],
  { label: string; chipClassName: string }
> = {
  WITHDRAWAL: {
    label: "Retirada",
    chipClassName: "bg-[rgba(232,67,26,0.12)] text-[var(--color-danger)]",
  },
  EXPENSE: {
    label: "Despesa",
    chipClassName: "bg-[rgba(55,138,221,0.12)] text-[#378ADD]",
  },
};

function parseMoneyInput(value: string) {
  const normalized = value
    .trim()
    .replace(/\s/g, "")
    .replace(/[^\d,.-]/g, "");

  if (!normalized) return Number.NaN;

  const lastComma = normalized.lastIndexOf(",");
  const lastDot = normalized.lastIndexOf(".");
  const decimalSeparator =
    lastComma > -1 || lastDot > -1 ? (lastComma > lastDot ? "," : ".") : "";
  const separatorCount = (normalized.match(/[,.]/g) ?? []).length;
  const lastSeparator = Math.max(lastComma, lastDot);
  const digitsAfterSeparator =
    lastSeparator > -1 ? normalized.slice(lastSeparator + 1).replace(/\D/g, "").length : 0;
  const separatorIsThousandsOnly = separatorCount === 1 && digitsAfterSeparator === 3;

  const parsed = decimalSeparator && !separatorIsThousandsOnly
    ? normalized
        .split("")
        .filter((char, index) => {
          if (char !== "," && char !== ".") return true;
          return char === decimalSeparator && index === normalized.lastIndexOf(decimalSeparator);
        })
        .join("")
        .replace(",", ".")
    : normalized.replace(/[,.]/g, "");

  return Number(parsed);
}

function CostBreakdownSection({
  data,
  allTime,
  isLoading,
}: {
  data: CostBreakdown | null;
  allTime: FinancePeriodTotals | null;
  isLoading: boolean;
}) {
  const [entries, setEntries] = useState<TreasuryEntry[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      return JSON.parse(localStorage.getItem(TREASURY_STORAGE_KEY) ?? "[]");
    } catch {
      return [];
    }
  });
  const [label, setLabel] = useState("");
  const [account, setAccount] = useState(TREASURY_ACCOUNTS[0]);
  const [kind, setKind] = useState<TreasuryEntry["kind"]>("WITHDRAWAL");
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState("");
  const [formError, setFormError] = useState("");

  function saveEntries(next: TreasuryEntry[]) {
    setEntries(next);
    localStorage.setItem(TREASURY_STORAGE_KEY, JSON.stringify(next));
  }

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const parsed = parseMoneyInput(amount);
    if (!label.trim()) {
      setFormError("Insere uma descrição.");
      return;
    }
    if (isNaN(parsed) || parsed <= 0) {
      setFormError("Insere um valor válido.");
      return;
    }

    setFormError("");
    saveEntries([
      ...entries,
      {
        id: crypto.randomUUID(),
        label: label.trim(),
        account,
        kind,
        note: note.trim() || undefined,
        amount: parsed,
        addedAt: new Date().toISOString(),
      },
    ]);
    setLabel("");
    setAccount(TREASURY_ACCOUNTS[0]);
    setKind("WITHDRAWAL");
    setNote("");
    setAmount("");
  }

  const totalTreasuryOut = entries.reduce((sum, entry) => sum + entry.amount, 0);
  const costItems = [
    {
      label: "Entrega da loja oficial e envio",
      copy: "Cobrado nas encomendas externas pagas para trazer o produto.",
      value: data?.shipping ?? 0,
      color: "#E8431A",
    },
    {
      label: "Alfândegas",
      copy: "Cobrado nas encomendas externas pagas, em metical.",
      value: data?.customs ?? 0,
      color: "#854F0B",
    },
    {
      label: "Reserva para devoluções",
      copy: "Provisão para devoluções e perdas nas encomendas externas pagas.",
      value: data?.insurance ?? 0,
      color: "#534AB7",
    },
    {
      label: "Taxas de entrega",
      copy: "Marcadas nas encomendas pagas. Cobradas à parte, fora da receita.",
      value: allTime?.delivery ?? 0,
      color: "#15803d",
    },
  ];

  const totalIn = allTime?.totalNet ?? 0;
  const estimatedAvailable = totalIn - totalTreasuryOut;
  const lastEntry = entries.length > 0 ? entries[entries.length - 1] : null;

  return (
    <section className="space-y-4">
      <div>
        <SectionEyebrow>Tesouraria</SectionEyebrow>
        <SectionTitle>Custos e retiradas sob controlo (desde o início)</SectionTitle>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Os três primeiros valores já estão dentro da receita das encomendas: servem para pagar esses custos.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {isLoading
          ? Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="admin-card animate-pulse p-5">
                <div className="h-20 rounded-xl bg-[var(--color-background-tertiary)]" />
              </div>
            ))
          : costItems.map((item) => (
              <article key={item.label} className="admin-card p-5">
                <div
                  className="mb-3 h-1.5 w-10 rounded-full"
                  style={{ background: item.color }}
                />
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-secondary)]">
                  {item.label}
                </p>
                <p className="mt-2 font-[family-name:var(--font-sora)] text-xl font-semibold text-[var(--color-text-primary)]">
                  {formatMoney(item.value)}
                </p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--color-text-secondary)]">
                  {item.copy}
                </p>
              </article>
            ))}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {[
          {
            label: "Total recebido",
            value: totalIn,
            copy: "Encomendas e peso, já sem taxas PaySuite nem devoluções.",
            tone: "text-[var(--color-text-primary)]",
          },
          {
            label: "Saídas registadas",
            value: totalTreasuryOut,
            copy: "Retiradas e despesas lançadas abaixo, só neste navegador.",
            tone: "text-[var(--color-danger)]",
          },
          {
            label: "Saldo estimado",
            value: estimatedAvailable,
            copy: lastEntry
              ? `Recebido menos saídas. Último movimento em ${new Date(lastEntry.addedAt).toLocaleDateString("pt-PT")}.`
              : "Recebido menos as saídas registadas.",
            tone: estimatedAvailable >= 0 ? "text-[#15803d]" : "text-[#dc2626]",
          },
        ].map((item) => (
          <article key={item.label} className="admin-card p-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-secondary)]">
              {item.label}
            </p>
            <p className={`mt-2 font-[family-name:var(--font-sora)] text-2xl font-semibold ${item.tone}`}>
              {formatMoney(item.value)}
            </p>
            <p className="mt-1.5 text-xs text-[var(--color-text-secondary)]">
              {item.copy}
            </p>
          </article>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_1.4fr]">
        <article className="admin-card p-6">
          <div className="mb-4">
            <SectionEyebrow>Registo</SectionEyebrow>
            <SectionTitle>Lançar retirada ou despesa</SectionTitle>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
              Cada lançamento entra no histórico local de caixa para apoiar fecho, controlo bancário e revisão futura.
            </p>
          </div>
          <form onSubmit={handleAdd} className="space-y-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--color-text-secondary)]">
                Descrição
              </label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Ex: Retirada para fornecedor, combustível, caixa pequena"
                className="admin-input w-full text-sm"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--color-text-secondary)]">
                  Conta
                </label>
                <select
                  value={account}
                  onChange={(e) => setAccount(e.target.value)}
                  className="admin-input w-full text-sm"
                >
                  {TREASURY_ACCOUNTS.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--color-text-secondary)]">
                  Tipo
                </label>
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as TreasuryEntry["kind"])}
                  className="admin-input w-full text-sm"
                >
                  <option value="WITHDRAWAL">Retirada</option>
                  <option value="EXPENSE">Despesa</option>
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--color-text-secondary)]">
                Nota interna
              </label>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={3}
                placeholder="Opcional: referência, responsável, observações"
                className="admin-input min-h-[92px] w-full resize-none py-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--color-text-secondary)]">
                Valor (MZN)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="admin-input w-full text-sm"
              />
            </div>
            {formError && (
              <p className="text-xs text-[var(--color-danger)]">{formError}</p>
            )}
            <button type="submit" className="admin-button-danger w-full">
              Guardar movimento
            </button>
          </form>
        </article>

        <article className="admin-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--color-border)] px-6 py-5">
            <div>
              <SectionEyebrow>Movimentos</SectionEyebrow>
              <SectionTitle>Retiradas e despesas</SectionTitle>
            </div>
            {totalTreasuryOut > 0 && (
              <div className="text-right">
                <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--color-text-secondary)]">
                  Total
                </p>
                <p className="font-[family-name:var(--font-sora)] text-lg font-semibold text-[var(--color-danger)]">
                  {formatMoney(totalTreasuryOut)}
                </p>
              </div>
            )}
          </div>

          {entries.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-[var(--color-text-secondary)]">
              Nenhum movimento registado. Usa o formulário ao lado para começar o controlo de caixa.
            </div>
          ) : (
            <ul className="divide-y divide-[var(--color-border)]">
              {entries.map((entry, i) => (
                <li key={entry.id} className="flex items-start gap-4 px-6 py-4">
                  <div
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                    style={{
                      background:
                        TREASURY_ACCENT_COLORS[i % TREASURY_ACCENT_COLORS.length],
                    }}
                  >
                    {(i + 1).toString().padStart(2, "0")}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-[var(--color-text-primary)]">
                        {entry.label}
                      </p>
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${TREASURY_KIND_META[entry.kind].chipClassName}`}
                      >
                        {TREASURY_KIND_META[entry.kind].label}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                      {entry.account} • {new Date(entry.addedAt).toLocaleDateString("pt-PT", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })}
                    </p>
                    {entry.note && (
                      <p className="mt-1 text-xs leading-relaxed text-[var(--color-text-secondary)]">
                        {entry.note}
                      </p>
                    )}
                  </div>
                  <span className="shrink-0 font-[family-name:var(--font-sora)] text-sm font-semibold text-[var(--color-text-primary)]">
                    {formatMoney(entry.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </article>
      </div>
    </section>
  );
}

function PaymentSettingsSection() {
  const [settings, setSettings] = useState<PaymentSettings[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const loadSettings = useCallback(async () => {
    setIsLoading(true);
    setMessage(null);
    try {
      const payload = await adminApiFetch<PaymentSettings[]>("/api/admin/finance/payment-settings");
      setSettings(payload);
    } catch (error) {
      setMessage({
        tone: "error",
        text: error instanceof Error ? error.message : "Nao foi possivel carregar contas de recebimento.",
      });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  function updateSetting(method: PaymentSettingsMethod, patch: Partial<PaymentSettings>) {
    setSettings((current) =>
      current.map((item) => (item.method === method ? { ...item, ...patch } : item))
    );
  }

  async function saveSettings() {
    setIsSaving(true);
    setMessage(null);
    try {
      const payload = await adminApiFetch<PaymentSettings[]>("/api/admin/finance/payment-settings", {
        method: "PUT",
        body: JSON.stringify(settings),
      });
      setSettings(payload);
      setMessage({ tone: "success", text: "Contas de recebimento guardadas." });
    } catch (error) {
      setMessage({
        tone: "error",
        text: error instanceof Error ? error.message : "Nao foi possivel guardar contas de recebimento.",
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="admin-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <SectionEyebrow>Configurações de pagamento</SectionEyebrow>
          <SectionTitle>Contas de recebimento</SectionTitle>
          <p className="mt-1 max-w-2xl text-sm text-[var(--color-text-secondary)]">
            Estes dados alimentam o checkout público. Métodos inactivos ou ocultos não aparecem para o cliente.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void saveSettings()}
          disabled={isSaving || isLoading}
          className="admin-button-danger disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSaving ? "A guardar..." : "Guardar configurações"}
        </button>
      </div>

      {message && (
        <div
          className={`mt-4 rounded-[16px] border px-4 py-3 text-sm ${
            message.tone === "success"
              ? "border-[rgba(21,128,61,0.22)] bg-[rgba(21,128,61,0.08)] text-[#86efac]"
              : "border-[rgba(232,67,26,0.22)] bg-[rgba(232,67,26,0.08)] text-[var(--color-danger)]"
          }`}
        >
          {message.text}
        </div>
      )}

      <div className="mt-5 grid gap-4 xl:grid-cols-3">
        {isLoading
          ? Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="h-72 animate-pulse rounded-[18px] bg-[var(--color-background-tertiary)]" />
            ))
          : settings.map((item) => {
              const meta = PAYMENT_SETTING_META[item.method] ?? PAYMENT_SETTING_META.BANK_TRANSFER;
              const isBank = item.method === "BANK_TRANSFER";
              return (
                <article key={item.method} className="rounded-[18px] border border-[var(--color-border)] bg-[var(--color-background-tertiary)] p-5">
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span
                        className="flex h-10 w-10 items-center justify-center rounded-full text-sm font-bold text-white"
                        style={{ background: meta.accent }}
                      >
                        {meta.short}
                      </span>
                      <div>
                        <h3 className="font-[family-name:var(--font-sora)] text-base font-semibold text-[var(--color-text-primary)]">
                          {meta.label}
                        </h3>
                        <p className="text-xs text-[var(--color-text-secondary)]">
                          Prioridade {item.priority ?? 99}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        item.active ? "bg-[#DCFCE7] text-[#166534]" : "bg-[rgba(148,163,184,0.16)] text-[var(--color-text-secondary)]"
                      }`}
                    >
                      {item.active ? "Activo" : "Inactivo"}
                    </span>
                  </div>

                  <div className="space-y-3">
                    {isBank && (
                      <label className="block">
                        <span className="mb-1.5 block text-xs text-[var(--color-text-secondary)]">Banco</span>
                        <input
                          value={item.bankName ?? ""}
                          onChange={(event) => updateSetting(item.method, { bankName: event.target.value })}
                          className="admin-input w-full text-sm"
                          placeholder="Ex: BCI"
                        />
                      </label>
                    )}
                    <label className="block">
                      <span className="mb-1.5 block text-xs text-[var(--color-text-secondary)]">
                        {isBank ? "NIB / Conta" : "Número"}
                      </span>
                      <input
                        value={item.accountNumber ?? ""}
                        onChange={(event) => updateSetting(item.method, { accountNumber: event.target.value })}
                        className="admin-input w-full text-sm"
                        placeholder={isBank ? "Conta ou NIB" : "84XXXXXXX"}
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1.5 block text-xs text-[var(--color-text-secondary)]">Titular</span>
                      <input
                        value={item.accountHolder ?? ""}
                        onChange={(event) => updateSetting(item.method, { accountHolder: event.target.value })}
                        className="admin-input w-full text-sm"
                        placeholder="ShopeeMz"
                      />
                    </label>
                    {isBank && (
                      <label className="block">
                        <span className="mb-1.5 block text-xs text-[var(--color-text-secondary)]">Agência</span>
                        <input
                          value={item.branch ?? ""}
                          onChange={(event) => updateSetting(item.method, { branch: event.target.value })}
                          className="admin-input w-full text-sm"
                          placeholder="Opcional"
                        />
                      </label>
                    )}
                    <label className="block">
                      <span className="mb-1.5 block text-xs text-[var(--color-text-secondary)]">Instruções</span>
                      <textarea
                        value={item.instructions ?? ""}
                        onChange={(event) => updateSetting(item.method, { instructions: event.target.value })}
                        rows={3}
                        className="admin-input min-h-[86px] w-full resize-none text-sm"
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block">
                        <span className="mb-1.5 block text-xs text-[var(--color-text-secondary)]">Prioridade</span>
                        <input
                          type="number"
                          min="1"
                          value={item.priority ?? 99}
                          onChange={(event) => updateSetting(item.method, { priority: Number(event.target.value || 99) })}
                          className="admin-input w-full text-sm"
                        />
                      </label>
                      <div className="space-y-2 pt-5">
                        <label className="flex items-center gap-2 text-xs font-semibold text-[var(--color-text-primary)]">
                          <input
                            type="checkbox"
                            checked={item.active}
                            onChange={(event) => updateSetting(item.method, { active: event.target.checked })}
                          />
                          Activo
                        </label>
                        <label className="flex items-center gap-2 text-xs font-semibold text-[var(--color-text-primary)]">
                          <input
                            type="checkbox"
                            checked={item.visible}
                            onChange={(event) => updateSetting(item.method, { visible: event.target.checked })}
                          />
                          Mostrar ao cliente
                        </label>
                      </div>
                    </div>
                    <label className="block">
                      <span className="mb-1.5 block text-xs text-[var(--color-text-secondary)]">Observações internas</span>
                      <input
                        value={item.internalNotes ?? ""}
                        onChange={(event) => updateSetting(item.method, { internalNotes: event.target.value })}
                        className="admin-input w-full text-sm"
                        placeholder="Notas para auditoria futura"
                      />
                    </label>
                  </div>
                </article>
              );
            })}
      </div>
    </section>
  );
}

export function FinanceView() {
  const { hasAccess } = useAdminAuth();
  const [period, setPeriod] = useState<FinancePeriod>("month");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  const [growth, setGrowth] = useState(0);
  const [today, setToday] = useState<FinancePeriodTotals | null>(null);
  const [allTime, setAllTime] = useState<FinancePeriodTotals | null>(null);
  const [periodTotals, setPeriodTotals] = useState<FinancePeriodTotals | null>(null);
  const [chart, setChart] = useState<FinanceChartItem[] | null>(null);
  const [transactions, setTransactions] = useState<FinanceTransaction[] | null>(null);
  const [kpis, setKpis] = useState<FinanceKPIs | null>(null);
  const [topClients, setTopClients] = useState<TopClient[] | null>(null);
  const [methods, setMethods] = useState<PaymentMethodStat[] | null>(null);
  const [costBreakdown, setCostBreakdown] = useState<CostBreakdown | null>(null);
  const [discountSummary, setDiscountSummary] = useState<FinancialDiscountSummary | null>(null);
  const [discountRecords, setDiscountRecords] = useState<FinancialDiscountRecord[] | null>(null);

  const loadAll = useCallback(async (p: FinancePeriod) => {
    setIsLoading(true);
    setError("");
    try {
      const [payload, discountsPayload, discountSummaryPayload] = await Promise.all([
        adminApiFetch<FinanceOverviewResponse>(`/api/admin/finance/overview?period=${p}`),
        adminApiFetch<FinancialDiscountRecord[]>("/api/admin/finance/discounts?size=25"),
        adminApiFetch<FinancialDiscountSummary>("/api/admin/finance/discounts/summary"),
      ]);

      setGrowth(payload.revenueGrowth);
      setToday(payload.today);
      setAllTime(payload.allTime);
      setPeriodTotals(payload.period);
      setChart(payload.chart);
      setTransactions(payload.transactions);
      setKpis(payload.kpis);
      setTopClients(payload.topClients);
      setMethods(payload.methods);
      setCostBreakdown(payload.costBreakdown);
      setDiscountRecords(discountsPayload);
      setDiscountSummary(discountSummaryPayload);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Não foi possível carregar os dados financeiros.",
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(period);
  }, [loadAll, period]);

  async function handleExport() {
    try {
      const res = await fetch(`/api/admin/finance/export?period=${period}&format=csv`);
      if (!res.ok) throw new Error("Falha ao exportar relatório.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `relatorio-financeiro-${period}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("Não foi possível gerar o ficheiro. Tenta novamente.");
    }
  }

  async function handleStatement() {
    try {
      const res = await fetch(`/api/admin/finance/statement?period=${period}`);
      if (!res.ok) throw new Error("Falha ao gerar extracto.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `extracto-${period}.html`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("Não foi possível gerar o ficheiro. Tenta novamente.");
    }
  }

  if (!hasAccess("finance")) return null;

  return (
    <div className="space-y-6">
      {/* Controls bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm font-medium text-[var(--color-text-secondary)]">
          {MONTH_LABEL}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value as FinancePeriod)}
              className="admin-input appearance-none py-2.5 pr-9 text-sm"
              style={{ minWidth: "158px" }}
            >
              {PERIOD_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-secondary)]"
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </div>

          <button
            type="button"
            onClick={() => void handleExport()}
            className="admin-button-muted"
          >
            Exportar relatório
          </button>

          <button
            type="button"
            onClick={() => void handleStatement()}
            className="admin-button-danger"
          >
            Gerar extracto
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-[18px] border border-[rgba(232,67,26,0.18)] bg-[rgba(232,67,26,0.07)] px-5 py-4 text-sm text-[var(--color-danger)]">
          {error}
        </div>
      )}

      <MetricCards data={periodTotals} growth={growth} period={period} isLoading={isLoading} />

      <WeightFinanceSection period={period} />

      <DiscountsSection summary={discountSummary} records={discountRecords} isLoading={isLoading} />

      <RevenueBreakdown today={today} allTime={allTime} isLoading={isLoading} />

      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <BarChart items={chart} period={period} isLoading={isLoading} />
        <DonutChart data={periodTotals} period={period} isLoading={isLoading} />
      </div>

      <TransactionsTable transactions={transactions} isLoading={isLoading} />

      <div className="grid gap-6 xl:grid-cols-2">
        <KPICards data={kpis} allTime={allTime} isLoading={isLoading} />
        <TopClients clients={topClients} isLoading={isLoading} />
      </div>

      <PaymentMethods methods={methods} isLoading={isLoading} />

      <CostBreakdownSection data={costBreakdown} allTime={allTime} isLoading={isLoading} />

      <ExchangeRatesPanel />

      <PricingConfigPanel />

      <PaymentSettingsSection />

      <GuidanceSections />
    </div>
  );
}

