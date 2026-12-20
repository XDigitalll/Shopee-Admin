"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { ActionDialog, EmptyNote, Fact, Section, dateTime, money, primaryButton, smallButton, type ActionRequest } from "@/components/admin/billing/ui";
import { ActionError, AdminBanner } from "@/components/admin/feedback-state";
import { WeightLoadError, WeightLoading, useWeightResource } from "@/components/admin/weight/weight-common";
import { WeightCustomerMessages } from "@/components/admin/weight/weight-notifications-view";
import { OverdueCharges, PendingPayments } from "@/components/admin/weight/weight-queues";
import { WeightSwitch } from "@/components/admin/weight/weight-switch-view";
import { ShortfallList, resolveShortfallDialog } from "@/components/admin/weight/weight-order-view";
import { WeightTierTable } from "@/components/admin/weight/weight-tier-table";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { canPerform, hasPermission } from "@/lib/admin/permissions";
import {
  WEIGHT_FINANCE_QUEUE_READERS,
  WEIGHT_OVERDUE_READERS,
  WEIGHT_TEAM_CASH_ROLES,
  WEIGHT_WAIVER_READERS,
  canResolveShortfall,
  formatKg,
  signedDifference,
  parseOrderIdInput,
  weightOrderPagePath,
  weightPendingCorrectionsPath,
  weightPendingReviewsPath,
  weightPendingWaiversPath,
  weightRatesPath,
  weightShortfallsPath,
  type WeightPendingCorrectionView,
  type WeightPendingReviewView,
  type WeightPendingWaiverView,
  type WeightRatesView,
  type WeightShortfallView,
} from "@/lib/admin/weight-billing";

