import { NextRequest, NextResponse } from "next/server";

import { fetchBackend, forwardXsrfCookie, jsonError, jsonErrorPayload, parseBackendJson, relayAuthFailure } from "@/app/api/admin/_utils";
import { forwardQuery, resolveBillingBackendPath, type ProxyMethod } from "@/lib/admin/billing-proxy";

type RouteContext = { params: Promise<{ path: string[] }> };

// Facturacao, reembolsos e reconciliacao: so encaminha os endpoints da lista fechada.
// O corpo segue em bytes (JSON ou multipart com comprovativo) e a Idempotency-Key e preservada.
async function proxy(request: NextRequest, context: RouteContext, method: ProxyMethod) {
  const { path } = await context.params;
  const backendPath = resolveBillingBackendPath(method, path);
  if (!backendPath) {
    return jsonError("Operacao nao disponivel.", 404);
  }

  const headers = new Headers();
  const idempotencyKey = request.headers.get("idempotency-key");
  if (idempotencyKey) headers.set("Idempotency-Key", idempotencyKey);

  let backendResponse: Response;
  try {
    backendResponse = await fetchBackend(request, `${backendPath}${forwardQuery(new URL(request.url).searchParams)}`, {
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
    return jsonErrorPayload(payload, backendResponse.status, "Nao foi possivel concluir a operacao financeira.");
  }

  const response = NextResponse.json(payload, { status: backendResponse.status });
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

export async function PUT(request: NextRequest, context: RouteContext) {
  return proxy(request, context, "PUT");
}
