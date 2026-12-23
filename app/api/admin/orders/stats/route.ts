import { NextRequest, NextResponse } from "next/server";

import {
  fetchBackend,
  jsonError,
  parseBackendJson,
  relayAuthFailure,
} from "@/app/api/admin/_utils";
import {
  statsFromOrders,
  statsFromStatusCounts,
  type BackendStatusCount,
  type QueueStatsOrder,
} from "@/lib/admin/order-status";

type BackendPage<T> = {
  content?: T[];
};

// Servidor ainda sem /status-counts (um servidor antigo responde 400/500 a este endereço): conta-se como antes.
const FALLBACK_STATUSES = new Set([400, 404, 405, 500, 501]);

/** Recuo: as 250 encomendas mais recentes, como antes (agora na versão leve, sem linhas do tempo). */
async function statsFromRecentOrders(request: NextRequest) {
  const response = await fetchBackend(request, "/admin/orders?page=0&size=250&view=summary");
  await relayAuthFailure(response);

  if (!response.ok) {
    return jsonError("Nao foi possivel carregar os totais de pedidos.", response.status);
  }

  const payload = await parseBackendJson<BackendPage<QueueStatsOrder>>(response);
  return NextResponse.json(statsFromOrders(payload?.content ?? []));
}

export async function GET(request: NextRequest) {
  try {
    // Contagens feitas na base de dados, de TODAS as encomendas (antes: as 250 mais recentes, cada uma
    // completa, ~2 MB). As filas e as regras são exactamente as mesmas (lib/admin/order-queue-stats).
    const response = await fetchBackend(request, "/admin/orders/status-counts");
    await relayAuthFailure(response);

    if (FALLBACK_STATUSES.has(response.status)) {
      return await statsFromRecentOrders(request);
    }
    if (!response.ok) {
      return jsonError("Nao foi possivel carregar os totais de pedidos.", response.status);
    }

    const rows = (await parseBackendJson<BackendStatusCount[]>(response)) ?? [];
    return NextResponse.json(statsFromStatusCounts(rows));
  } catch (error) {
    const status = Number(error instanceof Error ? error.message : 500);
    return jsonError("Nao foi possivel carregar os totais de pedidos.", Number.isFinite(status) ? status : 500);
  }
}
