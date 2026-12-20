import { NextRequest, NextResponse } from "next/server";

import { fetchBackend, forwardXsrfCookie, jsonError, jsonErrorPayload, parseBackendJson, relayAuthFailure } from "@/app/api/admin/_utils";

// Fase 3.12 (decisão D) — ligar ou desligar a cobrança por peso para encomendas externas novas.
// Só encaminha GET e PUT para /super-admin/weight-billing/switch (só SUPER_ADMIN no backend, com motivo e histórico;
// só liga com uma tarifa em vigor). Encomendas já criadas nunca mudam.
const BACKEND_PATH = "/super-admin/weight-billing/switch";

async function proxy(request: NextRequest, method: "GET" | "PUT") {
  let backendResponse: Response;
  try {
    backendResponse = await fetchBackend(request, BACKEND_PATH, {
      method,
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
      method === "GET" ? "Nao foi possivel consultar o estado da cobranca por peso." : "Nao foi possivel alterar a cobranca por peso.",
    );
  }

  const response = NextResponse.json(payload, { status: backendResponse.status });
  response.headers.set("Cache-Control", "no-store");
  forwardXsrfCookie(backendResponse, response);
  return response;
}

export async function GET(request: NextRequest) {
  return proxy(request, "GET");
}

export async function PUT(request: NextRequest) {
  return proxy(request, "PUT");
}