/** Visão geral do módulo (fase 1: abrir uma encomenda e ver a tarifa em vigor). */
export function WeightOverviewView() {
  const { profile } = useAdminAuth();
  const canReadRates = hasPermission(profile, "weightRates");
  // Só decide se a lista aparece; quem autoriza é o backend (TEAM_CASH; resolver: só Finanças e SUPER_ADMIN).
  const canSeeShortfalls = canPerform(profile, WEIGHT_TEAM_CASH_ROLES);
  const canResolve = canPerform(profile, ["FINANCE_MANAGER", "SUPER_ADMIN"]);
  // Fila das dispensas: quem vê dispensas (WAIVER_STATUS); decide-se no detalhe da encomenda.
  const canSeeWaivers = canPerform(profile, WEIGHT_WAIVER_READERS);
  // Filas das Finanças (decisão 18): quem vê a parte interna das Finanças (INTERNAL_FINANCE); decide-se na encomenda.
  const canSeeFinanceQueues = canPerform(profile, WEIGHT_FINANCE_QUEUE_READERS);
  // Cobranças paradas (fase 3.11): quem vê o estado das cobranças (CHARGE_STATUS).
  const canSeeOverdue = canPerform(profile, WEIGHT_OVERDUE_READERS);
  // Fase 3.10: mensagens ao cliente e lembretes — só o SUPER_ADMIN (o backend volta a exigir o papel).
  const isSuperAdmin = canPerform(profile, ["SUPER_ADMIN"]);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-[family-name:var(--font-sora)] text-2xl font-semibold text-[var(--color-text-primary)]">
          Cobrança por peso
        </h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Pacotes pesados à chegada a Maputo, cobranças por kg e pagamentos. As operações fazem-se no detalhe de cada encomenda.
        </p>
      </header>

      <OpenOrder />
      {canReadRates ? <CurrentRate /> : null}
      {canSeeFinanceQueues ? <PendingPayments /> : null}
      {canSeeOverdue ? <OverdueCharges /> : null}
      {canSeeWaivers ? <PendingWaivers /> : null}
      {canSeeFinanceQueues ? <PendingCorrections /> : null}
      {canSeeFinanceQueues ? <PendingReviews /> : null}
      {canSeeShortfalls ? <CourierShortfalls canResolve={canResolve} /> : null}
      {isSuperAdmin ? <WeightSwitch /> : null}
      {isSuperAdmin ? <WeightCustomerMessages /> : null}

      <Section title="Filas de trabalho">
        <EmptyNote>
          A lista de pacotes por receber chega numa fase seguinte.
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

/** Dispensas à espera das Finanças, de todas as encomendas (só leitura; a decisão faz-se na encomenda). */
function PendingWaivers() {
  const { data, error, loading, reload } = useWeightResource<WeightPendingWaiverView[]>(weightPendingWaiversPath);
  return (
    <Section title="Dispensas à espera de decisão" description="Pedidos de dispensa de pagamento por decidir pelas Finanças. Abra a encomenda para decidir.">
      {loading && !data ? <WeightLoading message="A obter as dispensas pendentes." /> : null}
      {error && !data ? <WeightLoadError error={error} onRetry={reload} deniedMessage="O seu cargo não consulta as dispensas." /> : null}
      {data ? (
        data.length === 0 ? (
          <EmptyNote>Não há dispensas à espera de decisão.</EmptyNote>
        ) : (
          <ul className="space-y-2 text-sm">
            {data.map((waiver) => (
              <li key={waiver.id} className="rounded-2xl border border-[var(--color-border)] px-3 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 break-words">
                    Encomenda <strong>{waiver.orderCode ?? waiver.orderId}</strong> · {waiver.packageCount} pacote(s) · <strong>{money(waiver.totalAmountMzn)}</strong>
                  </span>
                  <Link href={weightOrderPagePath(waiver.orderId)} className={`${smallButton} min-h-11 px-4`}>
                    Abrir encomenda
                  </Link>
                </div>
                <p className="mt-1 break-words text-[var(--color-text-secondary)]">
                  Pedida por {waiver.requestedBy ?? "--"} em {dateTime(waiver.requestedAt)} · {waiver.justification ?? ""}
                </p>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </Section>
  );
}

/** Correcções de peso de pacotes já pagos à espera das Finanças, de todas as encomendas (só leitura). */
function PendingCorrections() {
  const { data, error, loading, reload } = useWeightResource<WeightPendingCorrectionView[]>(weightPendingCorrectionsPath);
  return (
    <Section title="Correcções de peso à espera das Finanças" description="Pacotes já pagos com um novo peso por aprovar. Abra a encomenda para aprovar ou rejeitar.">
      {loading && !data ? <WeightLoading message="A obter as correcções pendentes." /> : null}
      {error && !data ? <WeightLoadError error={error} onRetry={reload} deniedMessage="O seu cargo não consulta as correcções de peso." /> : null}
      {data ? (
        data.length === 0 ? (
          <EmptyNote>Não há correcções à espera das Finanças.</EmptyNote>
        ) : (
          <ul className="space-y-2 text-sm">
            {data.map((correction) => (
              <li key={correction.id} className="rounded-2xl border border-[var(--color-border)] px-3 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 break-words">
                    Encomenda <strong>{correction.orderCode ?? correction.orderId}</strong> · pacote #{correction.packageNo ?? "--"} ·{" "}
                    {formatKg(correction.oldWeightKg)} → {formatKg(correction.newWeightKg)} · <strong>{money(correction.differenceMzn)}</strong>
                  </span>
                  <Link href={weightOrderPagePath(correction.orderId)} className={`${smallButton} min-h-11 px-4`}>
                    Abrir encomenda
                  </Link>
                </div>
                <p className="mt-1 break-words text-[var(--color-text-secondary)]">
                  Pedida por {correction.requestedBy ?? "--"} em {dateTime(correction.requestedAt)} · {correction.reason ?? ""}
                </p>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </Section>
  );
}

/** Diferenças sobre valores já pagos à espera de decisão das Finanças, de todas as encomendas (só leitura). */
function PendingReviews() {
  const { data, error, loading, reload } = useWeightResource<WeightPendingReviewView[]>(weightPendingReviewsPath);
  return (
    <Section title="Diferenças por decidir" description="Diferenças sobre valores já pagos: as Finanças decidem cobrar, devolver ou assumir. Abra a encomenda para decidir.">
      {loading && !data ? <WeightLoading message="A obter as diferenças por decidir." /> : null}
      {error && !data ? <WeightLoadError error={error} onRetry={reload} deniedMessage="O seu cargo não consulta as diferenças." /> : null}
      {data ? (
        data.length === 0 ? (
          <EmptyNote>Não há diferenças por decidir.</EmptyNote>
        ) : (
          <ul className="space-y-2 text-sm">
            {data.map((review) => {
              const direction = signedDifference(review.differenceMzn);
              return (
                <li key={review.id} className="rounded-2xl border border-[var(--color-border)] px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 break-words">
                      Encomenda <strong>{review.orderCode ?? review.orderId}</strong> · <strong>{money(review.differenceMzn)}</strong>
                      {direction === "positive" ? " (o cliente pagou a menos)" : direction === "negative" ? " (o cliente pagou a mais)" : ""}
                    </span>
                    <Link href={weightOrderPagePath(review.orderId)} className={`${smallButton} min-h-11 px-4`}>
                      Abrir encomenda
                    </Link>
                  </div>
                  <p className="mt-1 break-words text-[var(--color-text-secondary)]">
                    Causada por {review.triggeredBy ?? "--"} em {dateTime(review.createdAt)} · {review.triggerReason ?? ""}
                  </p>
                </li>
              );
            })}
          </ul>
        )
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
            <Fact label="Tarifa"><WeightTierTable rate={data.current} /></Fact>
            <Fact label="Em vigor desde">{dateTime(data.current.effectiveFrom)}</Fact>
          </div>
        ) : (
          <AdminBanner message="Ainda não há tarifa em vigor." />
        )
      ) : null}
    </Section>
  );
}

/** Faltas do estafeta por resolver (decisão 9). Nunca são dívida do cliente; as Finanças fecham-nas com uma nota. */
function CourierShortfalls({ canResolve }: { canResolve: boolean }) {
  const [scope, setScope] = useState<"OPEN" | "ALL">("OPEN");
  const { data, error, loading, reload } = useWeightResource<WeightShortfallView[]>(weightShortfallsPath(scope));
  const [dialog, setDialog] = useState<ActionRequest | null>(null);
  const [notice, setNotice] = useState("");
  return (
    <Section
      title="Faltas do estafeta"
      description="Dinheiro de cobranças por peso que o estafeta entregou a menos. O cliente pagou o valor certo e não volta a ser cobrado; não há descontos no pagamento do estafeta."
      action={
        <button type="button" className={smallButton} onClick={() => setScope(scope === "OPEN" ? "ALL" : "OPEN")}>
          {scope === "OPEN" ? "Ver todas" : "Ver só por resolver"}
        </button>
      }
    >
      {notice ? (
        <div className="mb-3">
          <AdminBanner message={notice} tone="success" />
        </div>
      ) : null}
      {loading && !data ? <WeightLoading message="A obter as faltas do estafeta." /> : null}
      {error && !data ? <WeightLoadError error={error} onRetry={reload} deniedMessage="O seu cargo não consulta o dinheiro da equipa." /> : null}
      {data ? (
        <ShortfallList
          list={data}
          showOrder
          canResolve={(shortfall) => canResolveShortfall(null, shortfall, canResolve)}
          onResolve={(shortfall) => {
            setNotice("");
            setDialog(resolveShortfallDialog(shortfall, () => setNotice("Falta do estafeta resolvida.")));
          }}
        />
      ) : null}
      <ActionDialog
        request={dialog}
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          reload();
        }}
      />
    </Section>
  );
}
