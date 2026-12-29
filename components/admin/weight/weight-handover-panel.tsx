"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";

import {
  ActionDialog,
  Fact,
  Section,
  StatusPill,
  billingWrite,
  dateTime,
  money,
  primaryButton,
  smallButton,
  type ActionRequest,
} from "@/components/admin/billing/ui";
import { AdminFeedbackDock } from "@/components/admin/feedback-state";
import { WeightLoadError, WeightLoading, isAccessDenied, text, useWeightResource } from "@/components/admin/weight/weight-common";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import type { Tone } from "@/lib/admin/billing";
import { humanizeOrderStatus } from "@/lib/admin/format";
import { canPerform } from "@/lib/admin/permissions";
import {
  allowedOperation,
  formatKg,
  handoverChoiceLabel,
  handoverSteps,
  noticeChannelLabel,
  noticeStatus,
  weightArrivalNoticePath,
  weightCloseWithoutWeighingPath,
  weightOrderPagePath,
  weightOrderPath,
  weightTotals,
  weightWriteErrorMessage,
  type HandoverStep,
  type HandoverStepState,
  type WeightArrivalNoticeResult,
  type WeightOrderView,
} from "@/lib/admin/weight-billing";

const STEP_STATE: Record<HandoverStepState, { label: string; tone: Tone }> = {
  done: { label: "Feito", tone: "success" },
  todo: { label: "Por fazer", tone: "warning" },
  waiting: { label: "À espera do cliente", tone: "info" },
  blocked: { label: "Ainda não", tone: "neutral" },
};

/** Botões que só existem na página do peso; no detalhe da encomenda aparece uma ligação para lá. */
export type WeighingActions = { receive?: () => void; finish?: () => void; charge?: () => void };

const stepButton = `${primaryButton} min-h-11 px-4 text-sm`;
const stepLink = `${smallButton} inline-flex min-h-11 items-center`;

/** Diálogo do aviso: o funcionário vê o peso, a tarifa e o valor que o cliente vai receber antes de confirmar. */
function noticeRequest(view: WeightOrderView, onDone: (result: WeightArrivalNoticeResult) => void): ActionRequest {
  const summary = view.handover!.summary!;
  const lines = summary.lines.map(
    (line) => `volume ${line.packageNo}: ${formatKg(line.weightKg)}${line.ratePerKg !== null ? ` a ${money(line.ratePerKg)}/kg` : ""} = ${money(line.amountMzn)}`,
  );
  return {
    title: "Notificar cliente",
    message: `O cliente vai ser avisado de que a encomenda ${view.orderCode ?? view.orderId} chegou, com ${formatKg(summary.totalWeightKg)} em ${summary.packageCount} volume(s) (${lines.join("; ")}). Valor do transporte: ${money(summary.totalAmountMzn)}. Por pagar: ${money(summary.toPayMzn)}. A mensagem explica como pagar, onde ver a fotografia da balança e pede que escolha entre entrega e levantamento.`,
    confirmLabel: "Enviar aviso",
    submit: async () => {
      try {
        onDone(await billingWrite<WeightArrivalNoticeResult>(weightArrivalNoticePath(view.orderId), "POST"));
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível avisar o cliente."));
      }
    },
  };
}

/** Avançar é sempre uma decisão da equipa: usa a mudança de estado de sempre, que o backend volta a verificar. */
function advanceRequest(view: WeightOrderView, onDone: () => void): ActionRequest {
  const pickup = view.handover!.choice === "STORE_PICKUP";
  return {
    title: pickup ? "Pronta para levantamento" : "Pronta para entrega",
    message: pickup
      ? "A encomenda fica pronta para o cliente levantar na sede. Não cria pedido de entrega. O balcão só entrega volumes pagos ou dispensados."
      : "A encomenda passa para a equipa de Entregas, com a morada que o cliente confirmou. A taxa de entrega define-se em Entregas, como de costume.",
    confirmLabel: pickup ? "Marcar pronta para levantamento" : "Avançar com a entrega",
    submit: async () => {
      try {
        await billingWrite(`/api/admin/orders/${view.orderId}/status`, "PUT", { status: "READY_FOR_DELIVERY" });
        onDone();
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível avançar a encomenda."));
      }
    },
  };
}

