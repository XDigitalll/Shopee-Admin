"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { EmptyNote, Fact, Section, dateTime, money, primaryButton, smallButton } from "@/components/admin/billing/ui";
import { ActionError, AdminBanner } from "@/components/admin/feedback-state";
import { WeightLoadError, WeightLoading, useWeightResource } from "@/components/admin/weight/weight-common";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { hasPermission } from "@/lib/admin/permissions";
import { parseOrderIdInput, weightOrderPagePath, weightRatesPath, type WeightRatesView } from "@/lib/admin/weight-billing";

/** Visão geral do módulo (fase 1: abrir uma encomenda e ver a tarifa em vigor). */
export function WeightOverviewView() {
  const { profile } = useAdminAuth();
  const canReadRates = hasPermission(profile, "weightRates");

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-[family-name:var(--font-sora)] text-2xl font-semibold text-[var(--color-text-primary)]">
          Cobrança por peso
        </h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Pacotes pesados à chegada a Maputo, cobranças por kg e pagamentos. Nesta fase o módulo é só de consulta.
        </p>
      </header>

      <OpenOrder />
      {canReadRates ? <CurrentRate /> : null}

      <Section title="Filas de trabalho">
        <EmptyNote>
          As listas de pacotes por receber, cobranças por pagar e pedidos à espera das Finanças chegam numa fase seguinte.
        </EmptyNote>
      </Section>
    </div>
  );
}

function OpenOrder() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const id = parseOrderIdInput(value);
    if (!id) {
      setError("Indique o número interno da encomenda (só algarismos).");
      return;
    }
    setError("");
    router.push(weightOrderPagePath(id));
  }

  return (
    <Section title="Abrir uma encomenda" description="Consulte pacotes, cobranças e pagamentos de uma encomenda com cobrança por peso.">
      {/* Campo e botão na mesma linha (mesma altura); a ajuda fica por baixo, para não desalinhar o botão. */}
      <form onSubmit={submit} className="max-w-md text-sm">
        <label htmlFor="weight-order-id" className="font-semibold text-[var(--color-text-primary)]">
          Número da encomenda
        </label>
        <div className="mt-1.5 flex items-stretch gap-3">
          <input
            id="weight-order-id"
            className="admin-input min-w-0 flex-1"
            inputMode="numeric"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="Ex.: 1234"
            aria-invalid={Boolean(error)}
            aria-describedby="weight-order-id-hint"
          />
          <button type="submit" className={`${primaryButton} shrink-0`}>
            Abrir
          </button>
        </div>
        <p id="weight-order-id-hint" className="mt-1 text-xs text-[var(--color-text-secondary)]">
          O número interno (ID) que aparece no detalhe da encomenda.
        </p>
      </form>
      {error ? (
        <div className="mt-3">
          <ActionError message={error} />
        </div>
      ) : null}
    </Section>
  );
}

function CurrentRate() {
  const { data, error, loading, reload } = useWeightResource<WeightRatesView>(weightRatesPath());
  return (
    <Section
      title="Tarifa em vigor"
      action={
        <Link href="/admin/weight/rates" className={smallButton}>
          Ver histórico
        </Link>
      }
    >
      {loading && !data ? <WeightLoading message="A obter a tarifa em vigor." /> : null}
      {error && !data ? (
        <WeightLoadError error={error} onRetry={reload} deniedMessage="O seu cargo não consulta as tarifas." />
      ) : null}
      {data ? (
        data.current ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Fact label="Tarifa">{money(data.current.ratePerKg, data.current.currency ?? "MZN")} / kg</Fact>
            <Fact label="Em vigor desde">{dateTime(data.current.effectiveFrom)}</Fact>
          </div>
        ) : (
          <AdminBanner message="Ainda não há tarifa em vigor." />
        )
      ) : null}
    </Section>
  );
}
