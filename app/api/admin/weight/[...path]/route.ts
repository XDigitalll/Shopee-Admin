import { NextRequest, NextResponse } from "next/server";

import { fetchBackend, forwardXsrfCookie, jsonError, jsonErrorPayload, parseBackendJson, relayAuthFailure } from "@/app/api/admin/_utils";
import { resolveWeightBackendPath, type WeightProxyMethod } from "@/lib/admin/weight-proxy";

type RouteContext = { params: Promise<{ path: string[] }> };

// Cobrança por peso. Encaminha só os endpoints da lista fechada (weight-proxy.ts), sem parâmetros de consulta:
// os GET de consulta e, na fase 2, o POST de recepção de pacote (multipart com a fotografia da balança, corpo em bytes
// e Idempotency-Key preservada). A sessão segue pelo cookie httpOnly através de fetchBackend (o browser nunca vê o
// token). PUT, PATCH e DELETE não são exportados, por isso o Next responde 405 sem chamar o backend.
async function proxy(request: NextRequest, context: RouteContext, method: WeightProxyMethod) {
  const { path } = await context.params;
  const backendPath = resolveWeightBackendPath(method, path);
  if (!backendPath) {
    return jsonError("Operacao nao disponivel.", 404);
  }

  const headers = new Headers();
  if (method === "POST") {
    const idempotencyKey = request.headers.get("idempotency-key");
    if (idempotencyKey) headers.set("Idempotency-Key", idempotencyKey);
  }

  let backendResponse: Response;
  try {
    backendResponse = await fetchBackend(request, backendPath, {
      method,
      headers,
      body: method === "GET" ? undefined : await request.arrayBuffer(),
    });
  } catch {
    return jsonError("Backend inacessivel. Tenta novamente dentro de momentos.", 502);
  }

  await relayAuthFailure(backendResponse);
  const payload = await parseBackendJson<unknown>(backendResponse);
  if (!backendResponse.ok) {
    return jsonErrorPayload(
      payload,
      backendResponse.status,
      method === "GET" ? "Nao foi possivel consultar a cobranca por peso." : "Nao foi possivel registar o pacote.",
    );
  }

  const response = NextResponse.json(payload, { status: backendResponse.status });
  // Ligações assinadas e dados financeiros: nunca em cache.
  response.headers.set("Cache-Control", "no-store");
  forwardXsrfCookie(backendResponse, response);
  return response;
}

export async function GET(request: NextRequest, context: RouteContext) {
  return proxy(request, context, "GET");
}

export async function POST(request: NextRequest, context: RouteContext) {
  return proxy(request, context, "POST");
}