/** Entrega já feita sem pesagem: fecha com motivo, sem inventar peso nem cobrança. */
function exceptionalCloseRequest(view: WeightOrderView, onDone: () => void): ActionRequest {
  return {
    title: "Fechar entrega sem pesagem",
    message: `Use só se a encomenda ${view.orderCode ?? view.orderId} já foi mesmo entregue ao cliente e já não pode ser pesada. Fica como entregue, sem peso e sem cobrança de transporte por peso. O seu nome, a data e o motivo ficam registados.`,
    confirmLabel: "Fechar como entregue",
    danger: true,
    fields: [
      { name: "reason", label: "Motivo", kind: "textarea", required: true, maxLength: 300, hint: "Entre 10 e 300 caracteres. Ex.: entregue antes de o sistema pedir a pesagem." },
    ],
    submit: async (values) => {
      try {
        await billingWrite(weightCloseWithoutWeighingPath(view.orderId), "POST", { reason: values.reason.trim() });
        onDone();
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível fechar a entrega."));
      }
    },
  };
}

/**
 * Fase 3.14 — da chegada à sede até à entrega ou ao levantamento, em passos separados, com um só «a seguir». Aparece na página do peso e
 * no detalhe da encomenda. Nada avança sozinho e a escolha é sempre do cliente.
 */
