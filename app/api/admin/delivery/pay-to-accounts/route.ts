import { NextRequest, NextResponse } from "next/server";

import { fetchBackend, jsonError, parseBackendJson, relayAuthFailure } from "@/app/api/admin/_utils";

// Contas da empresa para onde o cliente transfere na porta (M-Pesa, e-Mola, banco).
// Usa o endpoint publico das definicoes de pagamento: o estafeta e o gestor de entregas
// nao tem acesso a /admin/finance/payment-settings, mas precisam de mostrar o numero ao cliente.
const DOOR_TRANSFER_METHODS = new Set(["MPESA", "EMOLA", "BANK_TRANSFER"]);

type PublicPaymentSetting = {
  method?: string | null;
  accountNumber?: string | null;
  accountHolder?: string | null;
  bankName?: string | null;
  priority?: number | null;
  instructions?: string | null;
};

export async function GET(request: NextRequest) {
  const response = await fetchBackend(request, "/api/payment-settings/public");
  await relayAuthFailure(response);

  const payload = await parseBackendJson<unknown>(response);
  if (!response.ok) {
    // Erro do servidor nao e o mesmo que "nenhuma conta configurada": o modal mostra mensagens diferentes.
    return jsonError("Nao foi possivel carregar o numero da empresa.", response.status);
  }
  if (!Array.isArray(payload)) {
    return NextResponse.json([]);
  }

  const accounts = (payload as PublicPaymentSetting[])
    .filter((item) => DOOR_TRANSFER_METHODS.has(String(item.method ?? "")) && item.accountNumber)
    .sort((left, right) => Number(left.priority ?? 99) - Number(right.priority ?? 99))
    .map((item) => ({
      method: String(item.method),
      accountNumber: String(item.accountNumber),
      accountHolder: item.accountHolder ?? null,
      bankName: item.bankName ?? null,
      instructions: item.instructions ?? null,
    }));

  return NextResponse.json(accounts);
}
