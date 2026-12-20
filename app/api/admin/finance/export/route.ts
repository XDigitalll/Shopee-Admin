import { NextRequest, NextResponse } from "next/server";

import { fetchBackend, jsonError, parseBackendJson, relayAuthFailure } from "@/app/api/admin/_utils";
import {
  WEIGHT_FINANCE_BACKEND,
  weightCurrentRows,
  weightMethodLabel,
  weightMovementAmount,
  weightMovementLabel,
  weightPeriod,
  weightPeriodRows,
  type WeightFinanceReport,
} from "@/lib/admin/weight-finance";

type BackendStats = {
  totalRevenue?: number;
  todayRevenue?: number;
  totalOrders?: number;
  totalCommission?: number;
  totalDelivery?: number;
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
  const period = new URL(request.url).searchParams.get("period") ?? "month";

  const [statsResponse, transactionsResponse, weightResponse] = await Promise.all([
    fetchBackend(request, `/admin/finance/stats?period=${period}`),
    fetchBackend(request, `/admin/finance/transactions?period=${period}&page=0`),
    fetchBackend(request, `${WEIGHT_FINANCE_BACKEND}?period=${weightPeriod(period)}`),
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
          "Cobranca por peso (nao incluida na receita)",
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

  const summaryRows = [
    ["Periodo", period],
    ["Receita total", Number(stats.totalRevenue ?? 0)],
    ["Receita hoje", Number(stats.todayRevenue ?? 0)],
    ["Pedidos pagos", Number(stats.totalOrders ?? 0)],
    ["Comissoes", Number(stats.totalCommission ?? 0)],
    ["Entregas", Number(stats.totalDelivery ?? 0)],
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
        tx.status ?? "",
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
