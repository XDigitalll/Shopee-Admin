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
  statusCountsErrorAction,
  type BackendStatusCount,
  type QueueStatsOrder,
} from "@/lib/admin/order-status";

type BackendPage<T> = {
  content?: T[];
};

// Estado desta instância do servidor do painel. Servidor (backend) ainda sem /status-counts: conta-se como antes
// e deixa-se de pedir o endereço novo durante 10 minutos (um servidor antigo regista um erro a cada pedido).
const MISSING_RETRY_MS = 10 * 60_000;
let endpointKnownToWork = false;
let endpointMissingUntil = 0;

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
    if (Date.now() < endpointMissingUntil) {
      return await statsFromRecentOrders(request);
    }

    const response = await fetchBackend(request, "/admin/orders/status-counts");
    await relayAuthFailure(response);

    if (!response.ok) {
      if (statusCountsErrorAction(response.status, endpointKnownToWork) === "fallback") {
        endpointMissingUntil = Date.now() + MISSING_RETRY_MS;
        return await statsFromRecentOrders(request);
      }
      return jsonError("Nao foi possivel carregar os totais de pedidos.", response.status);
    }
    endpointKnownToWork = true;

    const rows = (await parseBackendJson<BackendStatusCount[]>(response)) ?? [];
    return NextResponse.json(statsFromStatusCounts(rows));
  } catch (error) {
    const status = Number(error instanceof Error ? error.message : 500);
    return jsonError("Nao foi possivel carregar os totais de pedidos.", Number.isFinite(status) ? status : 500);
  }
}
