import { NextRequest, NextResponse } from "next/server";
import { fetchBackend, forwardXsrfCookie, jsonErrorPayload, parseBackendJson, relayAuthFailure } from "@/app/api/admin/_utils";
import { privateFileResponse } from "@/app/api/admin/_private-file";

type RouteContext = {
  params: Promise<{ path: string[] }>;
};

async function proxy(request: NextRequest, context: RouteContext, method: "GET" | "POST" | "PATCH" | "PUT") {
  const { path } = await context.params;
  const suffix = path.map(encodeURIComponent).join("/");
  const backendPath = `/admin/payment-submissions/${suffix}${method === "GET" ? new URL(request.url).search : ""}`;
  // Comprovativo: ficheiro privado, segue em bytes e nunca como ligação.
  const isProof = method === "GET" && path.length === 2 && /^\d+$/.test(path[0]) && path[1] === "proof";
  const backendResponse = await fetchBackend(request, backendPath, {
    method,
    headers: isProof ? { Accept: "*/*" } : undefined,
    body: method === "GET" ? undefined : await request.text(),
  });
  await relayAuthFailure(backendResponse);
  if (isProof && backendResponse.ok) return privateFileResponse(backendResponse);
  const payload = await parseBackendJson<unknown>(backendResponse);

  if (!backendResponse.ok) {
    return jsonErrorPayload(payload, backendResponse.status, "Nao foi possivel processar submissao de pagamento.");
  }

  const response = NextResponse.json(payload, { status: backendResponse.status });
  forwardXsrfCookie(backendResponse, response);
  return response;
}

export async function GET(request: NextRequest, context: RouteContext) {
  return proxy(request, context, "GET");
}

export async function POST(request: NextRequest, context: RouteContext) {
  return proxy(request, context, "POST");
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  return proxy(request, context, "PATCH");
}

export async function PUT(request: NextRequest, context: RouteContext) {
  return proxy(request, context, "PUT");
}
