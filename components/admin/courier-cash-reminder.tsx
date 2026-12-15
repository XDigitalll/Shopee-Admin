"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { adminApiFetch } from "@/lib/admin/api-client";
import { formatMoney } from "@/lib/admin/format";
import { COURIER_CASH_ALERT_HOURS, formatHeldFor, type CourierCashSummary } from "@/lib/admin/courier-cash";

/**
 * Lembrete curto no topo das entregas: "Tens X MZN em mao". So aparece quando ha dinheiro em mao.
 * Se falhar a carregar nao mostra nada: o detalhe (e o erro) esta na pagina "Dinheiro em mao".
 */
export function CourierCashReminder() {
  const [summary, setSummary] = useState<CourierCashSummary | null>(null);

  useEffect(() => {
    let active = true;
    adminApiFetch<CourierCashSummary>("/api/admin/delivery/cash/me")
      .then((data) => {
        if (active) setSummary(data);
      })
      .catch(() => {
        if (active) setSummary(null);
      });
    return () => {
      active = false;
    };
  }, []);

  if (!summary || !(Number(summary.cashInHand) > 0)) {
    return null;
  }

  const overdue = summary.overdue;
  return (
    <div
      role={overdue ? "alert" : "status"}
      className={`flex flex-col gap-3 rounded-[20px] border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between ${
        overdue ? "border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B]" : "border-[#FCD34D] bg-[#FFFBEB] text-[#92400E]"
      }`}
    >
      <p>
        <span className="font-black">Tens {formatMoney(summary.cashInHand)} em mao</span>
        {summary.oldestCollectedAt ? ` (${formatHeldFor(summary.oldestCollectedAt)})` : ""}.{" "}
        {overdue
          ? `Ha dinheiro contigo ha mais de ${summary.alertHours ?? COURIER_CASH_ALERT_HOURS}h: transfere hoje para a empresa.`
          : "Transfere para o numero da empresa e regista a referencia."}
      </p>
      <Link href="/admin/delivery/cash" className="admin-button-danger min-h-10 shrink-0 justify-center">
        Transferir para a empresa
      </Link>
    </div>
  );
}
