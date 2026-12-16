"use client";

import { useState } from "react";

import { EmptyNote, Fact, Section, StatusPill, dateTime, money } from "@/components/admin/billing/ui";
import { AdminBanner } from "@/components/admin/feedback-state";
import { WeightBackLink, WeightLoadError, WeightLoading, text, useWeightResource } from "@/components/admin/weight/weight-common";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { hasPermission } from "@/lib/admin/permissions";
import { rateTiming, weightRatesPath, type WeightRatesView as RatesView, type WeightRateView } from "@/lib/admin/weight-billing";

const DENIED = "O seu cargo não consulta as tarifas da cobrança por peso.";

const TIMING: Record<ReturnType<typeof rateTiming>, { label: string; tone: "success" | "info" | "neutral" }> = {
  current: { label: "Em vigor", tone: "success" },
  future: { label: "Agendada", tone: "info" },
  past: { label: "Anterior", tone: "neutral" },
};

/** Tarifas por kg: a que está em vigor e o histórico (só leitura). */
export function WeightRatesView() {
  const { profile } = useAdminAuth();
  const { data, error, loading, fetchedAt, reload } = useWeightResource<RatesView>(weightRatesPath());

  return (
    <div className="space-y-6">
      <header>
        {hasPermission(profile, "weightBilling") ? <WeightBackLink /> : null}
        <h1 className="mt-1 font-[family-name:var(--font-sora)] text-2xl font-semibold text-[var(--color-text-primary)]">
          Tarifas por kg
        </h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          A tarifa de cada pacote fica fixada no momento da pesagem; mudar a tarifa não altera pacotes já pesados.
        </p>
      </header>

      {loading && !data ? <WeightLoading message="A obter as tarifas." /> : null}
      {error && !data ? <WeightLoadError error={error} onRetry={reload} deniedMessage={DENIED} /> : null}
      {data ? <Body rates={data} now={fetchedAt ?? 0} /> : null}
    </div>
  );
}

function Body({ rates, now }: { rates: RatesView; now: number }) {
  const internal = rates.history.some((rate) => rate.note !== null || rate.createdBy !== null);

  return (
    <>
      <Section title="Tarifa em vigor">
        {rates.current ? (
          <div className="grid gap-4 sm:grid-cols-3">
            <Fact label="Tarifa">
              <RatePerKg rate={rates.current} />
            </Fact>
            <Fact label="Em vigor desde">{dateTime(rates.current.effectiveFrom)}</Fact>
            {rates.current.superAdminIntervention ? (
              <Fact label="Definida por">
                <StatusPill status={null} label="Intervenção excepcional do SUPER_ADMIN" tone="warning" />
              </Fact>
            ) : null}
          </div>
        ) : (
          <EmptyNote>Ainda não há tarifa em vigor. Sem tarifa, não é possível pesar pacotes.</EmptyNote>
        )}
        <div className="mt-4">
          <AdminBanner
            message={
              rates.canDefine
                ? `O seu cargo pode definir tarifas${rates.defineIsExceptional ? " (como intervenção excepcional, registada na auditoria)" : ""}. Esta operação chega numa fase seguinte.`
                : "Definir tarifas é uma operação das Finanças."
            }
          />
        </div>
      </Section>

      <Section title="Histórico" description="Inclui tarifas agendadas para o futuro.">
        {rates.history.length === 0 ? (
          <EmptyNote>Sem tarifas registadas.</EmptyNote>
        ) : (
          <>
            {/* Ecrã estreito: um cartão por tarifa (os mesmos campos da tabela). */}
            <ul className="space-y-3 md:hidden">
              {rates.history.map((rate) => (
                <RateCard key={rate.id} rate={rate} current={rates.current} now={now} internal={internal} />
              ))}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="text-xs uppercase text-[var(--color-text-secondary)]">
                  <tr>
                    <th className="py-2 pr-3">Tarifa</th>
                    <th className="whitespace-nowrap py-2 pr-3">Em vigor desde</th>
                    <th className="py-2 pr-3">Estado</th>
                    <th className="whitespace-nowrap py-2 pr-3">Registada em</th>
                    {internal ? <th className="py-2 pr-3">Definida por</th> : null}
                    {internal ? <th className="py-2 pr-3">Nota</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {rates.history.map((rate) => (
                    <RateRow key={rate.id} rate={rate} current={rates.current} now={now} internal={internal} />
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Section>
    </>
  );
}

type RateProps = { rate: WeightRateView; current: WeightRateView | null; now: number; internal: boolean };

/** "450,00 MZN / kg" sempre numa linha. */
function RatePerKg({ rate }: { rate: WeightRateView }) {
  return <span className="whitespace-nowrap">{money(rate.ratePerKg, rate.currency ?? "MZN")} / kg</span>;
}

function RatePills({ rate, current, now }: Omit<RateProps, "internal">) {
  const timing = TIMING[rateTiming(rate, current, now)];
  return (
    <span className="inline-flex flex-wrap gap-1 whitespace-nowrap">
      <StatusPill status={null} label={timing.label} tone={timing.tone} />
      {rate.superAdminIntervention ? <StatusPill status={null} label="Intervenção excepcional" tone="warning" /> : null}
    </span>
  );
}

const NOTE_PREVIEW = 80;

/**
 * Nota interna (só chega a quem o backend a envia: Finanças e SUPER_ADMIN). Notas longas mostram duas linhas e um
 * botão para ler o texto completo, que já está na resposta: não há pedido nem dado extra.
 */
function RateNote({ note }: { note: string | null }) {
  const [open, setOpen] = useState(false);
  if (note === null || note.length <= NOTE_PREVIEW) return <>{text(note)}</>;
  return (
    <span className="block">
      <span className={`break-words ${open ? "block" : "line-clamp-2"}`}>{note}</span>
      <button
        type="button"
        className="-mb-3 flex min-h-11 w-fit items-center text-xs font-semibold text-[var(--color-danger)]"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? "Mostrar menos" : "Ver nota completa"}
      </button>
    </span>
  );
}

function RateRow({ rate, current, now, internal }: RateProps) {
  return (
    <tr className="border-t border-[var(--color-border)] align-top">
      <td className="py-2 pr-3 font-semibold">
        <RatePerKg rate={rate} />
      </td>
      <td className="whitespace-nowrap py-2 pr-3">{dateTime(rate.effectiveFrom)}</td>
      <td className="py-2 pr-3">
        <RatePills rate={rate} current={current} now={now} />
      </td>
      <td className="whitespace-nowrap py-2 pr-3">{dateTime(rate.createdAt)}</td>
      {internal ? <td className="py-2 pr-3">{text(rate.createdBy)}</td> : null}
      {internal ? (
        <td className="min-w-[200px] py-2 pr-3">
          <RateNote note={rate.note} />
        </td>
      ) : null}
    </tr>
  );
}

function RateCard({ rate, current, now, internal }: RateProps) {
  return (
    <li className="rounded-2xl border border-[var(--color-border)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold text-[var(--color-text-primary)]">
          <RatePerKg rate={rate} />
        </span>
        <RatePills rate={rate} current={current} now={now} />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Fact label="Em vigor desde">{dateTime(rate.effectiveFrom)}</Fact>
        <Fact label="Registada em">{dateTime(rate.createdAt)}</Fact>
        {internal ? (
          <div className="col-span-2">
            <Fact label="Definida por">{text(rate.createdBy)}</Fact>
          </div>
        ) : null}
        {internal ? (
          <div className="col-span-2">
            <Fact label="Nota">
              <RateNote note={rate.note} />
            </Fact>
          </div>
        ) : null}
      </div>
    </li>
  );
}
