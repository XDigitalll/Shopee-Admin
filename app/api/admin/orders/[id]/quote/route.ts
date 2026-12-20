import { NextRequest, NextResponse } from "next/server";

import {
  fetchBackend,
  jsonError,
  jsonErrorPayload,
  parseBackendJson,
  relayAuthFailure,
} from "@/app/api/admin/_utils";
import type { QuoteSubmissionPayload } from "@/lib/admin/types";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

type ExistingOrderResponse = {
  activeQuote?: unknown | null;
};

function normalizePayload(payload: QuoteSubmissionPayload) {
  const normalized: Record<string, unknown> = {
    baseAmount: Number(payload.baseAmount || 0),
    routeId: payload.routeId ?? null,
    shippingFee: Number(payload.shippingFee || 0),
    // Sem frete tem de ir explícito: com 0, o backend usa o valor da rota.
    ...(typeof payload.shippingEnabled === "boolean" ? { shippingEnabled: payload.shippingEnabled } : {}),
    currency: payload.currency || "ZAR",
    commissionPercentage: Number(payload.commissionPercentage || 0),
    returnRiskPercentage: Number(payload.returnRiskPercentage || 0),
    customsType: payload.customsType || "PERCENT",
    customsValue: Number(payload.customsValue ?? payload.operationalCostPercentage ?? 0),
    operationalCostPercentage: Number(payload.operationalCostPercentage || 0),
    urgentPercentage: 0,
    urgentAmount: 0,
  };

  if (payload.exchangeRate != null) {
    normalized.exchangeRate = Number(payload.exchangeRate || 0);
  }

  // Cotacao por produto: preco unitario de cada produto (o backend recalcula o valor dos produtos).
  if (Array.isArray(payload.lines) && payload.lines.length) {
    normalized.lines = payload.lines.map((line) => ({
      lineId: Number(line.lineId),
      unitPrice: Number(line.unitPrice || 0),
      // Cotacao com varias rotas: rota de cada produto (o backend agrupa por rota).
      ...(line.routeId != null ? { routeId: Number(line.routeId) } : {}),
    }));
  }

  if (Array.isArray(payload.routeGroups) && payload.routeGroups.length) {
    normalized.routeGroups = payload.routeGroups.map((group) => ({
      routeId: Number(group.routeId),
      ...(group.exchangeRate ? { exchangeRate: Number(group.exchangeRate) } : {}),
      ...(group.shippingFee ? { shippingFee: Number(group.shippingFee) } : {}),
      ...(typeof group.shippingEnabled === "boolean" ? { shippingEnabled: group.shippingEnabled } : {}),
      ...(group.commissionPercentage != null ? { commissionPercentage: Number(group.commissionPercentage) } : {}),
    }));
  }

  return normalized;
}

export async function POST(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const body = (await request.json()) as QuoteSubmissionPayload;

  const detailResponse = await fetchBackend(
    request,
    `/admin/orders/filters?orderId=${encodeURIComponent(id)}&page=0&size=1`
  );
  await relayAuthFailure(detailResponse);

  if (!detailResponse.ok) {
    return jsonError("Nao foi possivel carregar o pedido antes de enviar a cotacao.", detailResponse.status);
  }

  const detailPayload = await parseBackendJson<{ content?: ExistingOrderResponse[] }>(detailResponse);
  const order = detailPayload?.content?.[0];
  const endpoint = order?.activeQuote
    ? `/admin/orders/${encodeURIComponent(id)}/quote/update`
    : `/admin/orders/${encodeURIComponent(id)}/quote`;

  const response = await fetchBackend(request, endpoint, {
    method: order?.activeQuote ? "PUT" : "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(normalizePayload(body)),
  });
  await relayAuthFailure(response);

  if (!response.ok) {
    const action = order?.activeQuote ? "actualizar" : "enviar";
    const payload = await parseBackendJson<unknown>(response);
    return jsonErrorPayload(payload, response.status, `Nao foi possivel ${action} a cotacao.`);
  }

  void fetchBackend(request, `/admin/orders/${encodeURIComponent(id)}/quote-draft`, { method: "DELETE" });
  return NextResponse.json(await response.json().catch(() => null));
}
