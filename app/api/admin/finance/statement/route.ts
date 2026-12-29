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
  period?: Partial<FinancePeriodTotals> | null;
  today?: Partial<FinancePeriodTotals> | null;
};

type BackendCostBreakdown = {
  totalShipping?: number;
  totalCustoms?: number;
  totalInsurance?: number;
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
  const today = financePeriodTotals(stats.today);
  if (!totals || !today) {
    return jsonError("Nao foi possivel obter os totais deste periodo. Tenta novamente.", 502);
  }

  // O peso vai à parte. Se não se conseguir ler, o ficheiro di-lo em vez de o omitir.
  const weight = weightResponse.ok ? await parseBackendJson<WeightFinanceReport>(weightResponse) : null;
  const weightHtml = !weight
    ? `<h2 class="section-title">Cobrança por peso</h2><p>Não foi possível obter estes valores. Gera o extracto novamente.</p>`
    : !weight.visible
      ? ""
      : `<h2 class="section-title">Cobrança por peso</h2>
      <p>Pago à parte. Não está na receita; só entra no total recebido.</p>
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
          <p>Receita líquida</p>
          <strong>${money(totals.netRevenue)}</strong>
        </div>
        <div class="card">
          <p>Saldo da cobrança por peso</p>
          <strong>${money(totals.weightBalance)}</strong>
        </div>
        <div class="card">
          <p>Total recebido (encomendas + peso)</p>
          <strong>${money(totals.totalNet)}</strong>
        </div>
      </div>

      <h2 class="section-title">Resumo executivo</h2>
      <table>
        <tbody>
          ${metricRow("Pedidos pagos", String(totals.orders))}
          ${metricRow("Receita do período", money(totals.revenue))}
          ${metricRow("Taxas PaySuite", money(0 - totals.providerFees))}
          ${metricRow("Devoluções de produtos", money(0 - totals.refunds))}
          ${metricRow("Receita líquida das encomendas", money(totals.netRevenue))}
          ${metricRow("Peso recebido e conferido", money(totals.weightReceived))}
          ${metricRow("Peso devolvido", money(0 - totals.weightRefunded))}
          ${metricRow("Total recebido (encomendas + peso)", money(totals.totalNet))}
        </tbody>
      </table>

      <h2 class="section-title">De onde vem a receita</h2>
      <table>
        <tbody>
          ${metricRow("Loja local", money(totals.internalSales))}
          ${metricRow("Encomendas externas", money(totals.externalSales))}
          ${metricRow("Receita de hoje (encomendas)", money(today.revenue))}
          ${metricRow("Peso recebido hoje", money(today.weightReceived))}
        </tbody>
      </table>

      <h2 class="section-title">Custos já incluídos na receita das encomendas externas</h2>
      <table>
        <tbody>
          ${metricRow("Entrega da loja oficial e envio", money(Number(costs.totalShipping ?? 0)))}
          ${metricRow("Alfândegas", money(Number(costs.totalCustoms ?? 0)))}
          ${metricRow("Reserva para devoluções e perdas", money(Number(costs.totalInsurance ?? 0)))}
        </tbody>
      </table>

      <h2 class="section-title">Taxas de entrega (cobradas à parte)</h2>
      <table>
        <tbody>
          ${metricRow("Taxas de entrega marcadas", money(totals.delivery))}
          ${metricRow("Devoluções de taxas de entrega", money(totals.deliveryRefunds))}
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
