import { NextRequest, NextResponse } from "next/server";

import {
  fetchBackend,
  jsonError,
  relayAuthFailure,
} from "@/app/api/admin/_utils";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

// Same rules as the backend OrderCancelRequestDTO (@NotBlank, @Size(max = 1000)).
const CANCEL_REASON_MAX_LENGTH = 1000;

export async function PUT(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const body = (await request.json().catch(() => null)) as { reason?: unknown } | null;
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";

  if (!reason) {
    return jsonError("Motivo do cancelamento é obrigatório.", 400);
  }
  if (reason.length > CANCEL_REASON_MAX_LENGTH) {
    return jsonError("Motivo do cancelamento deve ter no máximo 1000 caracteres.", 400);
  }

  const response = await fetchBackend(
    request,
    `/admin/orders/${encodeURIComponent(id)}/cancel`,
    {
      method: "PUT",
      body: JSON.stringify({ reason }),
      headers: { "Content-Type": "application/json" },
    }
  );
  await relayAuthFailure(response);

  if (!response.ok) {
    const errorPayload = (await response.json().catch(() => null)) as { message?: string } | null;
    return jsonError(errorPayload?.message || "Não foi possível cancelar o pedido.", response.status);
  }

  return new NextResponse(null, { status: 204 });
}
