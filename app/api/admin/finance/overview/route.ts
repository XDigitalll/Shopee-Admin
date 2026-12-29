import { NextRequest, NextResponse } from "next/server";

import { fetchBackend, jsonError, parseBackendJson, relayAuthFailure } from "@/app/api/admin/_utils";
import { financePeriodTotals, type FinancePeriodTotals } from "@/lib/admin/finance-period";
import { financeTransactionStatus } from "@/lib/admin/finance-transactions";

type BackendStats = {
  revenueGrowth?: number;
  period?: Partial<FinancePeriodTotals> | null;
  today?: Partial<FinancePeriodTotals> | null;
  allTime?: Partial<FinancePeriodTotals> | null;
};

type BackendKPIs = {
  cancellationRate?: number;
  cancelledOrdersCount?: number;
};

type BackendChartItem = {
  date?: string;
  revenue?: number;
  weight?: number | null;
};

type BackendTransaction = {
  id?: number;
  orderNumber?: string;
  customerName?: string;
  method?: string;
  amount?: number;
  providerFee?: number | null;
  status?: string;
};

type BackendClient = {
  userId?: number;
  name?: string;
  email?: string;
  totalSpent?: number;
  orderCount?: number;
};

type BackendMethod = {
  method?: string;
  amount?: number;
  percentage?: number;
  count?: number;
};

type BackendCostBreakdown = {
  totalShipping?: number;
  totalCustoms?: number;
  totalInsurance?: number;
};

/** O dia de hoje em Maputo, calculado a cada pedido (o servidor do painel fica ligado vários dias). */
function today() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Maputo" }).format(new Date());
}

const METHOD_LABELS: Record<string, string> = {
  MPESA: "M-Pesa",
  EMOLA: "e-Mola",
  VISA: "Visa",
  MASTERCARD: "Mastercard",
  PAYPAL: "PayPal",
  BANK_TRANSFER: "Transferência",
  CASH_ON_DELIVERY: "Entrega",
  CASH_IN_HAND: "Dinheiro na entrega",
};

function formatLabel(dateStr: string) {
  try {
    return new Intl.DateTimeFormat("pt-PT", { day: "numeric", month: "short" }).format(
      new Date(dateStr + "T00:00:00")
    );
  } catch {
    return dateStr;
  }
}

export async function GET(request: NextRequest) {
  const period = new URL(request.url).searchParams.get("period") ?? "month";

  const [
    statsRes,
    chartRes,
    transactionsRes,
    kpisRes,
    topClientsRes,
    paymentMethodsRes,
    costBreakdownRes,
  ] = await Promise.all([
    fetchBackend(request, `/admin/finance/stats?period=${period}`),
    fetchBackend(request, `/admin/finance/chart?period=${period}`),
    fetchBackend(request, `/admin/finance/transactions?period=${period}&page=0`),
    fetchBackend(request, "/admin/finance/kpis"),
    fetchBackend(request, "/admin/finance/top-clients"),
    fetchBackend(request, "/admin/finance/payment-methods"),
    fetchBackend(request, "/admin/finance/cost-breakdown"),
  ]);

  await Promise.all([
    relayAuthFailure(statsRes),
    relayAuthFailure(chartRes),
    relayAuthFailure(transactionsRes),
    relayAuthFailure(kpisRes),
    relayAuthFailure(topClientsRes),
    relayAuthFailure(paymentMethodsRes),
    relayAuthFailure(costBreakdownRes),
  ]);

  if (
    !statsRes.ok &&
    !chartRes.ok &&
    !transactionsRes.ok &&
    !kpisRes.ok &&
    !topClientsRes.ok &&
    !paymentMethodsRes.ok &&
    !costBreakdownRes.ok
  ) {
    return jsonError("Não foi possível carregar os dados financeiros.", statsRes.status || 500);
  }

  const stats = statsRes.ok ? ((await parseBackendJson<BackendStats>(statsRes)) ?? {}) : {};
  const chart = chartRes.ok ? ((await parseBackendJson<BackendChartItem[]>(chartRes)) ?? []) : [];
  const transactions = transactionsRes.ok
    ? ((await parseBackendJson<BackendTransaction[]>(transactionsRes)) ?? [])
    : [];
  const kpis = kpisRes.ok ? ((await parseBackendJson<BackendKPIs>(kpisRes)) ?? {}) : {};
  const topClients = topClientsRes.ok ? ((await parseBackendJson<BackendClient[]>(topClientsRes)) ?? []) : [];
  const paymentMethods = paymentMethodsRes.ok
    ? ((await parseBackendJson<BackendMethod[]>(paymentMethodsRes)) ?? [])
    : [];
  const costBreakdown = costBreakdownRes.ok
    ? ((await parseBackendJson<BackendCostBreakdown>(costBreakdownRes)) ?? {})
    : {};
  const periodTotals = financePeriodTotals(stats.period);
  const todayKey = today();

  return NextResponse.json({
    period: periodTotals,
    today: financePeriodTotals(stats.today),
    allTime: financePeriodTotals(stats.allTime),
    revenueGrowth: Number(Number(stats.revenueGrowth ?? 0).toFixed(2)),
    chart: chart.map((item) => ({
      date: item.date ?? "",
      label: formatLabel(item.date ?? ""),
      revenue: Number(item.revenue ?? 0),
      weight: Number(item.weight ?? 0),
      isToday: item.date === todayKey,
    })),
    transactions: transactions.slice(0, 10).map((tx) => ({
      id: String(tx.id ?? crypto.randomUUID()),
      orderNumber: tx.orderNumber ?? "",
      customer: tx.customerName ?? "",
      totalAmount: Number(tx.amount ?? 0),
      providerFee: Number(tx.providerFee ?? 0),
      paymentMethod: METHOD_LABELS[tx.method ?? ""] ?? (tx.method ?? ""),
      status: financeTransactionStatus(tx.status),
    })),
    kpis: {
      cancellationRate: Number(kpis.cancellationRate ?? 0),
      cancelledOrders: Number(kpis.cancelledOrdersCount ?? 0),
    },
    topClients: topClients.slice(0, 4).map((client, index) => ({
      rank: index + 1,
      name: client.name ?? client.email ?? "Cliente",
      orderCount: Number(client.orderCount ?? 0),
      totalSpent: Number(client.totalSpent ?? 0),
    })),
    methods: paymentMethods.map((method) => ({
      method: METHOD_LABELS[method.method ?? ""] ?? (method.method ?? ""),
      amount: Number(method.amount ?? 0),
      percentage: Number(method.percentage ?? 0),
    })),
    costBreakdown: {
      shipping: Number(costBreakdown.totalShipping ?? 0),
      customs: Number(costBreakdown.totalCustoms ?? 0),
      insurance: Number(costBreakdown.totalInsurance ?? 0),
    },
  });
}
