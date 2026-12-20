import { NextRequest, NextResponse } from "next/server";

import { fetchBackend, jsonError, parseBackendJson, relayAuthFailure } from "@/app/api/admin/_utils";
import { financePeriod } from "@/lib/admin/finance-period";
import { WEIGHT_FINANCE_BACKEND, type WeightFinanceReport } from "@/lib/admin/weight-finance";

// Fase 3.13 — dinheiro da cobrança por peso, à parte da receita. Só consulta.
export async function GET(request: NextRequest) {
  const period = financePeriod(new URL(request.url).searchParams.get("period"));
  const response = await fetchBackend(request, `${WEIGHT_FINANCE_BACKEND}?period=${period}`);
  await relayAuthFailure(response);
  if (!response.ok) {
    return jsonError("Não foi possível carregar a cobrança por peso.", response.status);
  }
  return NextResponse.json(await parseBackendJson<WeightFinanceReport>(response), {
    headers: { "Cache-Control": "no-store" },
  });
}
