import { NextRequest, NextResponse } from "next/server";

import { fetchBackend, jsonErrorPayload, parseBackendJson, relayAuthFailure } from "@/app/api/admin/_utils";

// Dinheiro vivo com estafetas: saldo por detentor e transferencias por confirmar.
export async function GET(request: NextRequest) {
  const response = await fetchBackend(request, "/admin/finance/cod-cash/holders");
  await relayAuthFailure(response);

  const payload = await parseBackendJson<unknown>(response);
  if (!response.ok) {
    return jsonErrorPayload(payload, response.status, "Nao foi possivel carregar o dinheiro com estafetas.");
  }
  return NextResponse.json(Array.isArray(payload) ? payload : []);
}
