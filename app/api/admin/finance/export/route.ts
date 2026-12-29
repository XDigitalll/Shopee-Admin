import { NextRequest, NextResponse } from "next/server";

import { fetchBackend, jsonError, parseBackendJson, relayAuthFailure } from "@/app/api/admin/_utils";
import { financePeriod, financePeriodTitle, financePeriodTotals, type FinancePeriodTotals } from "@/lib/admin/finance-period";
import { financeTransactionLabel, financeTransactionStatus } from "@/lib/admin/finance-transactions";
import {
  WEIGHT_FINANCE_BACKEND,
  weightCurrentRows,
  weightMethodLabel,
  weightMovementAmount,
  weightMovementLabel,
  weightPeriodRows,
  type WeightFinanceReport,
} from "@/lib/admin/weight-finance";

type BackendStats = {
  period?: Partial<FinancePeriodTotals> | null;
  today?: Partial<FinancePeriodTotals> | null;
};

type BackendTransaction = {
  orderNumber?: string;
  customerName?: string;
  amount?: number;
  method?: string;
  status?: string;
  date?: string;
};

function escapeCsv(value: string | number) {
  const text = String(value ?? "");
  if (/[",\n]/.test(text)) {
    return `"${text.replace(/"/g, "\"\"")}"`;
  }
  return text;
}

export async function GET(request: NextRequest) {
  const period = financePeriod(new URL(request.url).searchParams.get("period"));

  const [statsResponse, transactionsResponse, weightResponse] = await Promise.all([
    fetchBackend(request, `/admin/finance/stats?period=${period}`),
    fetchBackend(request, `/admin/finance/transactions?period=${period}&page=0`),
    fetchBackend(request, `${WEIGHT_FINANCE_BACKEND}?period=${period}`),
  ]);

  await relayAuthFailure(statsResponse);

  if (!statsResponse.ok && !transactionsResponse.ok) {
    return jsonError("Nao foi possivel exportar o relatorio financeiro.", statsResponse.status);
  }

  const stats = statsResponse.ok
    ? ((await parseBackendJson<BackendStats>(statsResponse)) ?? {})
    : {};
  const transactions = transactionsResponse.ok
    ? ((await parseBackendJson<BackendTransaction[]>(transactionsResponse)) ?? [])
    : [];

  // O peso vai à parte. Se não se conseguir ler, o ficheiro di-lo em vez de o omitir.
  const weight = weightResponse.ok ? await parseBackendJson<WeightFinanceReport>(weightResponse) : null;
  const weightLines = !weight
    ? ["", "Cobranca por peso", "Nao foi possivel obter estes valores. Exporta novamente."]
    : !weight.visible
      ? []
      : [
          "",
          "Cobranca por peso (fora da receita das encomendas)",
          "No periodo,Valor",
          ...weightPeriodRows(weight).map((row) => `${escapeCsv(row.label)},${escapeCsv(row.amount)}`),
          "Situacao actual,Valor",
          ...weightCurrentRows(weight).map((row) => `${escapeCsv(row.label)},${escapeCsv(row.amount)}`),
          "",
          weight.movementsTotal > weight.movements.length
            ? `Movimentos do peso (${weight.movements.length} mais recentes de ${weight.movementsTotal})`
            : "Movimentos do peso",
          "Pedido,Movimento,Valor,Metodo,Data",
          ...weight.movements.map((movement) =>
            [
              movement.orderNumber,
              weightMovementLabel(movement.type),
              weightMovementAmount(movement),
              movement.type === "RECEIVED" ? weightMethodLabel(movement.method) : "",
              movement.date,
            ]
              .map(escapeCsv)
              .join(","),
          ),
        ];

  const totals = financePeriodTotals(stats.period);
  const today = financePeriodTotals(stats.today);
  if (!totals || !today) {
    return jsonError("Nao foi possivel obter os totais deste periodo. Tenta novamente.", 502);
  }

  const summaryRows = [
    ["Periodo", financePeriodTitle(period)],
    ["Receita do periodo", totals.revenue],
    ["Taxas PaySuite", totals.providerFees],
    ["Devolucoes de produtos", totals.refunds],
    ["Receita liquida das encomendas", totals.netRevenue],
    ["Peso recebido e conferido", totals.weightReceived],
    ["Peso devolvido", totals.weightRefunded],
    ["Total recebido (encomendas + peso)", totals.totalNet],
    ["Pedidos pagos", totals.orders],
    ["Loja local", totals.internalSales],
    ["Encomendas externas", totals.externalSales],
    ["Taxas de entrega marcadas (cobradas a parte)", totals.delivery],
    ["Devolucoes de taxas de entrega (cobradas a parte)", totals.deliveryRefunds],
    ["Receita de hoje (encomendas)", today.revenue],
    ["Peso recebido hoje", today.weightReceived],
  ];

  const lines = [
    "Relatorio financeiro XDigital",
    "",
    "Resumo,Valor",
    ...summaryRows.map(([label, value]) => `${escapeCsv(label)},${escapeCsv(value)}`),
    "",
    "Transaccoes recentes",
    "Pedido,Cliente,Valor,Metodo,Estado,Data",
    ...transactions.map((tx) =>
      [
        tx.orderNumber ?? "",
        tx.customerName ?? "",
        Number(tx.amount ?? 0),
        tx.method ?? "",
        financeTransactionLabel(financeTransactionStatus(tx.status)),
        tx.date ?? "",
      ]
        .map(escapeCsv)
        .join(","),
    ),
    ...weightLines,
  ];

  // A marca inicial (BOM) faz o Excel ler os acentos.
  return new NextResponse(`\uFEFF${lines.join("\n")}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="relatorio-financeiro-${period}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
