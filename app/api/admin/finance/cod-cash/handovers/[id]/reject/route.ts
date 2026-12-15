import { NextRequest, NextResponse } from "next/server";

import { fetchBackend, jsonError, jsonErrorPayload, parseBackendJson, relayAuthFailure } from "@/app/api/admin/_utils";

type RouteContext = {
  params: Promise<{ id: string }>;
};

// O financeiro nao encontrou a transferencia: o dinheiro volta a contar como em mao do estafeta.
export async function PATCH(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  if (!/^\d+$/.test(id)) {
    return jsonError("Transferencia invalida.", 400);
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const response = await fetchBackend(request, `/admin/finance/cod-cash/handovers/${id}/reject`, {
    method: "PATCH",
    body: JSON.stringify(body ?? {}),
    headers: { "Content-Type": "application/json" },
  });
  await relayAuthFailure(response);

  const payload = await parseBackendJson<unknown>(response);
  if (!response.ok) {
    return jsonErrorPayload(payload, response.status, "Nao foi possivel rejeitar a transferencia.");
  }
  return NextResponse.json(payload);
}
