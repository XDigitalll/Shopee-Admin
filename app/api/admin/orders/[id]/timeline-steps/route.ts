import { NextRequest, NextResponse } from "next/server";

import { fetchBackend, jsonError, parseBackendJson, relayAuthFailure } from "@/app/api/admin/_utils";
import type { TrackingStep } from "@/lib/admin/types";

type RouteContext = {
  params: Promise<{ id: string }>;
};

/**
 * Linha do tempo detalhada de uma encomenda, para o "Rastreador" da gaveta de pedidos. A lista de pedidos vem
 * sem ela (view=summary, muito mais leve); a gaveta pede-a aqui ao abrir. Mesmas permissões da lista.
 */
export async function GET(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  if (!/^\d+$/.test(id)) {
    return jsonError("Pedido inválido.", 400);
  }

  const response = await fetchBackend(request, `/admin/orders/${encodeURIComponent(id)}`);
  await relayAuthFailure(response);
  if (!response.ok) {
    return jsonError("Não foi possível carregar o rastreador.", response.status);
  }

  const order = await parseBackendJson<{ trackingDetailSteps?: TrackingStep[] | null }>(response);
  return NextResponse.json({ trackingDetailSteps: order?.trackingDetailSteps ?? [] });
}
