"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { EmptyNote, Section, dateTime, money, smallButton } from "@/components/admin/billing/ui";
import { WeightLoadError, WeightLoading, useWeightResource } from "@/components/admin/weight/weight-common";
import {
  WEIGHT_QUEUE_LIMIT,
  remindersLabel,
  waitingLabel,
  weightOrderPagePath,
  weightOverdueChargesPath,
  weightPendingPaymentsPath,
  type WeightOverdueChargeView,
  type WeightPendingPaymentView,
} from "@/lib/admin/weight-billing";

// Fase 3.11 — filas da equipa, só de leitura: tudo se resolve na encomenda.

type QueueRow = { id: number; orderId: number; orderCode: string | null };

function Queue<T extends QueueRow>({
  title,
  description,
  path,
  loadingMessage,
  deniedMessage,
  emptyMessage,
  renderLine,
  renderDetail,
}: {
  title: string;
  description: string;
  path: string;
  loadingMessage: string;
  deniedMessage: string;
  emptyMessage: string;
  renderLine: (row: T) => ReactNode;
  renderDetail: (row: T) => ReactNode;
}) {
  const { data, error, loading, reload } = useWeightResource<T[]>(path);
  return (
    <Section title={title} description={description}>
      {loading && !data ? <WeightLoading message={loadingMessage} /> : null}
      {error && !data ? <WeightLoadError error={error} onRetry={reload} deniedMessage={deniedMessage} /> : null}
      {data && data.length === 0 ? <EmptyNote>{emptyMessage}</EmptyNote> : null}
      {data && data.length > 0 ? (
        <ul className="space-y-2 text-sm">
          {data.map((row) => (
            <li key={row.id} className="rounded-2xl border border-[var(--color-border)] px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 break-words">
                  Encomenda <strong>{row.orderCode ?? row.orderId}</strong> · {renderLine(row)}
                </span>
                <Link href={weightOrderPagePath(row.orderId)} className={`${smallButton} inline-flex min-h-11 items-center px-4`}>
                  Abrir encomenda
                </Link>
              </div>
              <p className="mt-1 break-words text-[var(--color-text-secondary)]">{renderDetail(row)}</p>
            </li>
          ))}
        </ul>
      ) : null}
      {data && data.length >= WEIGHT_QUEUE_LIMIT ? (
        <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
          Mostra só as {WEIGHT_QUEUE_LIMIT} mais antigas; as seguintes aparecem quando estas forem tratadas.
        </p>
      ) : null}
    </Section>
  );
}

/** Comprovativos de transferência à espera das Finanças, de todas as encomendas. */
export function PendingPayments() {
  return (
    <Queue<WeightPendingPaymentView>
      title="Comprovativos por validar"
      description="Transferências enviadas pelos clientes à espera das Finanças. Abra a encomenda para validar."
      path={weightPendingPaymentsPath}
      loadingMessage="A obter os comprovativos por validar."
      deniedMessage="O seu cargo não consulta os comprovativos por validar."
      emptyMessage="Não há comprovativos por validar."
      renderLine={(row) => (
        <>
          cobrança n.º {row.chargeNo ?? "--"} · <strong>{money(row.expectedAmountMzn)}</strong>
        </>
      )}
      renderDetail={(row) =>
        `Enviado em ${dateTime(row.submittedAt)} (${waitingLabel(row.waitingDays)}) · valor declarado: ${money(row.declaredAmountMzn)}`
      }
    />
  );
}

/** Cobranças por pagar há mais de 7 dias, de todas as encomendas. Sem prazo nem consequência automática. */
export function OverdueCharges() {
  return (
    <Queue<WeightOverdueChargeView>
      title="Cobranças por pagar há mais de 7 dias"
      description="Cobranças sem pagamento, as mais antigas primeiro. Esta lista é só para a equipa acompanhar: nada é cancelado automaticamente."
      path={weightOverdueChargesPath}
      loadingMessage="A obter as cobranças por pagar."
      deniedMessage="O seu cargo não consulta as cobranças."
      emptyMessage="Não há cobranças por pagar há mais de 7 dias."
      renderLine={(row) => (
        <>
          cobrança n.º {row.chargeNo ?? "--"}
          {row.totalAmountMzn !== null ? (
            <>
              {" "}
              · <strong>{money(row.totalAmountMzn)}</strong>
            </>
          ) : null}
        </>
      )}
      renderDetail={(row) =>
        `Criada em ${dateTime(row.createdAt)} (${waitingLabel(row.waitingDays)}) · ${remindersLabel(row.remindersSent)}`
      }
    />
  );
}
