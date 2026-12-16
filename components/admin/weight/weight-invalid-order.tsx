"use client";

import Link from "next/link";

import { smallButton } from "@/components/admin/billing/ui";
import { AdminStateCard } from "@/components/admin/feedback-state";
import { WeightBackLink } from "@/components/admin/weight/weight-common";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { hasPermission } from "@/lib/admin/permissions";

/** Número de encomenda inválido no endereço (ex.: letras). Não pede nada ao backend. */
export function WeightInvalidOrder() {
  const { profile } = useAdminAuth();
  const canSeeModule = hasPermission(profile, "weightBilling");

  return (
    <div className="space-y-6">
      <header>
        {canSeeModule ? <WeightBackLink /> : null}
        <h1 className="mt-1 font-[family-name:var(--font-sora)] text-2xl font-semibold text-[var(--color-text-primary)]">
          Cobrança por peso
        </h1>
      </header>
      <AdminStateCard
        title="Número de encomenda inválido"
        message="O endereço não tem um número de encomenda válido. Use o número interno da encomenda, só com algarismos."
        tone="error"
        compact
        action={
          canSeeModule ? (
            <Link href="/admin/weight" className={smallButton}>
              Abrir outra encomenda
            </Link>
          ) : null
        }
      />
    </div>
  );
}
