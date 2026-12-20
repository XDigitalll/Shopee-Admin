"use client";

import { money, smallButton } from "@/components/admin/billing/ui";
import { MAX_WEIGHT_TIERS, rateTiers, tierPriceDrops, tierRangeLabel, type TierRow, type WeightTier } from "@/lib/admin/weight-billing";

/** A tarifa para ler: "850,00 MZN / kg" ou a tabela dos escalões. */
export function WeightTierTable({ rate }: { rate: { tiers?: WeightTier[] | null; ratePerKg: number | string | null } }) {
  const tiers = rateTiers(rate);
  if (tiers.length === 1) return <span className="whitespace-nowrap">{money(tiers[0].ratePerKg)} / kg</span>;
  return (
    <ul className="space-y-1">
      {tiers.map((tier, index) => (
        <li key={index} className="flex max-w-72 justify-between gap-4 text-sm">
          <span className="font-normal text-[var(--color-text-secondary)]">{tierRangeLabel(tiers, index)}</span>
          <span className="whitespace-nowrap font-semibold">{money(tier.ratePerKg)} / kg</span>
        </li>
      ))}
    </ul>
  );
}

/** Edição dos escalões: limites e preços livres, acrescentar e remover linhas. A última linha nunca tem limite. */
export function WeightTierEditor({ rows, onChange }: { rows: TierRow[]; onChange: (rows: TierRow[]) => void }) {
  const set = (index: number, change: Partial<TierRow>) =>
    onChange(rows.map((row, position) => (position === index ? { ...row, ...change } : row)));
  const add = () => onChange([...rows.slice(0, -1), { upToKg: "", ratePerKg: "" }, ...rows.slice(-1)]);
  const drops = tierPriceDrops(rows);

  return (
    <fieldset>
      <legend className="text-sm font-semibold text-[var(--color-text-primary)]">Preço por kg, conforme o peso do pacote *</legend>
      <div className="mt-2 space-y-2">
        {rows.map((row, index) => {
          const last = index === rows.length - 1;
          return (
            <div key={index} className="flex items-end gap-2">
              {last ? (
                <p className="min-w-0 flex-1 pb-3 text-sm text-[var(--color-text-secondary)]">
                  {rows.length === 1 ? "Qualquer peso" : "Acima do último limite"}
                </p>
              ) : (
                <label className="min-w-0 flex-1 text-xs text-[var(--color-text-secondary)]">
                  Até (kg)
                  <input
                    type="text"
                    inputMode="decimal"
                    maxLength={13}
                    className="admin-input mt-1 w-full"
                    value={row.upToKg}
                    onChange={(event) => set(index, { upToKg: event.target.value })}
                  />
                </label>
              )}
              <label className="min-w-0 flex-1 text-xs text-[var(--color-text-secondary)]">
                Preço por kg (MZN)
                <input
                  type="text"
                  inputMode="decimal"
                  maxLength={18}
                  className="admin-input mt-1 w-full"
                  value={row.ratePerKg}
                  onChange={(event) => set(index, { ratePerKg: event.target.value })}
                />
              </label>
              <button
                type="button"
                className={`${smallButton} min-h-11 ${last ? "invisible" : ""}`}
                disabled={last}
                aria-label={`Remover o escalão ${index + 1}`}
                onClick={() => onChange(rows.filter((_, position) => position !== index))}
              >
                ✕
              </button>
            </div>
          );
        })}
      </div>
      <button type="button" className={`${smallButton} mt-3 min-h-11`} disabled={rows.length >= MAX_WEIGHT_TIERS} onClick={add}>
        + Adicionar escalão
      </button>
      <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
        Cada pacote paga todo o seu peso ao preço do seu escalão. O limite está incluído: «até 5» abrange os 5 kg exactos.
      </p>
      {drops.length > 0 ? (
        <p className="mt-2 rounded-xl border border-[#F1D7A8] bg-[#FFF8E6] px-3 py-2 text-xs text-[#7A5712]">
          Atenção: logo acima do limite o total desce.{" "}
          {drops.map((drop) => `${drop.limit} custa ${money(drop.at)}; um pouco mais custa cerca de ${money(drop.above)}.`).join(" ")}
        </p>
      ) : null}
    </fieldset>
  );
}
