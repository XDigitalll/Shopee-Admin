"use client";

import Link from "next/link";
import { useState } from "react";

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
import { WeightFileButton, WeightLoadError, WeightLoading, isAccessDenied, text, useWeightResource } from "@/components/admin/weight/weight-common";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import type { Tone } from "@/lib/admin/billing";
import { humanizeOrderStatus } from "@/lib/admin/format";
import { canPerform } from "@/lib/admin/permissions";
import {
  activePackages,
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
 * Fase 3.14 — da chegada à sede até à entrega ou ao levantamento, em cinco passos separados. Aparece na página do peso e
 * no detalhe da encomenda. Nada avança sozinho e a escolha é sempre do cliente.
 */
export function WeightHandoverPanel({ view, onChanged, onReceive }: { view: WeightOrderView; onChanged: () => void; onReceive?: () => void }) {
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
  const photographed = activePackages(view).filter((pkg) => (pkg.photos ?? []).length > 0);

  function open(request: ActionRequest) {
    setMessage("");
    setDialog(request);
  }

  function stepAction(step: HandoverStep) {
    if (step.key === "weigh" && step.state === "todo") {
      return onReceive ? (
        <button type="button" className={stepButton} onClick={onReceive}>Registar pesagem</button>
      ) : (
        <Link className={stepLink} href={`${page}#pacotes`}>Abrir pacotes e pesagem</Link>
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
          Notificar cliente
        </button>
      );
    }
    if (step.key === "notify" && step.state === "blocked" && handover!.weighingComplete) {
      return <Link className={stepLink} href={`${page}#cobrancas`}>Ver cobranças</Link>;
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
    <Section title="Da chegada à entrega" description="Cinco passos separados. Chegar à sede não marca a encomenda como pronta.">
      <AdminFeedbackDock feedback={message ? { tone: "success", message } : null} onClose={() => setMessage("")} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Fact label="Encomenda">{orderStatus ? humanizeOrderStatus(orderStatus) : "--"}</Fact>
        <Fact label="Recepção">{view.allPackagesReceivedAt ? "Encerrada" : view.packageCount ? "Aberta" : "Por iniciar"}</Fact>
        <Fact label="Pesagem">{handover.weighingComplete ? "Concluída" : "Por concluir"}</Fact>
        <Fact label="Peso total">{summary ? formatKg(summary.totalWeightKg) : view.totalWeightKg !== null ? formatKg(view.totalWeightKg) : "--"}</Fact>
        {summary ? <Fact label="Valor do transporte">{money(summary.totalAmountMzn)}</Fact> : null}
        <Fact label="Pagamento">
          {handover.paymentSettled ? "Pago ou dispensado" : summary?.proofUnderReview ? "Comprovativo em análise" : summary ? `Por pagar: ${money(summary.toPayMzn)}` : "Por pagar"}
        </Fact>
        {summary ? <Fact label="Aviso ao cliente">{notice ? (notice.upToDate ? "Enviado" : "Desactualizado") : "Por enviar"}</Fact> : null}
        <Fact label="Modalidade">{handoverChoiceLabel(handover.choice)}</Fact>
      </div>

      {photographed.length > 0 ? (
        <div className="mt-4 flex flex-wrap items-start gap-2">
          {photographed.map((pkg) => (
            <WeightFileButton key={pkg.id} target={{ kind: "scale", packageId: pkg.id }} label={`Balança · volume ${pkg.packageNo}`} />
          ))}
        </div>
      ) : null}

      <ol className="mt-5 space-y-3">
        {steps.map((step, index) => (
          <li key={step.key} className="rounded-2xl border border-[var(--color-border)] p-3 sm:p-4" aria-current={step.state === "todo" ? "step" : undefined}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 gap-3">
                <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--color-background-tertiary)] text-sm font-semibold text-[var(--color-text-primary)]">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">{step.title}</h3>
                    <StatusPill status={step.state} label={STEP_STATE[step.state].label} tone={STEP_STATE[step.state].tone} />
                  </div>
                  <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{step.detail}</p>
                  {step.key === "choice" && handover.chosenAt ? (
                    <p className="mt-1 text-xs text-[var(--color-text-secondary)]">Escolhido em {dateTime(handover.chosenAt)}</p>
                  ) : null}
                </div>
              </div>
              {stepAction(step)}
            </div>
            {step.key === "notify" && notice ? (
              <div className="mt-3 border-t border-[var(--color-border)] pt-3 text-sm">
                <p className="text-[var(--color-text-secondary)]">
                  Último aviso em {dateTime(notice.notifiedAt)} por {text(notice.notifiedBy)}
                </p>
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
              </div>
            ) : null}
          </li>
        ))}
      </ol>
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
