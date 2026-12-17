import { NextRequest, NextResponse } from "next/server";

import { fetchBackend, forwardXsrfCookie, jsonError, jsonErrorPayload, parseBackendJson, relayAuthFailure } from "@/app/api/admin/_utils";
import { isWeightFileBackendPath, resolveWeightBackendPath, weightFileType, type WeightProxyMethod } from "@/lib/admin/weight-proxy";

type RouteContext = { params: Promise<{ path: string[] }> };

// Cobrança por peso. Encaminha só os endpoints da lista fechada (weight-proxy.ts), sem parâmetros de consulta:
// os GET de consulta e as escritas aprovadas (fase 2: recepção de pacote; fases 3.1 e 3.2: tarifa, taxa mínima,
// correcção, anulação, declarar e reabrir a recepção), com o corpo em bytes (JSON ou multipart, Content-Type do
// browser) e a Idempotency-Key preservada. A sessão segue pelo cookie httpOnly através de fetchBackend (o browser nunca vê o
// token). PUT, PATCH e DELETE não são exportados, por isso o Next responde 405 sem chamar o backend.
// Fase 3.0: os ficheiros privados (fotografias e comprovativos) passam em BYTES, em stream, sem ligação temporária.
async function proxy(request: NextRequest, context: RouteContext, method: WeightProxyMethod) {
  const { path } = await context.params;
  const backendPath = resolveWeightBackendPath(method, path);
  if (!backendPath) {
    return jsonError("Operacao nao disponivel.", 404);
  }

  const headers = new Headers();
  const isFile = method === "GET" && isWeightFileBackendPath(backendPath);
  if (isFile) headers.set("Accept", "*/*");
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
  if (isFile && backendResponse.ok) {
    return fileResponse(backendResponse);
  }
  const payload = await parseBackendJson<unknown>(backendResponse);
  if (!backendResponse.ok) {
    return jsonErrorPayload(
      payload,
      backendResponse.status,
      method === "GET" ? "Nao foi possivel consultar a cobranca por peso." : "Nao foi possivel concluir a operacao.",
    );
  }

  const response = NextResponse.json(payload, { status: backendResponse.status });
  // Dados financeiros: nunca em cache.
  response.headers.set("Cache-Control", "no-store");
  forwardXsrfCookie(backendResponse, response);
  return response;
}

/**
 * Ficheiro privado: os bytes seguem em stream (sem os carregar em memória). Só os tipos da lista fechada; nunca em
 * cache; o navegador não pode interpretar o ficheiro como outro tipo nem executar nada nele.
 */
function fileResponse(backendResponse: Response) {
  const type = weightFileType(backendResponse.headers.get("content-type"));
  if (!type || !backendResponse.body) {
    void backendResponse.body?.cancel();
    return jsonError("O ficheiro nao pode ser mostrado.", 502);
  }
  const headers = new Headers({
    "Content-Type": type,
    "Cache-Control": "private, no-store, max-age=0",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  const length = backendResponse.headers.get("content-length");
  if (length && /^\d+$/.test(length)) headers.set("Content-Length", length);
  const disposition = backendResponse.headers.get("content-disposition");
  if (disposition && /^inline; filename="[a-z0-9.-]+"$/.test(disposition)) headers.set("Content-Disposition", disposition);
  const response = new NextResponse(backendResponse.body, { status: 200, headers });
  forwardXsrfCookie(backendResponse, response);
  return response;
}

export async function GET(request: NextRequest, context: RouteContext) {
  return proxy(request, context, "GET");
}

export async function POST(request: NextRequest, context: RouteContext) {
  return proxy(request, context, "POST");
}