export function WeightHandoverPanel({ view, onChanged, weighing }: { view: WeightOrderView; onChanged: () => void; weighing?: WeighingActions }) {
  const { profile } = useAdminAuth();
  const [dialog, setDialog] = useState<ActionRequest | null>(null);
  const [message, setMessage] = useState("");
  const steps = handoverSteps(view);
  const handover = view.handover;
  const exceptional = view.exceptionalClose;
  if (exceptional?.closedAt) {
    return (
      <Section title="Entrega fechada sem pesagem" description="Fecho excepcional: não há peso, fotografia nem cobrança por peso desta encomenda.">
        <AdminFeedbackDock feedback={message ? { tone: "success", message } : null} onClose={() => setMessage("")} />
        <div className="grid gap-4 sm:grid-cols-3">
          <Fact label="Fechada em">{dateTime(exceptional.closedAt)}</Fact>
          <Fact label="Por">{text(exceptional.closedBy)}</Fact>
          <Fact label="Motivo">{text(exceptional.reason)}</Fact>
        </div>
      </Section>
    );
  }
  if (!handover || steps.length === 0) return null;

  const summary = handover.summary;
  const notice = handover.notice;
  const orderStatus = view.delivery?.orderStatus ?? null;
  const page = weightOrderPagePath(view.orderId);
  const canNotify = Boolean(allowedOperation(view, "NOTIFY_ARRIVAL")) && Boolean(summary);
  const canAdvance = canPerform(profile, ["ORDER_MANAGER", "ADMIN", "SUPER_ADMIN"]);
  const stateOf = (key: HandoverStep["key"]) => steps.find((step) => step.key === key)!.state;
  const totals = weightTotals(view);
  // O que a equipa tem de fazer vem antes do que só depende do cliente.
  const next = steps.find((step) => step.state === "todo") ?? steps.find((step) => step.state === "waiting") ?? null;
  const problem = next ? null : steps.find((step) => step.state === "blocked") ?? null;
  const paymentText = handover.paymentSettled
    ? "Pago ou dispensado"
    : totals.count === 0
      ? "Falta pesar"
      : summary?.proofUnderReview
        ? "Comprovativo em análise"
        : totals.unbilledCount > 0
          ? "Falta criar a cobrança"
          : "À espera do pagamento";

  function open(request: ActionRequest) {
    setMessage("");
    setDialog(request);
  }

  function stepAction(step: HandoverStep) {
    if (step.key === "weigh" && step.state === "todo") {
      if (!weighing) return <Link className={stepLink} href={`${page}#pacotes`}>Abrir a pesagem</Link>;
      return (
        <>
          {weighing.finish ? <button type="button" className={stepButton} onClick={weighing.finish}>Sim, chegaram todos</button> : null}
          {weighing.receive ? (
            <button type="button" className={weighing.finish ? stepLink : stepButton} onClick={weighing.receive}>
              {totals.count > 0 ? "Registar outro pacote" : "Registar pesagem"}
            </button>
          ) : null}
        </>
      );
    }
    if (step.key === "charge" && step.state === "todo") {
      if (!weighing) return <Link className={stepLink} href={page}>Abrir a cobrança por peso</Link>;
      return weighing.charge ? (
        <button type="button" className={stepButton} onClick={weighing.charge}>
          {totals.toChargeMzn ? `Cobrar ${money(totals.toChargeMzn)}` : "Criar cobrança"}
        </button>
      ) : (
        <p className="text-sm text-[var(--color-text-secondary)]">As Finanças criam a cobrança.</p>
      );
    }
    if (step.key === "notify" && step.state === "todo" && canNotify) {
      return (
        <button
          type="button"
          className={stepButton}
          onClick={() =>
            open(noticeRequest(view, (result) =>
              setMessage(result.sent ? "Aviso enviado ao cliente." : "O cliente já tinha sido avisado com estes valores: não se enviou outra vez."),
            ))
          }
        >
          Avisar o cliente
        </button>
      );
    }
    if (step.key === "payment" && (step.state === "todo" || step.state === "waiting")) {
      return <Link className={stepLink} href={`${page}#cobrancas`}>Ver cobranças e pagamentos</Link>;
    }
    if (step.key === "advance" && step.state === "todo" && canAdvance) {
      return (
        <button type="button" className={stepButton} onClick={() => open(advanceRequest(view, () => setMessage("A encomenda avançou.")))}>
          {handover!.choice === "STORE_PICKUP" ? "Pronta para levantamento" : "Avançar com a entrega"}
        </button>
      );
    }
    return null;
  }

  return (
    <Section title="Peso e valor" description={orderStatus ? `Encomenda: ${humanizeOrderStatus(orderStatus).toLowerCase()}.` : undefined}>
      <AdminFeedbackDock feedback={message ? { tone: "success", message } : null} onClose={() => setMessage("")} />
      <dl className="grid gap-3 sm:grid-cols-3">
        <BigFact label={totals.count === 1 ? "Peso · 1 pacote" : `Peso · ${totals.count} pacotes`}>{totals.count > 0 ? formatKg(totals.weightKg) : "--"}</BigFact>
        {totals.totalMzn !== null ? <BigFact label="Valor do peso">{totals.count > 0 ? money(totals.totalMzn) : "--"}</BigFact> : null}
        <BigFact label="Pagamento" small>{paymentText}</BigFact>
      </dl>

      {next ? (
        <div className="mt-4 rounded-2xl border-2 border-[var(--color-danger)] p-4" aria-current="step">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--color-danger)]">
            {next.state === "waiting" ? "À espera do cliente" : "A seguir"}
          </p>
          <h3 className="mt-1 font-[family-name:var(--font-sora)] text-lg font-semibold text-[var(--color-text-primary)]">{next.title}</h3>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{next.detail}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2 empty:hidden">{stepAction(next)}</div>
        </div>
      ) : problem ? (
        <p className="mt-4 rounded-2xl bg-[var(--color-background-tertiary)] px-4 py-3 text-sm text-[var(--color-text-secondary)]">
          <strong className="text-[var(--color-text-primary)]">{problem.title}:</strong> {problem.detail}
        </p>
      ) : null}

      <ol className="mt-4 divide-y divide-[var(--color-border)]">
        {steps.map((step, index) => (
          <li key={step.key} className="flex items-center gap-3 py-2.5">
            <span
              aria-hidden="true"
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${step.state === "done" ? "bg-emerald-600 text-white" : "bg-[var(--color-background-tertiary)] text-[var(--color-text-primary)]"}`}
            >
              {step.state === "done" ? "✓" : index + 1}
            </span>
            <span className={`min-w-0 flex-1 text-sm ${step.state === "blocked" ? "text-[var(--color-text-secondary)]" : "font-semibold text-[var(--color-text-primary)]"}`}>
              {step.title}
              {step.key === "choice" && handover.choice ? <span className="font-normal text-[var(--color-text-secondary)]"> · {handoverChoiceLabel(handover.choice)}</span> : null}
            </span>
            {step.state === "blocked" ? null : <StatusPill status={step.state} label={STEP_STATE[step.state].label} tone={STEP_STATE[step.state].tone} />}
          </li>
        ))}
      </ol>

      {notice ? (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer py-1 text-[var(--color-text-secondary)]">
            Último aviso ao cliente: {dateTime(notice.notifiedAt)} por {text(notice.notifiedBy)}
          </summary>
          {notice.deliveries.length > 0 ? (
            <ul className="mt-2 space-y-2">
              {notice.deliveries.map((delivery, position) => (
                <li key={`${delivery.channel}-${position}`} className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{noticeChannelLabel(delivery.channel)}</span>
                  <span className="break-all text-[var(--color-text-secondary)]">{text(delivery.recipientMasked)}</span>
                  <StatusPill status={delivery.status} label={noticeStatus(delivery.status).label} tone={noticeStatus(delivery.status).tone} />
                  <span className="text-xs text-[var(--color-text-secondary)]">{dateTime(delivery.sentAt ?? delivery.createdAt)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-[var(--color-text-secondary)]">Ainda não há envios registados por canal.</p>
          )}
        </details>
      ) : null}
      {stateOf("advance") === "todo" && !canAdvance ? (
        <p className="mt-3 text-xs text-[var(--color-text-secondary)]">Quem avança a encomenda é a gestão de encomendas.</p>
      ) : null}
      {exceptional?.available ? (
        <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-[var(--color-border-strong)] p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">Já foi entregue e nunca foi pesada?</h3>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
              Se ainda a pode pesar, registe a pesagem. Se o cliente já a tem, feche a entrega com um motivo.
            </p>
          </div>
          <button
            type="button"
            className={stepButton}
            onClick={() => open(exceptionalCloseRequest(view, () => setMessage("Entrega fechada sem pesagem.")))}
          >
            Fechar sem pesagem
          </button>
        </div>
      ) : null}
      <ActionDialog
        request={dialog}
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          onChanged();
        }}
      />
    </Section>
  );
}

function BigFact({ label, small = false, children }: { label: string; small?: boolean; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-2xl bg-[var(--color-background-tertiary)] p-4">
      <dt className="text-xs font-semibold text-[var(--color-text-secondary)]">{label}</dt>
      <dd className={`mt-1 break-words font-[family-name:var(--font-sora)] font-semibold text-[var(--color-text-primary)] ${small ? "text-base" : "text-2xl"}`}>{children}</dd>
    </div>
  );
}

/** O mesmo painel no detalhe da encomenda: vai buscar a vista do peso. Quem não a pode ver não vê esta secção. */
export function OrderWeightHandover({ orderId, onChanged }: { orderId: string; onChanged: () => void }) {
  const { data, error, loading, reload } = useWeightResource<WeightOrderView>(weightOrderPath(orderId));
  if (!data && isAccessDenied(error)) return null;
  if (!data && error) return <WeightLoadError error={error} onRetry={reload} deniedMessage="" />;
  if (!data) return loading ? <WeightLoading message="A obter a pesagem desta encomenda." /> : null;
  return (
    <WeightHandoverPanel
      view={data}
      onChanged={() => {
        reload();
        onChanged();
      }}
    />
  );
}
