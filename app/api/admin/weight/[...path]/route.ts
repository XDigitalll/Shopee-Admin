import { NextRequest, NextResponse } from "next/server";

import { fetchBackend, forwardXsrfCookie, jsonError, jsonErrorPayload, parseBackendJson, relayAuthFailure } from "@/app/api/admin/_utils";
import { resolveWeightBackendPath } from "@/lib/admin/weight-proxy";

type RouteContext = { params: Promise<{ path: string[] }> };

// Cobrança por peso (fase 1): só consulta. Encaminha apenas os GET da lista fechada, sem corpo nem parâmetros de
// consulta; a sessão segue pelo cookie httpOnly através de fetchBackend (o browser nunca vê o token).
// Os outros métodos não são exportados, por isso o Next responde 405 sem chamar o backend.
export async function GET(request: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  const backendPath = resolveWeightBackendPath("GET", path);
  if (!backendPath) {
    return jsonError("Operacao nao disponivel.", 404);
  }

  let backendResponse: Response;
  try {
    backendResponse = await fetchBackend(request, backendPath, { method: "GET" });
  } catch {
    return jsonError("Backend inacessivel. Tenta novamente dentro de momentos.", 502);
  }

  await relayAuthFailure(backendResponse);
  const payload = await parseBackendJson<unknown>(backendResponse);
  if (!backendResponse.ok) {
    return jsonErrorPayload(payload, backendResponse.status, "Nao foi possivel consultar a cobranca por peso.");
  }

  const response = NextResponse.json(payload, { status: backendResponse.status });
  // Ligações assinadas e dados financeiros: nunca em cache.
  response.headers.set("Cache-Control", "no-store");
  forwardXsrfCookie(backendResponse, response);
  return response;
}
