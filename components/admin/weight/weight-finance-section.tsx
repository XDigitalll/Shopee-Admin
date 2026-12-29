"use client";

import Link from "next/link";

import { EmptyNote, Fact, Section, dateTime, money } from "@/components/admin/billing/ui";
import { WeightLoadError, useWeightResource } from "@/components/admin/weight/weight-common";
import { financePeriodLabel } from "@/lib/admin/finance-period";
import {
  WEIGHT_FINANCE_API,
  weightCurrentRows,
  weightMethodLabel,
  weightMovementAmount,
  weightMovementLabel,
  weightPeriodRows,
  type WeightFinanceReport,
  type WeightFinanceRow,
} from "@/lib/admin/weight-finance";

function Rows({ title, rows }: { title: string; rows: WeightFinanceRow[] }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">{title}</h3>
      <div className="mt-3 grid gap-4 sm:grid-cols-3">
        {rows.map((row) => (
          <Fact key={row.label} label={row.label}>
            <strong className="text-lg">{money(row.amount)}</strong>
            <p className="text-xs text-[var(--color-text-secondary)]">
              {row.count === null ? "" : `${row.count} ${row.count === 1 ? "registo" : "registos"}. `}
              {row.hint}
            </p>
          </Fact>
        ))}
      </div>
    </div>
  );
}

/**
 * Fase 3.13: o dinheiro do peso, separado da receita das encomendas (que nunca o inclui); os cartões do topo juntam os dois no total. Desaparece só com a cobrança
 * desligada e sem nenhum movimento de peso.
 */
export function WeightFinanceSection({ period }: { period: string }) {
  const { data, error, reload } = useWeightResource<WeightFinanceReport>(`${WEIGHT_FINANCE_API}?period=${period}`);

  if (!data && !error) return null;
  if (data && !data.visible) return null;

  return (
    <Section
      title="Cobrança por peso"
      description="Dinheiro do peso, pago à parte pelo cliente. Não entra na receita das encomendas; só se junta no total recebido."
    >
      {data ? (
        <div className="space-y-6">
          <Rows title={`No período (${financePeriodLabel(period)})`} rows={weightPeriodRows(data)} />
          <Rows title="Situação actual" rows={weightCurrentRows(data)} />

          {data.methods.length > 0 ? (
            <div>
              <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">Recebido por forma de pagamento</h3>
              <div className="mt-3 grid gap-4 sm:grid-cols-3">
                {data.methods.map((item) => (
                  <Fact key={item.method ?? "OTHER"} label={weightMethodLabel(item.method)}>
                    {money(item.amountMzn)}
                  </Fact>
                ))}
              </div>
            </div>
          ) : null}

          <div>
            <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">Movimentos do período</h3>
            <div className="mt-3">
              {data.movements.length === 0 ? (
                <EmptyNote>Sem movimentos de peso neste período.</EmptyNote>
              ) : (
                <ul className="max-h-96 divide-y divide-[var(--color-border)] overflow-y-auto">
                  {data.movements.map((movement) => (
                    <li key={`${movement.type}-${movement.id}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm">
                      <div className="min-w-0">
                        <Link href={`/admin/weight/orders/${movement.orderId}`} className="font-semibold text-[var(--color-danger)]">
                          {movement.orderNumber}
                        </Link>
                        <p className="text-xs text-[var(--color-text-secondary)]">
                          {weightMovementLabel(movement.type)}
                          {movement.type === "RECEIVED" ? ` · ${weightMethodLabel(movement.method)}` : ""} · {dateTime(movement.date)}
                        </p>
                      </div>
                      <span className="font-semibold text-[var(--color-text-primary)]">{money(weightMovementAmount(movement))}</span>
                    </li>
                  ))}
                </ul>
              )}
              {data.movementsTotal > data.movements.length ? (
                <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
                  A mostrar os {data.movements.length} mais recentes de {data.movementsTotal}. Os totais contam todos.
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <WeightLoadError error={error} onRetry={reload} deniedMessage="Só as Finanças consultam a cobrança por peso." />
      )}
    </Section>
  );
}
