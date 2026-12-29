"use client";

import { money, smallButton } from "@/components/admin/billing/ui";
import { useWeightResource } from "@/components/admin/weight/weight-common";
import {
  estimatePackageAmount,
  formatKg,
  parseWeightKgInput,
  rateTiers,
  tierRangeLabel,
  weightRatesPath,
  type WeightMinimumView,
  type WeightRatesView,
} from "@/lib/admin/weight-billing";

/**
 * Valor do pacote enquanto se escreve o peso. É só uma previsão com a tarifa em vigor: quem calcula e grava o valor é o
 * backend ao registar, por isso uma falha aqui nunca impede o registo.
 */
export function WeightPackageEstimate({ weight, minimum }: { weight: string; minimum: WeightMinimumView | null }) {
  const { data, error, loading, reload } = useWeightResource<WeightRatesView>(weightRatesPath());
  const rate = data?.current ?? null;
  const weightKg = parseWeightKgInput(weight);
  const estimate = rate && weightKg ? estimatePackageAmount(rate, weightKg) : null;
  const tiers = rate ? rateTiers(rate) : [];
  const currency = rate?.currency ?? "MZN";
  const hasMinimum = minimum?.minimumAmountMzn != null && minimum.minimumAmountMzn !== "";

  let detail = "Escreva o peso para ver o valor.";
  if (loading && !data) detail = "A carregar a tarifa…";
  else if (error) detail = "Não foi possível carregar a tarifa. Pode registar na mesma: o sistema calcula o valor.";
  else if (!rate) detail = "Ainda não há tarifa por kg em vigor.";
  else if (estimate) detail = `${formatKg(weightKg)} × ${money(estimate.ratePerKg, currency)} por kg`;
  else if (weight.trim()) detail = "Peso incompleto ou inválido (ex.: 1,250).";

  return (
    <div
      className={`rounded-2xl border-2 p-4 ${
        estimate ? "border-[var(--color-danger)] bg-[rgba(232,67,26,0.08)]" : "border-[var(--color-border)] bg-[var(--color-background-tertiary)]"
      }`}
    >
      <div aria-live="polite">
        <p className="text-sm font-semibold text-[var(--color-text-primary)]">Valor a cobrar por este pacote</p>
        <p className="mt-1 font-[family-name:var(--font-sora)] text-3xl font-bold text-[var(--color-text-primary)] sm:text-4xl">
          {estimate ? money(estimate.amountMzn, currency) : "—"}
        </p>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{detail}</p>
      </div>
      {error ? (
        <button type="button" className={`${smallButton} mt-2`} onClick={reload}>
          Tentar de novo
        </button>
      ) : null}
      {tiers.length > 1 ? (
        <ul className="mt-3 space-y-1 border-t border-[var(--color-border)] pt-3 text-sm">
          {tiers.map((tier, index) => (
            <li
              key={index}
              aria-current={estimate?.tierIndex === index ? "true" : undefined}
              className={`flex justify-between gap-4 ${
                estimate?.tierIndex === index ? "font-semibold text-[var(--color-text-primary)]" : "text-[var(--color-text-secondary)]"
              }`}
            >
              <span>{tierRangeLabel(tiers, index)}</span>
              <span className="whitespace-nowrap">{money(tier.ratePerKg, currency)} / kg</span>
            </li>
          ))}
        </ul>
      ) : null}
      {hasMinimum ? (
        <p className="mt-3 text-sm text-[var(--color-text-secondary)]">
          Esta encomenda tem um mínimo de {money(minimum.minimumAmountMzn)} até {formatKg(minimum.referenceWeightKg)}. Se os pacotes
          somarem menos, a diferença entra na cobrança.
        </p>
      ) : null}
    </div>
  );
}
