import { NextRequest, NextResponse } from "next/server";

import { fetchBackend, jsonError, parseBackendJson, relayAuthFailure } from "@/app/api/admin/_utils";
import { financePeriod, financePeriodLabel, financePeriodTitle, financePeriodTotals, type FinancePeriodTotals } from "@/lib/admin/finance-period";
import {
  WEIGHT_FINANCE_BACKEND,
  weightCurrentRows,
  weightPeriodRows,
  type WeightFinanceReport,
} from "@/lib/admin/weight-finance";

type BackendStats = {
  todayRevenue?: number;
  period?: Partial<FinancePeriodTotals> | null;
};

type BackendCostBreakdown = {
  totalSiteTax?: number;
  totalExternalCommission?: number;
  totalInsurance?: number;
  totalCustoms?: number;
  totalOperationalCost?: number;
};

function money(value: number) {
  return new Intl.NumberFormat("pt-PT", {
    style: "currency",
    currency: "MZN",
    minimumFractionDigits: 2,
  }).format(value);
}

function metricRow(label: string, value: string) {
  return `<tr><td>${label}</td><td>${value}</td></tr>`;
}

export async function GET(request: NextRequest) {
  const period = financePeriod(new URL(request.url).searchParams.get("period"));

  const [statsResponse, costResponse, weightResponse] = await Promise.all([
    fetchBackend(request, `/admin/finance/stats?period=${period}`),
    fetchBackend(request, `/admin/finance/cost-breakdown?period=${period}`),
    fetchBackend(request, `${WEIGHT_FINANCE_BACKEND}?period=${period}`),
  ]);

  await relayAuthFailure(statsResponse);

  if (!statsResponse.ok || !costResponse.ok) {
    return jsonError("Nao foi possivel gerar o extracto financeiro.", statsResponse.ok ? costResponse.status : statsResponse.status);
  }

  const stats = statsResponse.ok
    ? ((await parseBackendJson<BackendStats>(statsResponse)) ?? {})
    : {};
  const costs = costResponse.ok
    ? ((await parseBackendJson<BackendCostBreakdown>(costResponse)) ?? {})
    : {};

  const totals = financePeriodTotals(stats.period);
  if (!totals) {
    return jsonError("Nao foi possivel obter os totais deste periodo. Tenta novamente.", 502);
  }

  // O peso vai à parte. Se não se conseguir ler, o ficheiro di-lo em vez de o omitir.
  const weight = weightResponse.ok ? await parseBackendJson<WeightFinanceReport>(weightResponse) : null;
  const weightHtml = !weight
    ? `<h2 class="section-title">Cobrança por peso</h2><p>Não foi possível obter estes valores. Gera o extracto novamente.</p>`
    : !weight.visible
      ? ""
      : `<h2 class="section-title">Cobrança por peso</h2>
      <p>Pago à parte. Não está incluído na receita.</p>
      <table>
        <tbody>
          <tr><th colspan="2">No período (${financePeriodLabel(period)})</th></tr>
          ${weightPeriodRows(weight).map((row) => metricRow(row.label, money(row.amount))).join("\n          ")}
          <tr><th colspan="2">Situação actual</th></tr>
          ${weightCurrentRows(weight).map((row) => metricRow(row.label, money(row.amount))).join("\n          ")}
        </tbody>
      </table>`;

  const html = `<!DOCTYPE html>
<html lang="pt">
  <head>
    <meta charset="utf-8" />
    <title>Extracto financeiro: ${financePeriodTitle(period)}</title>
    <style>
      body { font-family: Arial, sans-serif; background: #f6f8fb; color: #122033; margin: 0; padding: 32px; }
      .sheet { max-width: 920px; margin: 0 auto; background: #ffffff; border-radius: 24px; padding: 32px; box-shadow: 0 16px 40px rgba(15, 23, 42, 0.08); }
      h1 { margin: 0 0 8px; font-size: 28px; }
      p { margin: 0; line-height: 1.5; }
      .eyebrow { color: #e8431a; text-transform: uppercase; font-size: 12px; letter-spacing: 0.18em; font-weight: 700; }
      .grid { display: grid; gap: 16px; grid-template-columns: repeat(2, minmax(0, 1fr)); margin-top: 24px; }
      .card { border: 1px solid #e6ebf2; border-radius: 18px; padding: 18px; background: #fbfcfe; }
      .card strong { display: block; margin-top: 10px; font-size: 24px; }
      table { width: 100%; border-collapse: collapse; margin-top: 24px; }
      td, th { padding: 12px 10px; border-bottom: 1px solid #e6ebf2; text-align: left; }
      th { font-size: 12px; text-transform: uppercase; letter-spacing: 0.12em; color: #5b6478; }
      .section-title { margin-top: 32px; font-size: 20px; }
    </style>
  </head>
  <body>
    <div class="sheet">
      <div class="eyebrow">Financas</div>
      <h1>Extracto financeiro</h1>
      <p>Periodo consultado: <strong>${financePeriodTitle(period)}</strong></p>

      <div class="grid">
        <div class="card">
          <p>Receita do período</p>
          <strong>${money(totals.revenue)}</strong>
        </div>
        <div class="card">
          <p>Comissoes</p>
          <strong>${money(totals.commission)}</strong>
        </div>
        <div class="card">
          <p>Delivery</p>
          <strong>${money(totals.delivery)}</strong>
        </div>
        <div class="card">
          <p>Vendas internas</p>
          <strong>${money(totals.internalSales)}</strong>
        </div>
        <div class="card">
          <p>Vendas externas</p>
          <strong>${money(totals.externalSales)}</strong>
        </div>
      </div>

      <h2 class="section-title">Resumo executivo</h2>
      <table>
        <tbody>
          ${metricRow("Pedidos pagos", String(totals.orders))}
          ${metricRow("Receita do período", money(totals.revenue))}
          ${metricRow("Taxas PaySuite", money(0 - totals.providerFees))}
          ${metricRow("Devoluções de produtos", money(0 - totals.refunds))}
          ${metricRow("Receita líquida", money(totals.netRevenue))}
          ${metricRow("Devoluções de taxas de entrega (cobradas à parte)", money(totals.deliveryRefunds))}
          ${metricRow("Receita de hoje", money(Number(stats.todayRevenue ?? 0)))}
          ${metricRow("Margem estimada", money(totals.estimatedMargin))}
          ${metricRow("Taxa do site", money(Number(costs.totalSiteTax ?? 0)))}
          ${metricRow("Delivery", money(totals.delivery))}
          ${metricRow("Comissao externa", money(Number(costs.totalExternalCommission ?? 0)))}
          ${metricRow("Seguro e risco", money(Number(costs.totalInsurance ?? 0)))}
          ${metricRow("Alfandegas", money(Number(costs.totalCustoms ?? 0)))}
          ${metricRow("Taxa das alfândegas sul-africana", money(Number(costs.totalOperationalCost ?? 0)))}
        </tbody>
      </table>
      ${weightHtml}
    </div>
  </body>
</html>`;

  return new NextResponse(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": `attachment; filename="extracto-${period}.html"`,
      "Cache-Control": "no-store",
    },
  });
}
