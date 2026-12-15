import { NextRequest, NextResponse } from "next/server";

import { fetchBackend, jsonErrorPayload, parseBackendJson, relayAuthFailure } from "@/app/api/admin/_utils";

// O estafeta diz que transferiu o dinheiro em mao para a conta da empresa. O financeiro confirma depois.
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const response = await fetchBackend(request, "/admin/delivery/cash/handovers", {
    method: "POST",
    body: JSON.stringify(body ?? {}),
    headers: { "Content-Type": "application/json" },
  });
  await relayAuthFailure(response);

  const payload = await parseBackendJson<unknown>(response);
  if (!response.ok) {
    return jsonErrorPayload(payload, response.status, "Nao foi possivel registar a transferencia.");
  }
  return NextResponse.json(payload);
}
