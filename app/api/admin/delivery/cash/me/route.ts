import { NextRequest, NextResponse } from "next/server";

import { fetchBackend, jsonErrorPayload, parseBackendJson, relayAuthFailure } from "@/app/api/admin/_utils";

// Dinheiro vivo que o proprio utilizador (estafeta) tem em mao e as suas transferencias para a empresa.
export async function GET(request: NextRequest) {
  const response = await fetchBackend(request, "/admin/delivery/cash/me");
  await relayAuthFailure(response);

  const payload = await parseBackendJson<unknown>(response);
  if (!response.ok) {
    return jsonErrorPayload(payload, response.status, "Nao foi possivel carregar o dinheiro em mao.");
  }
  return NextResponse.json(payload);
}
