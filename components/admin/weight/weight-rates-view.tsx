"use client";

import { useState } from "react";

import {
  ActionDialog,
  EmptyNote,
  Fact,
  Section,
  StatusPill,
  billingWrite,
  dateTime,
  primaryButton,
  type ActionRequest,
} from "@/components/admin/billing/ui";
import { AdminBanner, AdminFeedbackDock } from "@/components/admin/feedback-state";
import { WeightBackLink, WeightLoadError, WeightLoading, text, useWeightResource } from "@/components/admin/weight/weight-common";
import { WeightTierEditor, WeightTierTable } from "@/components/admin/weight/weight-tier-table";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { hasPermission } from "@/lib/admin/permissions";
import {
  WEIGHT_REASON_MIN,
  localDateTimeToIso,
  rateTiming,
  weightDefineRatePath,
  weightRatesPath,
  weightWriteErrorMessage,
  type WeightRateDefined,
  type WeightRatesView as RatesView,
  type WeightRateView,
  initialTierRows,
  parseTierRows,
  rateTiers,
  type TierRow,
} from "@/lib/admin/weight-billing";

const DENIED = "O seu cargo não consulta as tarifas da cobrança por peso.";

const TIMING: Record<ReturnType<typeof rateTiming>, { label: string; tone: "success" | "info" | "neutral" }> = {
  current: { label: "Em vigor", tone: "success" },
  future: { label: "Agendada", tone: "info" },
  past: { label: "Anterior", tone: "neutral" },
};

/**
 * Nova tarifa (fase 3.1). Nunca altera nem apaga as anteriores; pode valer já ou a partir de uma data futura. Na
 * intervenção excepcional do SUPER_ADMIN a nota é o motivo e é obrigatória (decisão de 2026-12-17).
 */
function defineRateRequest(exceptional: boolean, current: WeightRateView | null, onDone: (result: WeightRateDefined) => void): ActionRequest {
  return {
    title: "Definir nova tarifa por kg",
    message:
      "A nova tarifa aplica-se aos pacotes pesados a partir da data indicada. Os pacotes já pesados mantêm a tarifa que tinham.",
    confirmLabel: "Guardar tarifa",
    fields: [
      {
        name: "tiers",
        label: "Preço por kg",
        required: true,
        initial: JSON.stringify(initialTierRows(current ? rateTiers(current) : null)),
        render: (value, onChange) => (
          <WeightTierEditor rows={JSON.parse(value) as TierRow[]} onChange={(rows) => onChange(JSON.stringify(rows))} />
        ),
      },
      { name: "effectiveFrom", label: "Em vigor a partir de", kind: "datetime", hint: "Vazio = a partir de agora. Não pode ser uma data passada." },
      {
        name: "note",
        label: exceptional ? "Motivo da intervenção" : "Nota interna",
        kind: "textarea",
        required: exceptional,
        hint: exceptional
          ? `Obrigatório: é uma operação das Finanças (mínimo ${WEIGHT_REASON_MIN} caracteres). Fica registado com a tarifa.`
          : "Opcional. Só as Finanças e o SUPER_ADMIN a vêem.",
      },
    ],
    submit: async (values) => {
      const parsed = parseTierRows(JSON.parse(values.tiers) as TierRow[]);
      if (parsed.error !== null) throw new Error(parsed.error);
      const effectiveFrom = localDateTimeToIso(values.effectiveFrom);
      if (effectiveFrom === undefined) throw new Error("Data de início inválida. Indique a data e a hora.");
      const note = String(values.note ?? "").trim();
      if (exceptional && note.length < WEIGHT_REASON_MIN) {
        throw new Error(`Indique o motivo da intervenção (mínimo ${WEIGHT_REASON_MIN} caracteres).`);
      }
      const body: Record<string, unknown> = { tiers: parsed.tiers };
      if (effectiveFrom) body.effectiveFrom = effectiveFrom;
      if (note) body.note = note;
      try {
        onDone(await billingWrite<WeightRateDefined>(weightDefineRatePath(), "POST", body));
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível guardar a tarifa."));
      }
    },
  };
}

/** Tarifas por kg: a que está em vigor, o histórico e (Finanças) a definição de uma nova. */
export function WeightRatesView() {
  const { profile } = useAdminAuth();
  const { data, error, loading, fetchedAt, reload } = useWeightResource<RatesView>(weightRatesPath());
  const [dialog, setDialog] = useState<ActionRequest | null>(null);
  const [notice, setNotice] = useState("");

  function openDefine(rates: RatesView) {
    setNotice("");
    setDialog(
      defineRateRequest(rates.defineIsExceptional, rates.current, (result) =>
        setNotice(`Tarifa guardada, em vigor a partir de ${dateTime(result.effectiveFrom)}.`),
      ),
    );
  }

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

      <AdminFeedbackDock feedback={notice ? { tone: "success", message: notice } : null} onClose={() => setNotice("")} />
      {loading && !data ? <WeightLoading message="A obter as tarifas." /> : null}
      {error && !data ? <WeightLoadError error={error} onRetry={reload} deniedMessage={DENIED} /> : null}
      {data ? <Body rates={data} now={fetchedAt ?? 0} onDefine={() => openDefine(data)} /> : null}
      <ActionDialog
        request={dialog}
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          reload();
        }}
      />
    </div>
  );
}

function Body({ rates, now, onDefine }: { rates: RatesView; now: number; onDefine: () => void }) {
  const internal = rates.history.some((rate) => rate.note !== null || rate.createdBy !== null);

  return (
    <>
      <Section
        title="Tarifa em vigor"
        action={
          rates.canDefine ? (
            <button type="button" className={`${primaryButton} min-h-11 px-4 text-sm`} onClick={onDefine}>
              Definir nova tarifa
            </button>
          ) : null
        }
      >
        {rates.current ? (
          <div className="grid gap-4 sm:grid-cols-3">
            <Fact label="Tarifa">
              <WeightTierTable rate={rates.current} />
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
                ? rates.defineIsExceptional
                  ? "Definir tarifas é uma operação das Finanças: como SUPER_ADMIN, só como intervenção excepcional, com motivo, registada com a tarifa."
                  : "Uma nova tarifa nunca altera nem apaga as anteriores; fica no histórico."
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
        <WeightTierTable rate={rate} />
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
        <div className="text-sm font-semibold text-[var(--color-text-primary)]">
          <WeightTierTable rate={rate} />
        </div>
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
