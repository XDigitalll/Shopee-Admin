"use client";

import Link from "next/link";
import { Fragment, useState, type ReactNode } from "react";

import {
  ActionDialog,
  EmptyNote,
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
import { AdminBanner, AdminFeedbackDock } from "@/components/admin/feedback-state";
import {
  WeightBackLink,
  WeightFileButton,
  WeightLoadError,
  WeightLoading,
  WeightPill,
  text,
  useWeightResource,
} from "@/components/admin/weight/weight-common";
import { WeightPackageEstimate } from "@/components/admin/weight/weight-package-estimate";
import { WeightHandoverPanel } from "@/components/admin/weight/weight-handover-panel";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { humanizeOrderStatus } from "@/lib/admin/format";
import { hasPermission } from "@/lib/admin/permissions";
import {
  CANCEL_REASON_MIN,
  CORRECTION_REJECT_MIN,
  SETTLEMENT_CHOICE_LABELS,
  SETTLEMENT_NOTE_MIN,
  COURIER_NOTE_MIN,
  DECISION_NOTE_MIN,
  REJECT_NOTE_MIN,
  SHORTFALL_NOTE_MIN,
  VOID_REASON_MIN,
  WAIVER_JUSTIFICATION_MIN,
  WAIVER_NOTE_MIN,
  MONEY_INPUT_ERROR,
  PACKAGE_TEXT_MAX,
  SCALE_PHOTO_ACCEPT,
  WEIGHT_INPUT_ERROR,
  WEIGHT_REASON_MIN,
  activePackages,
  allowedOperation,
  canDecideRequest,
  canRecordCounterPayment,
  canResolveShortfall,
  chargeActions,
  chargeablePackages,
  courierDueCharges,
  exactAmountError,
  financeReviewActions,
  formatKg,
  interventionMin,
  operationLabel,
  optionalPackageText,
  packageActions,
  parseMoneyInput,
  paymentActions,
  parseWeightKgInput,
  receivePackageErrorMessage,
  receptionActions,
  requestOutcomeMessage,
  handoverSteps,
  requiredReason,
  weightTotals,
  scalePhotoError,
  selectedPackageIds,
  settlementChoices,
  signedDifference,
  topUpDue,
  weightCancelChargePath,
  weightCancelRequestPath,
  weightChargeRequestPath,
  weightChargesPath,
  weightConfirmPaymentPath,
  weightCorrectionPath,
  weightCounterPaymentPath,
  weightCourierPaymentPath,
  weightMinimumPath,
  weightOrderPath,
  weightReceivePackagePath,
  weightReceptionPath,
  weightRejectPaymentPath,
  weightRequestDecisionPath,
  weightResolveShortfallPath,
  weightStatus,
  weightVoidPackagePath,
  weightVoidPaymentPath,
  weightWriteErrorMessage,
  waivablePackages,
  waiverActions,
  weightApproveCorrectionPath,
  weightAuthorizeWaiverPath,
  weightRejectCorrectionPath,
  weightSettlementDecisionPath,
  weightSettlementExtraChargePath,
  weightSettlementRefundPath,
  settlementExecutionActions,
  CANCELLATION_REFUND_REASON_MIN,
  cancellationRefundActions,
  parseRefundAmount,
  weightCancellationRefundPath,
  type WeightCancellationRefundResult,
  awaitingExecution,
  weightRejectWaiverPath,
  weightRequestWaiverPath,
  REGENERATE_REASON_MIN,
  pickablePackages,
  pickupActions,
  pickupKindLabel,
  pickupRequest,
  weightPickupPath,
  weightRegeneratePickupCodePath,
  type WeightPickupCodeRegenerated,
  type WeightPickupResult,
  type WeightChargeResult,
  type WeightChargeView,
  type WeightCorrectionResult,
  type WeightCorrectionView,
  type WeightReviewView,
  type WeightExecutionResult,
  type SettlementDecision,
  type WeightDueChargeView,
  type WeightOrderView as OrderView,
  type WeightPackageReceived,
  type WeightPackageView,
  type WeightPaymentView,
  type WeightRequestResult,
  type WeightRequestView,
  type WeightWaiverResult,
  type WeightWaiverView,
  type WeightShortfallView,
} from "@/lib/admin/weight-billing";

const DENIED =
  "Não tem acesso a esta encomenda, ou ela não existe ou não usa a cobrança por peso. Confirme o número da encomenda.";

function packages(numbers: Array<number | null>) {
  const known = numbers.filter((value): value is number => value !== null);
  return known.length ? known.map((value) => `#${value}`).join(", ") : "--";
}

/**
 * Formulário «Registar próximo pacote» (fase 2). O peso aceita vírgula ou ponto e segue sem arredondar; a data e o
 * funcionário são sempre os do servidor. A chave de idempotência fica estável para os mesmos dados (billingWrite), por isso
 * um segundo clique ou uma repetição depois de falha de rede nunca cria um segundo pacote.
 */
function receivePackageRequest(view: OrderView, onReceived: (result: WeightPackageReceived) => void): ActionRequest {
  return {
    title: "Registar próximo pacote",
    message: `Encomenda ${view.orderCode ?? `#${view.orderId}`}. Escreva o peso, junte a fotografia da balança e registe.`,
    confirmLabel: "Registar pacote",
    fields: [
      {
        name: "weightKg",
        label: "Peso do pacote",
        required: true,
        inputMode: "decimal",
        maxLength: 14,
        unit: "kg",
        autoFocus: true,
        hint: "Ex.: 1,250 — no máximo 3 casas decimais.",
        after: (weight) => <WeightPackageEstimate weight={weight} minimum={view.minimum} />,
      },
      { name: "scalePhoto", label: "Fotografia da balança", kind: "file", required: true, accept: SCALE_PHOTO_ACCEPT, hint: "JPG, PNG ou WebP, até 10 MB." },
      { name: "trackingCode", label: "Código de rastreio", maxLength: PACKAGE_TEXT_MAX, secondary: true },
      { name: "carrier", label: "Transportadora", maxLength: PACKAGE_TEXT_MAX, secondary: true },
    ],
    submit: async (values, files) => {
      const weightKg = parseWeightKgInput(values.weightKg ?? "");
      if (!weightKg) throw new Error(WEIGHT_INPUT_ERROR);
      const photo = files.scalePhoto ?? null;
      const photoError = scalePhotoError(photo);
      if (photoError || !photo) throw new Error(photoError ?? "Anexe a fotografia da balança.");
      const tracking = optionalPackageText(values.trackingCode, "O código de rastreio");
      if (tracking.error) throw new Error(tracking.error);
      const carrier = optionalPackageText(values.carrier, "A transportadora");
      if (carrier.error) throw new Error(carrier.error);

      const form = new FormData();
      form.append("weightKg", weightKg);
      form.append("scalePhoto", photo);
      if (tracking.value) form.append("trackingCode", tracking.value);
      if (carrier.value) form.append("carrier", carrier.value);
      try {
        onReceived(await billingWrite<WeightPackageReceived>(weightReceivePackagePath(view.orderId), "POST", form));
      } catch (failure) {
        throw new Error(receivePackageErrorMessage(failure));
      }
    },
  };
}

// ───────────────────────────── fases 3.1 e 3.2 ─────────────────────────────

/** Correcção do peso: fotografia da nova pesagem sempre obrigatória (decisão de 2026-12-17). */
function correctWeightRequest(pkg: WeightPackageView, onDone: (result: WeightCorrectionResult) => void): ActionRequest {
  const paid = pkg.billingStatus === "PAID" || pkg.billingStatus === "PAYMENT_WAIVED";
  return {
    title: `Corrigir o peso do pacote #${pkg.packageNo}`,
    message: paid
      ? "Este pacote já foi pago ou dispensado: a correcção fica à espera da aprovação das Finanças e só depois muda o peso."
      : "O novo peso aplica-se já, com a tarifa do pacote. Pese de novo e fotografe o visor da balança.",
    confirmLabel: paid ? "Pedir correcção" : "Corrigir peso",
    fields: [
      { name: "weightKg", label: "Novo peso", required: true, inputMode: "decimal", maxLength: 14, unit: "kg", autoFocus: true, hint: "Ex.: 1,250 — no máximo 3 casas decimais." },
      { name: "photo", label: "Fotografia da nova pesagem", kind: "file", required: true, accept: SCALE_PHOTO_ACCEPT, hint: "JPG, PNG ou WebP, até 10 MB." },
      { name: "reason", label: "Motivo", kind: "textarea", required: true, hint: `Mínimo ${WEIGHT_REASON_MIN} caracteres.` },
    ],
    submit: async (values, files) => {
      const weightKg = parseWeightKgInput(values.weightKg ?? "");
      if (!weightKg) throw new Error(WEIGHT_INPUT_ERROR);
      const photo = files.photo ?? null;
      const photoError = scalePhotoError(photo);
      if (photoError || !photo) throw new Error(photoError ? photoError.replace("balança", "nova pesagem") : "Anexe a fotografia da nova pesagem.");
      const reason = requiredReason(values.reason, `Indique o motivo da correcção (mínimo ${WEIGHT_REASON_MIN} caracteres).`);
      if (reason.error) throw new Error(reason.error);
      const form = new FormData();
      form.append("weightKg", weightKg);
      form.append("reason", reason.value);
      form.append("photo", photo);
      try {
        onDone(await billingWrite<WeightCorrectionResult>(weightCorrectionPath(pkg.id), "POST", form));
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível corrigir o peso."));
      }
    },
  };
}

function voidPackageRequest(pkg: WeightPackageView, onDone: () => void): ActionRequest {
  return {
    title: `Anular o pacote #${pkg.packageNo}`,
    message: "Use só para um pacote registado por engano (ex.: em duplicado). O registo fica no histórico e deixa de contar.",
    confirmLabel: "Anular pacote",
    danger: true,
    fields: [{ name: "reason", label: "Motivo", kind: "textarea", required: true, hint: `Mínimo ${WEIGHT_REASON_MIN} caracteres.` }],
    submit: async (values) => {
      const reason = requiredReason(values.reason, `Indique o motivo da anulação (mínimo ${WEIGHT_REASON_MIN} caracteres).`);
      if (reason.error) throw new Error(reason.error);
      try {
        await billingWrite(weightVoidPackagePath(pkg.id), "POST", { reason: reason.value });
        onDone();
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível anular o pacote."));
      }
    },
  };
}

function declareAllRequest(view: OrderView, onDone: () => void): ActionRequest {
  const count = activePackages(view).length;
  return {
    title: "Declarar que chegaram todos os pacotes",
    message: `Confirma que não falta nenhum pacote (${count} registado${count === 1 ? "" : "s"})? A recepção fica encerrada e, se houver taxa mínima, o acerto passa a poder ser cobrado.`,
    confirmLabel: "Declarar todos recebidos",
    submit: async () => {
      try {
        await billingWrite(weightReceptionPath(view.orderId, "complete"), "POST", {});
        onDone();
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível encerrar a recepção."));
      }
    },
  };
}

/** Motivo proposto na intervenção do SUPER_ADMIN; continua obrigatório e pode ser mudado antes de confirmar. */
const CHARGE_REASON = "Cobrança do peso dos pacotes recebidos na sede.";

/**
 * «Chegaram todos»: fecha a recepção e, se o cargo pode, cria logo a cobrança de tudo o que falta cobrar. São as duas
 * operações de sempre, uma a seguir à outra. Se só a segunda falhar, a recepção fica fechada e o passo «Criar cobrança»
 * continua disponível; por isso não se repete a primeira.
 */
function finishWeighingRequest(view: OrderView, onDone: (message: string, failed: boolean) => void): ActionRequest {
  const packageIds = chargeablePackages(view).map((pkg) => pkg.id);
  if (!chargeActions(view).create || packageIds.length === 0) {
    return declareAllRequest(view, () => onDone("Pesagem fechada: chegaram todos os pacotes.", false));
  }
  const exceptional = chargeActions(view).createExceptional;
  const totals = weightTotals(view);
  const minimum = Number(view.minimum?.minimumAmountMzn ?? 0) > 0;
  return {
    title: "Chegaram todos: fechar e cobrar",
    message: `${totals.count === 1 ? "1 pacote" : `${totals.count} pacotes`}, ${formatKg(totals.weightKg)}. Vai cobrar ${money(totals.toChargeMzn)}${minimum ? ", mais o acerto da taxa mínima se for preciso" : ""}. Depois só falta avisar o cliente.`,
    confirmLabel: `Fechar e cobrar ${money(totals.toChargeMzn)}`,
    fields: exceptional
      ? [{ name: "reason", label: "Motivo", kind: "textarea", required: true, initial: CHARGE_REASON, hint: `Fica na auditoria. Mínimo ${WEIGHT_REASON_MIN} caracteres.` }]
      : [],
    submit: async (values) => {
      const reason = exceptional ? requiredReason(values.reason, `Indique o motivo (mínimo ${WEIGHT_REASON_MIN} caracteres).`) : null;
      if (reason?.error) throw new Error(reason.error);
      try {
        await billingWrite(weightReceptionPath(view.orderId, "complete"), "POST", {});
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível fechar a pesagem."));
      }
      try {
        const body = reason ? { packageIds, reason: reason.value } : { packageIds };
        const result = await billingWrite<WeightChargeResult>(weightChargesPath(view.orderId), "POST", body);
        onDone(`Pesagem fechada e cobrança criada: ${money(result.totalAmountMzn)}. Agora avise o cliente.`, false);
      } catch (failure) {
        onDone(`A pesagem ficou fechada, mas a cobrança não foi criada. ${weightWriteErrorMessage(failure, "Tente outra vez em «Criar cobrança».")}`, true);
      }
    },
  };
}

function reopenReceptionRequest(view: OrderView, onDone: () => void): ActionRequest {
  return {
    title: "Reabrir a recepção",
    message: "Use quando chegar mais um pacote depois de a recepção ter sido encerrada. A declaração anterior fica no histórico.",
    confirmLabel: "Reabrir recepção",
    fields: [{ name: "reason", label: "Motivo", kind: "textarea", required: true, hint: `Mínimo ${WEIGHT_REASON_MIN} caracteres.` }],
    submit: async (values) => {
      const reason = requiredReason(values.reason, `Justifique a reabertura (mínimo ${WEIGHT_REASON_MIN} caracteres).`);
      if (reason.error) throw new Error(reason.error);
      try {
        await billingWrite(weightReceptionPath(view.orderId, "reopen"), "POST", { reason: reason.value });
        onDone();
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível reabrir a recepção."));
      }
    },
  };
}

/**
 * Taxa mínima (Finanças). Na intervenção excepcional do SUPER_ADMIN o motivo é obrigatório (decisão de 2026-12-17);
 * para as Finanças é opcional e fica na auditoria. remove = retirar a taxa mínima (os dois valores vazios).
 */
function minimumRequest(view: OrderView, exceptional: boolean, remove: boolean, onDone: () => void): ActionRequest {
  const reasonField = {
    name: "reason",
    label: exceptional ? "Motivo da intervenção" : "Motivo",
    kind: "textarea" as const,
    required: exceptional,
    hint: exceptional
      ? `Obrigatório: é uma operação das Finanças (mínimo ${WEIGHT_REASON_MIN} caracteres). Fica na auditoria.`
      : "Opcional. Fica na auditoria.",
  };
  const current = view.minimum;
  return {
    title: remove ? "Retirar a taxa mínima" : "Definir a taxa mínima",
    message: remove
      ? "A encomenda deixa de ter taxa mínima. Só é possível enquanto o acerto não tiver sido cobrado."
      : "Valor mínimo a cobrar pela encomenda e peso total até ao qual se aplica. Só se altera enquanto o acerto não tiver sido cobrado.",
    confirmLabel: remove ? "Retirar taxa mínima" : "Guardar taxa mínima",
    danger: remove,
    fields: remove
      ? [reasonField]
      : [
          {
            name: "minimumAmountMzn",
            label: "Valor mínimo (MZN)",
            required: true,
            inputMode: "decimal",
            maxLength: 18,
            initial: current?.minimumAmountMzn != null ? String(current.minimumAmountMzn) : "",
            hint: "Ex.: 1000,00",
          },
          {
            name: "referenceWeightKg",
            label: "Peso de referência (kg)",
            required: true,
            inputMode: "decimal",
            maxLength: 14,
            initial: current?.referenceWeightKg != null ? String(current.referenceWeightKg) : "",
            hint: "Peso total até ao qual se cobra o mínimo. Ex.: 2,000",
          },
          reasonField,
        ],
    submit: async (values) => {
      const body: Record<string, unknown> = {};
      if (!remove) {
        const amount = parseMoneyInput(values.minimumAmountMzn ?? "");
        if (!amount) throw new Error(MONEY_INPUT_ERROR);
        const reference = parseWeightKgInput(values.referenceWeightKg ?? "");
        if (!reference) throw new Error(WEIGHT_INPUT_ERROR);
        body.minimumAmountMzn = amount;
        body.referenceWeightKg = reference;
      }
      const reason = String(values.reason ?? "").trim();
      if (exceptional && reason.length < WEIGHT_REASON_MIN) {
        throw new Error(`Indique o motivo da intervenção (mínimo ${WEIGHT_REASON_MIN} caracteres).`);
      }
      if (reason) body.reason = reason;
      try {
        await billingWrite(weightMinimumPath(view.orderId), "POST", body);
        onDone();
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível guardar a taxa mínima."));
      }
    },
  };
}

// ───────────────────────────── fase 3.3: cobranças ─────────────────────────────

/**
 * Escolha dos pacotes (um visto por pacote que se pode cobrar). counter = pedido do cliente registado ao balcão: o
 * sistema valida e cria a cobrança em nome do cliente; sem counter = as Finanças criam directamente.
 */
function newChargeRequest(view: OrderView, counter: boolean, exceptional: boolean, onDone: (message: string, failed: boolean) => void): ActionRequest {
  const candidates = chargeablePackages(view);
  const topUp = topUpDue(view);
  const intro = counter
    ? "Registe o pedido do cliente: escolha os pacotes que ele quer pagar. O sistema confirma o estado dos pacotes e calcula o valor; a cobrança fica em nome do cliente."
    : "Escolha os pacotes a incluir. O valor é calculado pelo sistema a partir do peso e da tarifa de cada pacote.";
  const extra = [
    topUp > 0 ? `O acerto da taxa mínima em falta (${money(topUp)}) entra automaticamente nesta cobrança.` : "",
    exceptional ? `Criar cobranças é uma operação das Finanças: como SUPER_ADMIN, indique o motivo da intervenção (mínimo ${WEIGHT_REASON_MIN} caracteres).` : "",
  ].filter(Boolean);
  return {
    title: counter ? "Registar pedido de cobrança do cliente" : "Criar cobrança",
    message: [intro, ...extra].join(" "),
    confirmLabel: counter ? "Registar pedido" : "Criar cobrança",
    fields: [
      ...candidates.map((pkg) => ({
        name: `pkg_${pkg.id}`,
        kind: "checkbox" as const,
        // As Finanças costumam cobrar tudo; no pedido do cliente é ele que escolhe.
        initial: counter ? undefined : "true",
        label: [`Pacote #${pkg.packageNo}`, pkg.weightKg !== null ? formatKg(pkg.weightKg) : null, pkg.amountMzn !== null ? money(pkg.amountMzn) : null]
          .filter(Boolean)
          .join(" · "),
      })),
      ...(exceptional && !counter
        ? [{ name: "reason", label: "Motivo da intervenção", kind: "textarea" as const, required: true, initial: CHARGE_REASON, hint: `Mínimo ${WEIGHT_REASON_MIN} caracteres. Fica na auditoria.` }]
        : []),
    ],
    submit: async (values) => {
      const packageIds = selectedPackageIds(values);
      if (packageIds.length === 0 && topUp <= 0) throw new Error("Escolha pelo menos um pacote.");
      const reason = exceptional && !counter
        ? requiredReason(values.reason, `Indique o motivo da intervenção (mínimo ${WEIGHT_REASON_MIN} caracteres).`)
        : null;
      if (reason?.error) throw new Error(reason.error);
      try {
        if (counter) {
          const result = await billingWrite<WeightRequestResult>(weightChargeRequestPath(view.orderId), "POST", { packageIds });
          onDone(requestOutcomeMessage(result), result.status === "REJECTED");
        } else {
          const body = reason ? { packageIds, reason: reason.value } : { packageIds };
          const result = await billingWrite<WeightChargeResult>(weightChargesPath(view.orderId), "POST", body);
          onDone(`Cobrança ${result.chargeNo} criada: ${money(result.totalAmountMzn)}.`, false);
        }
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, counter ? "Não foi possível registar o pedido." : "Não foi possível criar a cobrança."));
      }
    },
  };
}

/** As Finanças cancelam uma cobrança por pagar (os pacotes voltam a «por cobrar»). */
function cancelChargeRequest(charge: WeightChargeView, exceptional: boolean, onDone: () => void): ActionRequest {
  const min = interventionMin(exceptional, CANCEL_REASON_MIN);
  return {
    title: `Cancelar a cobrança ${charge.chargeNo}`,
    message: [
      "Os pacotes desta cobrança voltam a ficar por cobrar. Uma cobrança paga nunca se cancela (usa-se o reembolso).",
      exceptional ? "Como SUPER_ADMIN, o motivo serve de motivo da intervenção." : "",
    ]
      .filter(Boolean)
      .join(" "),
    confirmLabel: "Cancelar cobrança",
    danger: true,
    fields: [{ name: "reason", label: "Motivo", kind: "textarea", required: true, hint: `Mínimo ${min} caracteres. Fica na auditoria.` }],
    submit: async (values) => {
      const reason = requiredReason(values.reason, `Indique o motivo do cancelamento (mínimo ${min} caracteres).`, min);
      if (reason.error) throw new Error(reason.error);
      try {
        await billingWrite(weightCancelChargePath(charge.id), "POST", { reason: reason.value });
        onDone();
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível cancelar a cobrança."));
      }
    },
  };
}

/** Pedido de cancelamento do cliente registado ao balcão: automático ou à espera das Finanças (decide o sistema). */
function requestCancelRequest(charge: WeightChargeView, onDone: (message: string, failed: boolean) => void): ActionRequest {
  return {
    title: `Pedido de cancelamento da cobrança ${charge.chargeNo}`,
    message:
      "Registe o pedido do cliente. Se a cobrança foi pedida por ele e não tem comprovativo, é cancelada logo; nos outros casos fica à espera da decisão das Finanças.",
    confirmLabel: "Registar pedido",
    fields: [{ name: "reason", label: "Motivo indicado pelo cliente", kind: "textarea", required: true, hint: `Mínimo ${CANCEL_REASON_MIN} caracteres.` }],
    submit: async (values) => {
      const reason = requiredReason(values.reason, `Indique o motivo do cliente (mínimo ${CANCEL_REASON_MIN} caracteres).`, CANCEL_REASON_MIN);
      if (reason.error) throw new Error(reason.error);
      try {
        const result = await billingWrite<WeightRequestResult>(weightCancelRequestPath(charge.id), "POST", { reason: reason.value });
        onDone(requestOutcomeMessage(result), result.status === "REJECTED");
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível registar o pedido."));
      }
    },
  };
}

/** As Finanças aprovam (cancela a cobrança) ou recusam (a cobrança mantém-se) um pedido de cancelamento. */
function decideRequestDialog(request: WeightRequestView, approve: boolean, onDone: () => void): ActionRequest {
  return {
    title: approve ? "Aprovar o pedido de cancelamento" : "Recusar o pedido de cancelamento",
    message: approve
      ? "A cobrança é cancelada e os pacotes voltam a ficar por cobrar. Quem fez ou registou o pedido não o pode decidir."
      : "A cobrança mantém-se por pagar. Quem fez ou registou o pedido não o pode decidir.",
    confirmLabel: approve ? "Aprovar e cancelar" : "Recusar pedido",
    danger: approve,
    fields: [{ name: "note", label: "Justificação", kind: "textarea", required: true, hint: `Mínimo ${DECISION_NOTE_MIN} caracteres. Fica na auditoria.` }],
    submit: async (values) => {
      const note = requiredReason(values.note, `Justifique a decisão (mínimo ${DECISION_NOTE_MIN} caracteres).`, DECISION_NOTE_MIN);
      if (note.error) throw new Error(note.error);
      try {
        await billingWrite(weightRequestDecisionPath(request.id), "POST", { approve, note: note.value });
        onDone();
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível guardar a decisão."));
      }
    },
  };
}

// ───────────────────────────── fase 3.4: pagamentos ─────────────────────────────

const AMOUNT_FIELD_HINT = "Só o valor exacto da cobrança é aceite.";

/** As Finanças confirmam a transferência: só pelo valor exacto (decisão 11). */
function confirmTransferDialog(payment: WeightPaymentView, exceptional: boolean, onDone: () => void): ActionRequest {
  return {
    title: "Confirmar a transferência",
    message: [
      `Confirme o valor que entrou de facto na conta. A cobrança é de ${money(payment.expectedAmountMzn)}; um valor diferente é recusado (rejeite o comprovativo e, se o cliente pagou a mais, trate-o como reembolso).`,
      "A cobrança fica paga e o recebimento fica por reconciliar. Quem enviou o comprovativo não o pode confirmar.",
      exceptional ? `Como SUPER_ADMIN, indique o motivo da intervenção (mínimo ${WEIGHT_REASON_MIN} caracteres).` : "",
    ]
      .filter(Boolean)
      .join(" "),
    confirmLabel: "Confirmar pagamento",
    fields: [
      { name: "receivedAmount", label: "Valor recebido (MZN)", required: true, inputMode: "decimal", hint: AMOUNT_FIELD_HINT },
      exceptional
        ? { name: "note", label: "Motivo da intervenção", kind: "textarea", required: true, maxLength: 1000, hint: `Mínimo ${WEIGHT_REASON_MIN} caracteres.` }
        : { name: "note", label: "Nota (opcional)", kind: "textarea", maxLength: 1000 },
    ],
    submit: async (values) => {
      const amountError = exactAmountError(values.receivedAmount, payment.expectedAmountMzn);
      if (amountError) throw new Error(amountError);
      const reason = exceptional ? requiredReason(values.note, `Indique o motivo da intervenção (mínimo ${WEIGHT_REASON_MIN} caracteres).`) : null;
      if (reason?.error) throw new Error(reason.error);
      try {
        await billingWrite(weightConfirmPaymentPath(payment.id), "POST", {
          receivedAmountMzn: parseMoneyInput(values.receivedAmount),
          note: String(values.note ?? "").trim() || null,
        });
        onDone();
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível confirmar o pagamento."));
      }
    },
  };
}

/** As Finanças rejeitam o comprovativo: a cobrança volta a estar por pagar. */
function rejectTransferDialog(payment: WeightPaymentView, exceptional: boolean, onDone: () => void): ActionRequest {
  const min = interventionMin(exceptional, REJECT_NOTE_MIN);
  return {
    title: "Rejeitar o comprovativo",
    message: [
      "A cobrança volta a estar por pagar e o cliente pode enviar outro comprovativo.",
      exceptional ? "Como SUPER_ADMIN, o motivo serve de motivo da intervenção." : "",
    ]
      .filter(Boolean)
      .join(" "),
    confirmLabel: "Rejeitar comprovativo",
    danger: true,
    fields: [{ name: "note", label: "Motivo", kind: "textarea", required: true, hint: `Mínimo ${min} caracteres.` }],
    submit: async (values) => {
      const note = requiredReason(values.note, `Indique o motivo da rejeição (mínimo ${min} caracteres).`, min);
      if (note.error) throw new Error(note.error);
      try {
        await billingWrite(weightRejectPaymentPath(payment.id), "POST", { note: note.value });
        onDone();
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível rejeitar o comprovativo."));
      }
    },
  };
}

/** As Finanças anulam um pagamento confirmado por engano, antes da reconciliação (decisão 10). */
function voidPaymentDialog(payment: WeightPaymentView, exceptional: boolean, onDone: () => void): ActionRequest {
  return {
    title: "Anular o pagamento",
    message: [
      "Use só para um pagamento confirmado por engano. O pagamento e o recibo ficam anulados, a cobrança volta a estar por pagar e os pacotes voltam a «em cobrança».",
      "Só é possível antes da reconciliação e sem pacotes levantados; depois disso, use o reembolso. Quem registou, validou ou recebeu o pagamento não o pode anular.",
      exceptional ? "Como SUPER_ADMIN, fica registado como intervenção excepcional." : "",
    ]
      .filter(Boolean)
      .join(" "),
    confirmLabel: "Anular pagamento",
    danger: true,
    fields: [{ name: "reason", label: "Motivo", kind: "textarea", required: true, hint: `Mínimo ${VOID_REASON_MIN} caracteres. Fica na auditoria.` }],
    submit: async (values) => {
      const reason = requiredReason(values.reason, `Indique o motivo da anulação (mínimo ${VOID_REASON_MIN} caracteres).`, VOID_REASON_MIN);
      if (reason.error) throw new Error(reason.error);
      try {
        await billingWrite(weightVoidPaymentPath(payment.id), "POST", { reason: reason.value });
        onDone();
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível anular o pagamento."));
      }
    },
  };
}

/** Pagamento ao balcão registado pelas Finanças (valor exacto; fica por reconciliar por outra pessoa). */
function counterPaymentDialog(charge: WeightChargeView, exceptional: boolean, onDone: () => void): ActionRequest {
  return {
    title: `Pagamento ao balcão · cobrança ${charge.chargeNo}`,
    message: [
      `Registe o valor recebido ao balcão. A cobrança é de ${money(charge.totalAmountMzn)}; só o valor exacto é aceite.`,
      "A cobrança fica paga e o recebimento fica por reconciliar por outra pessoa das Finanças.",
      exceptional ? `Como SUPER_ADMIN, indique o motivo da intervenção (mínimo ${WEIGHT_REASON_MIN} caracteres).` : "",
    ]
      .filter(Boolean)
      .join(" "),
    confirmLabel: "Registar pagamento",
    fields: [
      { name: "amount", label: "Valor recebido (MZN)", required: true, inputMode: "decimal", hint: AMOUNT_FIELD_HINT },
      { name: "reference", label: "Referência (opcional)", maxLength: 120, hint: "Ex.: número do talão ou da transacção feita na hora." },
      exceptional
        ? { name: "note", label: "Motivo da intervenção", kind: "textarea", required: true, maxLength: 1000, hint: `Mínimo ${WEIGHT_REASON_MIN} caracteres.` }
        : { name: "note", label: "Nota (opcional)", kind: "textarea", maxLength: 1000 },
    ],
    submit: async (values) => {
      const amountError = exactAmountError(values.amount, charge.totalAmountMzn);
      if (amountError) throw new Error(amountError);
      const reason = exceptional ? requiredReason(values.note, `Indique o motivo da intervenção (mínimo ${WEIGHT_REASON_MIN} caracteres).`) : null;
      if (reason?.error) throw new Error(reason.error);
      try {
        await billingWrite(weightCounterPaymentPath(charge.id), "POST", {
          amountMzn: parseMoneyInput(values.amount),
          reference: String(values.reference ?? "").trim() || null,
          note: String(values.note ?? "").trim() || null,
        });
        onDone();
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível registar o pagamento."));
      }
    },
  };
}

/** Dinheiro recebido pelo estafeta na porta: excepção, sempre com motivo (regra B). */
function courierPaymentDialog(due: WeightDueChargeView, onDone: () => void): ActionRequest {
  return {
    title: `Dinheiro recebido na porta · cobrança ${due.chargeNo}`,
    message: `O pagamento normal é por transferência. Registe dinheiro vivo só como excepção e diga porquê. O valor tem de ser exactamente ${money(due.totalAmountMzn)}. O dinheiro fica em seu nome (estafeta atribuído) até as Finanças confirmarem a transferência.`,
    confirmLabel: "Registar dinheiro recebido",
    fields: [
      { name: "amount", label: "Valor recebido (MZN)", required: true, inputMode: "decimal", hint: AMOUNT_FIELD_HINT },
      { name: "note", label: "Motivo do pagamento em dinheiro", kind: "textarea", required: true, hint: `Mínimo ${COURIER_NOTE_MIN} caracteres.` },
    ],
    submit: async (values) => {
      const amountError = exactAmountError(values.amount, due.totalAmountMzn);
      if (amountError) throw new Error(amountError);
      const note = requiredReason(values.note, `Indique o motivo (mínimo ${COURIER_NOTE_MIN} caracteres).`, COURIER_NOTE_MIN);
      if (note.error) throw new Error(note.error);
      try {
        await billingWrite(weightCourierPaymentPath(due.chargeId), "POST", { amountMzn: parseMoneyInput(values.amount), note: note.value });
        onDone();
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível registar o dinheiro recebido."));
      }
    },
  };
}

/** As Finanças fecham uma falta do estafeta com uma nota (sem descontos no pagamento do estafeta). */
export function resolveShortfallDialog(shortfall: WeightShortfallView, onDone: () => void): ActionRequest {
  return {
    title: "Resolver a falta do estafeta",
    message: `Faltam ${money(shortfall.shortfallMzn)} entregues por ${shortfall.courier}. O cliente pagou o valor certo e não volta a ser cobrado; não há descontos no pagamento do estafeta. Explique como ficou resolvido.`,
    confirmLabel: "Marcar como resolvida",
    fields: [{ name: "note", label: "Como foi resolvida", kind: "textarea", required: true, hint: `Mínimo ${SHORTFALL_NOTE_MIN} caracteres. Fica na auditoria.` }],
    submit: async (values) => {
      const note = requiredReason(values.note, `Explique a resolução (mínimo ${SHORTFALL_NOTE_MIN} caracteres).`, SHORTFALL_NOTE_MIN);
      if (note.error) throw new Error(note.error);
      try {
        await billingWrite(weightResolveShortfallPath(shortfall.id), "POST", { note: note.value });
        onDone();
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível resolver a falta."));
      }
    },
  };
}

// ───────────────────────────── fase 3.6: dispensas de pagamento ─────────────────────────────

/** A operação pede a dispensa de pagamento de pacotes por cobrar; as Finanças decidem depois. */
function requestWaiverDialog(view: OrderView, onDone: (result: WeightWaiverResult) => void): ActionRequest {
  return {
    title: "Pedir dispensa de pagamento",
    message:
      "Escolha os pacotes que o cliente não vai pagar e explique porquê. O pedido fica à espera das Finanças; enquanto isso, estes pacotes não entram em cobranças. Quem pede não pode decidir.",
    confirmLabel: "Pedir dispensa",
    fields: [
      ...waivablePackages(view).map((pkg) => ({
        name: `pkg_${pkg.id}`,
        kind: "checkbox" as const,
        label: [`Pacote #${pkg.packageNo}`, pkg.weightKg !== null ? formatKg(pkg.weightKg) : null, pkg.amountMzn !== null ? money(pkg.amountMzn) : null]
          .filter(Boolean)
          .join(" · "),
      })),
      { name: "justification", label: "Justificação", kind: "textarea" as const, required: true, maxLength: 1000, hint: `Mínimo ${WAIVER_JUSTIFICATION_MIN} caracteres. As Finanças lêem-na para decidir.` },
    ],
    submit: async (values) => {
      const packageIds = selectedPackageIds(values);
      if (packageIds.length === 0) throw new Error("Escolha pelo menos um pacote.");
      const justification = requiredReason(values.justification, `Justifique o pedido (mínimo ${WAIVER_JUSTIFICATION_MIN} caracteres).`, WAIVER_JUSTIFICATION_MIN);
      if (justification.error) throw new Error(justification.error);
      try {
        onDone(await billingWrite<WeightWaiverResult>(weightRequestWaiverPath(view.orderId), "POST", { packageIds, justification: justification.value }));
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível pedir a dispensa."));
      }
    },
  };
}

/** As Finanças autorizam (pacotes dispensados, nunca mais cobrados) ou rejeitam (continuam por cobrar), sempre com nota. */
function decideWaiverDialog(waiver: WeightWaiverView, authorize: boolean, exceptional: boolean, onDone: () => void): ActionRequest {
  return {
    title: authorize ? "Autorizar a dispensa de pagamento" : "Rejeitar a dispensa de pagamento",
    message: [
      authorize
        ? `Os pacotes ${packages(waiver.packageNos)} (${money(waiver.totalAmountMzn)}) ficam dispensados: nunca mais são cobrados e deixam de contar para a taxa mínima.`
        : `Os pacotes ${packages(waiver.packageNos)} continuam por cobrar.`,
      "Quem pediu a dispensa não a pode decidir.",
      exceptional ? "Como SUPER_ADMIN, a nota serve de motivo da intervenção." : "",
    ]
      .filter(Boolean)
      .join(" "),
    confirmLabel: authorize ? "Autorizar dispensa" : "Rejeitar dispensa",
    danger: authorize,
    fields: [{ name: "note", label: authorize ? "Porque autoriza" : "Motivo da rejeição", kind: "textarea", required: true, hint: `Mínimo ${WAIVER_NOTE_MIN} caracteres. Fica na auditoria.` }],
    submit: async (values) => {
      const note = requiredReason(values.note, `Escreva a nota da decisão (mínimo ${WAIVER_NOTE_MIN} caracteres).`, WAIVER_NOTE_MIN);
      if (note.error) throw new Error(note.error);
      try {
        await billingWrite((authorize ? weightAuthorizeWaiverPath : weightRejectWaiverPath)(waiver.id), "POST", { note: note.value });
        onDone();
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível guardar a decisão."));
      }
    },
  };
}

// ───────────────────────────── fase 3.5: correcções depois do pagamento e diferenças ─────────────────────────────

/**
 * As Finanças aprovam (o pacote passa ao novo peso; a cobrança paga fica como foi paga e, se a diferença da encomenda
 * mudar, abre-se uma revisão) ou rejeitam (o pacote fica com o peso pago) a correcção de um pacote já pago.
 */
function reviewCorrectionDialog(correction: WeightCorrectionView, approve: boolean, exceptional: boolean, onDone: () => void): ActionRequest {
  const min = approve ? interventionMin(exceptional) : interventionMin(exceptional, CORRECTION_REJECT_MIN);
  const label = approve ? (exceptional ? "Motivo da intervenção" : "Nota (opcional)") : "Motivo da rejeição";
  return {
    title: approve ? "Aprovar a correcção de peso" : "Rejeitar a correcção de peso",
    message: [
      `Pacote ${correction.packageNo !== null ? `#${correction.packageNo}` : "--"}: ${formatKg(correction.oldWeightKg)} → ${formatKg(correction.newWeightKg)} (diferença do pacote ${money(correction.differenceMzn)}).`,
      approve
        ? "O pacote passa ao novo peso. O que já foi pago não muda: se a diferença da encomenda mudar, abre-se uma revisão para as Finanças decidirem."
        : "O pacote fica com o peso que foi pago.",
      "Quem pediu a correcção não a pode tratar.",
      exceptional ? "Como SUPER_ADMIN, indique o motivo da intervenção." : "",
    ]
      .filter(Boolean)
      .join(" "),
    confirmLabel: approve ? "Aprovar correcção" : "Rejeitar correcção",
    danger: !approve,
    fields: [
      {
        name: "note",
        label,
        kind: "textarea",
        required: min > 0,
        maxLength: 1000,
        hint: min > 0 ? `Mínimo ${min} caracteres. Fica na auditoria.` : "Fica na auditoria.",
      },
    ],
    submit: async (values) => {
      let note: string | undefined;
      if (min > 0) {
        const checked = requiredReason(values.note, approve ? `Indique o motivo da intervenção (mínimo ${min} caracteres).` : `Indique o motivo da rejeição (mínimo ${min} caracteres).`, min);
        if (checked.error) throw new Error(checked.error);
        note = checked.value;
      } else {
        note = String(values.note ?? "").trim() || undefined;
      }
      try {
        await billingWrite((approve ? weightApproveCorrectionPath : weightRejectCorrectionPath)(correction.id), "POST", note ? { note } : {});
        onDone();
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível guardar a decisão sobre a correcção."));
      }
    },
  };
}

/**
 * As Finanças decidem a diferença: cobrar ou devolver ao cliente (fica por executar), ou a ShopeeMz assume. Só as
 * escolhas válidas para o sentido da diferença; quem a causou não decide.
 */
function decideSettlementDialog(
  review: WeightReviewView,
  exceptional: boolean,
  orderCancelled: boolean,
  onDone: (decision: SettlementDecision) => void,
): ActionRequest {
  const choices = settlementChoices(review.differenceMzn, orderCancelled);
  const direction = signedDifference(review.differenceMzn);
  return {
    title: "Decidir a diferença",
    message: [
      `Diferença de ${money(review.differenceMzn)}${direction === "positive" ? ": o cliente pagou a menos" : direction === "negative" ? ": o cliente pagou a mais" : ""}.`,
      "Nada é cobrado nem devolvido agora: depois de decidir, o reembolso ou a cobrança adicional criam-se com um botão à parte.",
      "Quem causou a diferença não a pode decidir.",
      exceptional ? "Como SUPER_ADMIN, a justificação serve de motivo da intervenção." : "",
    ]
      .filter(Boolean)
      .join(" "),
    confirmLabel: "Guardar decisão",
    fields: [
      { name: "decision", label: "Decisão", kind: "select", required: true, options: choices.map((value) => ({ value, label: SETTLEMENT_CHOICE_LABELS[value] })) },
      { name: "note", label: "Justificação", kind: "textarea", required: true, maxLength: 1000, hint: `Mínimo ${SETTLEMENT_NOTE_MIN} caracteres. Fica na auditoria.` },
    ],
    submit: async (values) => {
      const decision = choices.find((value) => value === values.decision);
      if (!decision) throw new Error("Escolha a decisão.");
      const note = requiredReason(values.note, `Justifique a decisão (mínimo ${SETTLEMENT_NOTE_MIN} caracteres).`, SETTLEMENT_NOTE_MIN);
      if (note.error) throw new Error(note.error);
      try {
        await billingWrite(weightSettlementDecisionPath(review.id), "POST", { decision, note: note.value });
        onDone(decision);
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível guardar a decisão."));
      }
    },
  };
}

/**
 * Fase 3.8: executar uma diferença decidida, uma só vez — criar o reembolso (aprovado depois por OUTRA pessoa das
 * Finanças, na ficha financeira) ou a cobrança adicional (bloqueia o levantamento e a entrega até ser paga).
 */
function executeSettlementDialog(review: WeightReviewView, exceptional: boolean, onDone: (result: WeightExecutionResult) => void): ActionRequest {
  const refund = review.decision === "REFUND";
  const amount = money(String(Math.abs(Number(review.differenceMzn ?? 0)).toFixed(2)));
  const min = interventionMin(exceptional);
  return {
    title: refund ? "Criar o reembolso" : "Criar a cobrança adicional",
    message: [
      refund
        ? `Vai pedir o reembolso de ${amount} ao cliente. Só se devolve o que já entrou e foi reconciliado.`
        : `Vai criar uma cobrança de ${amount} ao cliente (diferença de peso).`,
      refund
        ? "Depois, outra pessoa das Finanças aprova na ficha financeira (sem auto-aprovação) e o cliente confirma para onde quer receber."
        : "Enquanto não estiver paga, os pacotes que estão no armazém não são levantados nem entregues.",
      refund
        ? "Se o reembolso for rejeitado ou anulado, a diferença volta a «por decidir»."
        : "Se a cobrança for cancelada, a diferença volta a «por decidir».",
      exceptional ? "Como SUPER_ADMIN, indique o motivo da intervenção." : "",
    ]
      .filter(Boolean)
      .join(" "),
    confirmLabel: refund ? "Criar reembolso" : "Criar cobrança adicional",
    fields: [
      {
        name: "note",
        label: exceptional ? "Motivo da intervenção" : "Nota (opcional)",
        kind: "textarea",
        required: min > 0,
        maxLength: 1000,
        hint: min > 0 ? `Mínimo ${min} caracteres. Fica na auditoria.` : "Fica na auditoria.",
      },
    ],
    submit: async (values) => {
      let note: string | undefined;
      if (min > 0) {
        const checked = requiredReason(values.note, `Indique o motivo da intervenção (mínimo ${min} caracteres).`, min);
        if (checked.error) throw new Error(checked.error);
        note = checked.value;
      } else {
        note = String(values.note ?? "").trim() || undefined;
      }
      try {
        const path = (refund ? weightSettlementRefundPath : weightSettlementExtraChargePath)(review.id);
        const result = await billingWrite<WeightExecutionResult>(path, "POST", note ? { note } : {});
        onDone(result);
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, refund ? "Não foi possível criar o reembolso." : "Não foi possível criar a cobrança adicional."));
      }
    },
  };
}

/**
 * Fase 3.12 (decisão C): encomenda cancelada com peso já pago. As Finanças escolhem quanto devolver, total ou parcial;
 * aprova outra pessoa das Finanças na ficha financeira.
 */
function cancellationRefundDialog(view: OrderView, exceptional: boolean, onDone: (result: WeightCancellationRefundResult) => void): ActionRequest {
  const available = view.cancellationRefund?.availableMzn ?? null;
  return {
    title: "Pedir a devolução do peso",
    message: [
      `A encomenda foi cancelada e ainda se podem devolver até ${money(available)} do peso já pago. Pode devolver tudo ou só uma parte.`,
      "A partir deste pedido nenhum pacote da encomenda é entregue, mesmo que a devolução seja parcial.",
      "Depois, outra pessoa das Finanças aprova na ficha financeira (sem auto-aprovação) e o cliente confirma para onde quer receber.",
      exceptional ? "Como SUPER_ADMIN, o motivo fica registado como intervenção excepcional." : "",
    ]
      .filter(Boolean)
      .join(" "),
    confirmLabel: "Pedir devolução",
    fields: [
      { name: "amount", label: "Valor a devolver (MZN)", kind: "text", required: true, maxLength: 20, hint: `No máximo ${money(available)}.` },
      { name: "reason", label: "Motivo", kind: "textarea", required: true, maxLength: 1000, hint: `Mínimo ${CANCELLATION_REFUND_REASON_MIN} caracteres. Fica na auditoria.` },
    ],
    submit: async (values) => {
      const parsed = parseRefundAmount(values.amount ?? "", available);
      if ("error" in parsed) throw new Error(parsed.error);
      const reason = requiredReason(values.reason, `Indique o motivo (mínimo ${CANCELLATION_REFUND_REASON_MIN} caracteres).`, CANCELLATION_REFUND_REASON_MIN);
      if (reason.error) throw new Error(reason.error);
      try {
        onDone(
          await billingWrite<WeightCancellationRefundResult>(weightCancellationRefundPath(view.orderId), "POST", {
            amountMzn: parsed.amount,
            reason: reason.value,
          }),
        );
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível pedir a devolução."));
      }
    },
  };
}

// ───────────────────────────── fase 3.7: levantamento no balcão e código novo ─────────────────────────────

/**
 * Entrega no balcão: pacotes prontos (pagos ou dispensados), nome e código de quem levanta; se não for o cliente, também
 * o nº do documento. O backend confere o código e volta a verificar tudo.
 */
export function pickupDialog(view: OrderView, onDone: (result: WeightPickupResult) => void, known?: { code: string; name: string }): ActionRequest {
  return {
    title: "Entregar pacotes no balcão",
    message: known
      ? "Confira o nome e entregue. Se quem levanta não for o cliente, registe também o número do documento (BI ou outro)."
      : "Escolha os pacotes que saem agora. Peça o código de levantamento ao cliente e confira o nome. Se quem levanta não for o cliente, registe também o número do documento (BI ou outro).",
    confirmLabel: "Entregar pacotes",
    fields: [
      ...pickablePackages(view).map((pkg) => ({
        name: `pkg_${pkg.id}`,
        kind: "checkbox" as const,
        initial: "true",
        label: [`Pacote #${pkg.packageNo}`, pkg.weightKg !== null ? formatKg(pkg.weightKg) : null, pkg.billingStatus === "PAYMENT_WAIVED" ? "dispensado" : "pago"]
          .filter(Boolean)
          .join(" · "),
      })),
      { name: "recipient", label: "Nome de quem levanta", kind: "text" as const, required: true, maxLength: 160, initial: known?.name },
      { name: "code", label: "Código de levantamento", kind: "text" as const, required: true, maxLength: 12, initial: known?.code, hint: "O cliente tem o código na sua conta (8 letras e algarismos)." },
      { name: "notCustomer", label: "Quem levanta não é o cliente", kind: "checkbox" as const },
      {
        name: "document",
        label: "Número do documento (BI ou outro)",
        kind: "text" as const,
        required: true,
        maxLength: 40,
        hint: "Só se guardam letras e algarismos; na página aparece apenas o fim do número.",
        when: (values: Record<string, string>) => values.notCustomer === "true",
      },
    ],
    submit: async (values) => {
      const request = pickupRequest(values);
      if ("error" in request) throw new Error(request.error);
      try {
        onDone(await billingWrite<WeightPickupResult>(weightPickupPath(view.orderId), "POST", request.body));
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível registar o levantamento."));
      }
    },
  };
}

/** Apoio ao Cliente: código novo a pedido do cliente. O antigo deixa de valer; o código novo só aparece ao cliente. */
function regenerateCodeDialog(view: OrderView, onDone: () => void): ActionRequest {
  return {
    title: "Gerar código de levantamento novo",
    message:
      "Use só a pedido do cliente (por exemplo, perdeu o código ou acha que outra pessoa o viu). O código actual deixa de funcionar de imediato. O novo código aparece apenas na conta do cliente; a equipa não o vê.",
    confirmLabel: "Gerar código novo",
    danger: true,
    fields: [
      { name: "reason", label: "Motivo", kind: "textarea" as const, required: true, maxLength: 300, hint: `Mínimo ${REGENERATE_REASON_MIN} caracteres. Fica no histórico da encomenda.` },
    ],
    submit: async (values) => {
      const reason = requiredReason(values.reason, `Indique o motivo (mínimo ${REGENERATE_REASON_MIN} caracteres).`, REGENERATE_REASON_MIN);
      if (reason.error) throw new Error(reason.error);
      try {
        await billingWrite<WeightPickupCodeRegenerated>(weightRegeneratePickupCodePath(view.orderId), "POST", { reason: reason.value });
        onDone();
      } catch (failure) {
        throw new Error(weightWriteErrorMessage(failure, "Não foi possível gerar o código novo."));
      }
    },
  };
}

/** Acções da página (abrem o diálogo; o resultado aparece numa mensagem e a vista volta a ser consultada). */
type Actions = {
  receive: () => void;
  correct: (pkg: WeightPackageView) => void;
  voidPackage: (pkg: WeightPackageView) => void;
  declareAll: () => void;
  finish: () => void;
  reopen: () => void;
  minimum: (remove: boolean) => void;
  createCharge: () => void;
  requestCharge: () => void;
  cancelCharge: (charge: WeightChargeView) => void;
  requestCancel: (charge: WeightChargeView) => void;
  decide: (request: WeightRequestView, approve: boolean) => void;
  confirmTransfer: (payment: WeightPaymentView) => void;
  rejectTransfer: (payment: WeightPaymentView) => void;
  voidPayment: (payment: WeightPaymentView) => void;
  counterPayment: (charge: WeightChargeView) => void;
  courierPayment: (due: WeightDueChargeView) => void;
  resolveShortfall: (shortfall: WeightShortfallView) => void;
  requestWaiver: () => void;
  decideWaiver: (waiver: WeightWaiverView, authorize: boolean) => void;
  reviewCorrection: (correction: WeightCorrectionView, approve: boolean) => void;
  decideSettlement: (review: WeightReviewView) => void;
  executeSettlement: (review: WeightReviewView) => void;
  refundCancelled: () => void;
  handOver: () => void;
  regenerateCode: () => void;
  /** Email de quem está ligado: esconde a decisão a quem pediu (o backend recusa sempre). */
  me: string | null;
};

/** Detalhe da cobrança por peso de uma encomenda. Cada secção só aparece se o backend a enviou. */
export function WeightOrderView({ orderId }: { orderId: string }) {
  const { profile } = useAdminAuth();
  const { data, error, loading, reload } = useWeightResource<OrderView>(weightOrderPath(orderId));
  const canSeeModule = hasPermission(profile, "weightBilling");
  const [dialog, setDialog] = useState<ActionRequest | null>(null);
  const [notice, setNoticeState] = useState<{ text: string; failed: boolean } | null>(null);

  function setNotice(text: string, failed = false) {
    setNoticeState(text ? { text, failed } : null);
  }

  function open(request: ActionRequest) {
    setNotice("");
    setDialog(request);
  }

  function actionsFor(view: OrderView): Actions {
    return {
      receive: () => open(receivePackageRequest(view, (result) => setNotice(`Pacote #${result.packageNo} registado.`))),
      correct: (pkg) =>
        open(
          correctWeightRequest(pkg, (result) =>
            setNotice(
              result.applied
                ? `Peso do pacote #${pkg.packageNo} corrigido.`
                : `Correcção do pacote #${pkg.packageNo} enviada às Finanças para aprovação.`,
            ),
          ),
        ),
      voidPackage: (pkg) => open(voidPackageRequest(pkg, () => setNotice(`Pacote #${pkg.packageNo} anulado.`))),
      declareAll: () => open(declareAllRequest(view, () => setNotice("Recepção encerrada: chegaram todos os pacotes."))),
      finish: () => open(finishWeighingRequest(view, setNotice)),
      reopen: () => open(reopenReceptionRequest(view, () => setNotice("Recepção reaberta."))),
      minimum: (remove) =>
        open(
          minimumRequest(view, Boolean(allowedOperation(view, "SET_MINIMUM")?.exceptional), remove, () =>
            setNotice(remove ? "Taxa mínima retirada." : "Taxa mínima guardada."),
          ),
        ),
      createCharge: () =>
        open(newChargeRequest(view, false, Boolean(allowedOperation(view, "MANAGE_CHARGES")?.exceptional), setNotice)),
      requestCharge: () => open(newChargeRequest(view, true, false, setNotice)),
      cancelCharge: (charge) =>
        open(
          cancelChargeRequest(charge, Boolean(allowedOperation(view, "MANAGE_CHARGES")?.exceptional), () =>
            setNotice(`Cobrança ${charge.chargeNo} cancelada.`),
          ),
        ),
      requestCancel: (charge) => open(requestCancelRequest(charge, setNotice)),
      decide: (request, approve) =>
        open(
          decideRequestDialog(request, approve, () =>
            setNotice(approve ? "Pedido aprovado: cobrança cancelada." : "Pedido recusado: a cobrança mantém-se."),
          ),
        ),
      confirmTransfer: (payment) =>
        open(
          confirmTransferDialog(payment, Boolean(allowedOperation(view, "REVIEW_TRANSFER")?.exceptional), () =>
            setNotice("Pagamento confirmado: a cobrança está paga e o recebimento fica por reconciliar."),
          ),
        ),
      rejectTransfer: (payment) =>
        open(
          rejectTransferDialog(payment, Boolean(allowedOperation(view, "REVIEW_TRANSFER")?.exceptional), () =>
            setNotice("Comprovativo rejeitado: a cobrança volta a estar por pagar."),
          ),
        ),
      voidPayment: (payment) =>
        open(
          voidPaymentDialog(payment, Boolean(allowedOperation(view, "VOID_WEIGHT_PAYMENT")?.exceptional), () =>
            setNotice("Pagamento anulado: a cobrança volta a estar por pagar."),
          ),
        ),
      counterPayment: (charge) =>
        open(
          counterPaymentDialog(charge, Boolean(allowedOperation(view, "RECORD_COUNTER_PAYMENT")?.exceptional), () =>
            setNotice(`Pagamento ao balcão registado: cobrança ${charge.chargeNo} paga.`),
          ),
        ),
      courierPayment: (due) =>
        open(courierPaymentDialog(due, () => setNotice(`Dinheiro registado: cobrança ${due.chargeNo} paga, dinheiro em mão do estafeta.`))),
      resolveShortfall: (shortfall) => open(resolveShortfallDialog(shortfall, () => setNotice("Falta do estafeta resolvida."))),
      requestWaiver: () =>
        open(
          requestWaiverDialog(view, (result) =>
            setNotice(`Dispensa pedida (${result.packageCount} pacote(s), ${money(result.totalAmountMzn)}): fica à espera das Finanças.`),
          ),
        ),
      decideWaiver: (waiver, authorize) =>
        open(
          decideWaiverDialog(waiver, authorize, Boolean(allowedOperation(view, "AUTHORIZE_PAYMENT_WAIVER")?.exceptional), () =>
            setNotice(authorize ? "Dispensa autorizada: os pacotes não voltam a ser cobrados." : "Dispensa rejeitada: os pacotes continuam por cobrar."),
          ),
        ),
      reviewCorrection: (correction, approve) =>
        open(
          reviewCorrectionDialog(correction, approve, Boolean(allowedOperation(view, "REVIEW_WEIGHT_CORRECTION")?.exceptional), () =>
            setNotice(
              approve
                ? `Correcção do pacote #${correction.packageNo ?? "--"} aprovada. Se a diferença da encomenda mudou, a revisão aparece em «Finanças».`
                : `Correcção do pacote #${correction.packageNo ?? "--"} rejeitada: o pacote fica com o peso pago.`,
            ),
          ),
        ),
      decideSettlement: (review) =>
        open(
          decideSettlementDialog(review, Boolean(allowedOperation(view, "DECIDE_SETTLEMENT")?.exceptional), Boolean(view.orderCancelled), (decision) =>
            setNotice(
              decision === "ABSORB"
                ? "Diferença decidida: a ShopeeMz assume."
                : `Diferença decidida: ${decision === "REFUND" ? "devolver ao cliente" : "cobrar ao cliente"}. Falta criar o ${decision === "REFUND" ? "reembolso" : "cobrança adicional"} (botão na revisão).`,
            ),
          ),
        ),
      executeSettlement: (review) =>
        open(
          executeSettlementDialog(review, settlementExecutionActions(view).exceptional, (result) =>
            setNotice(
              result?.kind === "REFUND"
                ? `Reembolso n.º ${result.number ?? "--"} criado (por aprovar). A aprovação e o pagamento fazem-se na ficha financeira.`
                : `Cobrança adicional n.º ${result?.number ?? "--"} criada: os pacotes no armazém só saem depois de paga.`,
            ),
          ),
        ),
      refundCancelled: () =>
        open(
          cancellationRefundDialog(view, cancellationRefundActions(view).exceptional, (result) =>
            setNotice(`Reembolso n.º ${result.refundNo} pedido (por aprovar). A aprovação e o pagamento fazem-se na ficha financeira.`),
          ),
        ),
      handOver: () =>
        open(
          pickupDialog(view, (result) =>
            setNotice(
              `${result.packageCount} pacote(s) entregue(s) no balcão.${result.exceptional ? " Inclui pacotes dispensados de pagamento (fica registado)." : ""}`,
            ),
          ),
        ),
      regenerateCode: () =>
        open(regenerateCodeDialog(view, () => setNotice("Código novo gerado: o anterior deixou de valer. O cliente vê o novo código na sua conta."))),
      me: profile?.email ?? null,
    };
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {canSeeModule ? <WeightBackLink /> : null}
          <h1 className="mt-1 font-[family-name:var(--font-sora)] text-2xl font-semibold text-[var(--color-text-primary)]">
            Cobrança por peso {data?.orderCode ? `· ${data.orderCode}` : `· encomenda ${orderId}`}
          </h1>
        </div>
      </header>

      <AdminFeedbackDock
        feedback={notice ? { tone: notice.failed ? "error" : "success", message: notice.text } : null}
        onClose={() => setNotice("")}
      />
      {loading && !data ? <WeightLoading message="A obter a cobrança por peso desta encomenda." /> : null}
      {error && !data ? <WeightLoadError error={error} onRetry={reload} deniedMessage={DENIED} /> : null}
      {data ? <Body view={data} actions={actionsFor(data)} onChanged={reload} /> : null}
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

/** Pode registar pacotes: o backend diz que o cargo executa RECEIVE_PACKAGE e a recepção não está encerrada. */
function canReceivePackage(view: OrderView) {
  return view.allPackagesReceivedAt === null && (view.allowedOperations ?? []).some((op) => op.operation === "RECEIVE_PACKAGE");
}

/**
 * Primeiro o que é preciso agora; o resto fica em «Outras opções», fechado. Uma secção só sobe para fora quando tem
 * alguma coisa para mostrar ou para decidir, por isso nenhum pedido pendente fica escondido.
 */
function Body({ view, actions, onChanged }: { view: OrderView; actions: Actions; onChanged: () => void }) {
  const steps = handoverSteps(view);
  const guided = steps.length > 0;
  const weighing = steps.find((step) => step.key === "weigh")?.state === "todo";
  const charge = chargeActions(view);
  const inOffice = view.delivery?.orderStatus === "ARRIVED";
  const finance = view.finance;
  const financePending = Boolean(finance)
    && (finance!.reviews.length > 0 || finance!.corrections.length > 0 || (finance!.courierShortfalls ?? []).length > 0);
  const pickup = pickupActions(view);

  const sections: Array<{ key: string; main: boolean; node: ReactNode }> = [
    { key: "cash", main: true, node: <CourierCashSection view={view} actions={actions} /> },
    ...(view.charges
      ? [{ key: "charges", main: view.charges.length > 0 || (!guided && (charge.create || charge.request)), node: <div id="cobrancas" className="scroll-mt-28"><ChargesSection view={view} actions={actions} /></div> }]
      : []),
    ...(view.payments && view.payments.length > 0 ? [{ key: "payments", main: true, node: <PaymentsSection view={view} actions={actions} /> }] : []),
    ...(view.pickups ? [{ key: "pickups", main: view.pickups.length > 0 || pickup.handOver || Boolean(view.pickupBlockedByRefund), node: <PickupsSection view={view} actions={actions} /> }] : []),
    ...(view.requests && view.requests.length > 0
      ? [{ key: "requests", main: view.requests.some((request) => request.status === "PENDING_FINANCE"), node: <RequestsSection view={view} actions={actions} /> }]
      : []),
    ...(view.waivers ? [{ key: "waivers", main: view.waivers.some((waiver) => waiver.status === "PENDING"), node: <WaiversSection view={view} actions={actions} /> }] : []),
    ...(view.delivery ? [{ key: "delivery", main: !inOffice, node: <DeliverySection view={view} /> }] : []),
    ...(view.minimum ? [{ key: "minimum", main: false, node: <MinimumSection view={view} actions={actions} /> }] : []),
    ...(finance ? [{ key: "finance", main: financePending, node: <FinanceSection view={view} actions={actions} /> }] : []),
    { key: "operations", main: false, node: <OperationsSection view={view} /> },
  ];

  return (
    <>
      {view.orderCancelled ? (
        <AdminBanner message="Encomenda cancelada: as cobranças por pagar foram canceladas e já não se aceitam cobranças, dispensas nem pagamentos do peso." />
      ) : null}
      {guided ? null : (
        <Section title="Resumo">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Fact label="Encomenda">{text(view.orderCode ?? view.orderId)}</Fact>
            {view.packageCount !== null ? <Fact label="Pacotes">{view.packageCount}</Fact> : null}
            {view.packageCount !== null ? (
              <Fact label="Recepção">
                {view.allPackagesReceivedAt ? `Encerrada em ${dateTime(view.allPackagesReceivedAt)}` : "Aberta"}
              </Fact>
            ) : null}
            {view.packagesAwaitingPickup !== null ? <Fact label="Por levantar">{view.packagesAwaitingPickup}</Fact> : null}
            {view.totalWeightKg !== null ? <Fact label="Peso total">{formatKg(view.totalWeightKg)}</Fact> : null}
            {view.amountDueOnDelivery !== null ? <Fact label="A receber na entrega">{money(view.amountDueOnDelivery)}</Fact> : null}
          </div>
        </Section>
      )}

      <WeightHandoverPanel
        view={view}
        onChanged={onChanged}
        weighing={{
          receive: canReceivePackage(view) ? actions.receive : undefined,
          finish: receptionActions(view).complete ? actions.finish : undefined,
          charge: charge.create ? actions.createCharge : undefined,
        }}
      />
      {view.cancellationRefund ? <CancellationRefundSection view={view} actions={actions} /> : null}
      {view.packages ? <div id="pacotes" className="scroll-mt-28"><PackagesSection view={view} actions={actions} guided={weighing} /></div> : null}
      {sections.filter((section) => section.main).map((section) => <Fragment key={section.key}>{section.node}</Fragment>)}
      <details className="group">
        <summary className="admin-card flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 sm:px-6 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-[var(--color-text-primary)]">Outras opções</span>
            <span className="block text-sm text-[var(--color-text-secondary)]">Taxa mínima, dispensas, código de levantamento e contas internas. Só para casos especiais.</span>
          </span>
          <span aria-hidden="true" className="text-lg text-[var(--color-text-secondary)] transition-transform group-open:rotate-180">⌄</span>
        </summary>
        <div className="mt-4 space-y-6">
          {sections.filter((section) => !section.main).map((section) => <Fragment key={section.key}>{section.node}</Fragment>)}
        </div>
      </details>
    </>
  );
}

/** Fase 3.12: peso já pago numa encomenda cancelada. Nada se devolve sozinho: as Finanças decidem quanto. */
function CancellationRefundSection({ view, actions }: { view: OrderView; actions: Actions }) {
  const refund = view.cancellationRefund!;
  const allowed = cancellationRefundActions(view);
  return (
    <Section
      title="Devolução do peso (encomenda cancelada)"
      description="As Finanças decidem quanto devolver, tudo ou uma parte. Aprova outra pessoa das Finanças."
      action={
        allowed.request ? (
          <button type="button" className={`${primaryButton} min-h-11 px-4 text-sm`} onClick={actions.refundCancelled}>
            Pedir devolução
          </button>
        ) : null
      }
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Fact label="Peso pago e reconciliado">{money(refund.receivedMzn)}</Fact>
        <Fact label="Ainda se pode devolver">{money(refund.availableMzn)}</Fact>
        <Fact label="Recibos por reconciliar">{refund.pendingReceipts}</Fact>
      </div>
      {refund.pendingReceipts > 0 ? (
        <p className="mt-3 text-sm text-[var(--color-text-secondary)]">
          Só se devolve dinheiro reconciliado: reconcilie primeiro os recibos que faltam, na ficha financeira.
        </p>
      ) : null}
      {refund.refunds.length > 0 ? (
        <ul className="mt-4 space-y-2 text-sm">
          {refund.refunds.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--color-border)] px-3 py-2">
              <span>Reembolso n.º {item.number ?? "--"} · {money(item.amountMzn)}</span>
              <WeightPill group="refund" code={item.status} />
              <span className="text-[var(--color-text-secondary)]">
                {text(item.createdBy)} · {dateTime(item.createdAt)}
              </span>
              {item.active && item.status !== "PAID" ? (
                <Link className="text-[var(--color-primary)] underline" href={`/admin/finance/orders/${view.orderId}`}>
                  Aprovar e pagar na ficha financeira
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </Section>
  );
}

function OperationsSection({ view }: { view: OrderView }) {
  const operations = view.allowedOperations ?? [];
  return (
    <Section
      title="Permissões do seu cargo"
      description="Só para consulta: os botões aparecem quando a operação é possível."
    >
      {operations.length === 0 ? (
        <EmptyNote>O seu cargo só consulta esta encomenda.</EmptyNote>
      ) : (
        <>
          <ul className="grid gap-2 sm:grid-cols-2">
            {operations.map((operation) => (
              <li
                key={operation.operation}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--color-border)] px-3 py-2 text-sm"
              >
                <span className="text-[var(--color-text-primary)]">{operationLabel(operation)}</span>
                {operation.exceptional ? <StatusPill status={null} label="Intervenção excepcional" tone="warning" /> : null}
              </li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}

function DeliverySection({ view }: { view: OrderView }) {
  const delivery = view.delivery!;
  return (
    <Section title="Entrega">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {delivery.orderStatus !== null ? <Fact label="Estado da encomenda">{humanizeOrderStatus(delivery.orderStatus)}</Fact> : null}
        {delivery.assignedDriverName !== null ? <Fact label="Estafeta">{text(delivery.assignedDriverName)}</Fact> : null}
        {delivery.recipientName !== null ? <Fact label="Destinatário">{text(delivery.recipientName)}</Fact> : null}
        {delivery.phone !== null ? <Fact label="Telefone">{text(delivery.phone)}</Fact> : null}
        {delivery.address !== null ? <Fact label="Morada">{text(delivery.address)}</Fact> : null}
      </div>
    </Section>
  );
}

/** guided: os botões de registar e de fechar já estão no cartão «A seguir», por isso não se repetem aqui. */
function PackagesSection({ view, actions, guided }: { view: OrderView; actions: Actions; guided: boolean }) {
  const list = view.packages!;
  const canReceive = !guided && canReceivePackage(view);
  const reception = { ...receptionActions(view), ...(guided ? { complete: false } : null) };
  const headerActions = canReceive || reception.complete || reception.reopen;
  return (
    <Section
      title="Pacotes"
      action={
        headerActions ? (
          <div className="flex flex-wrap gap-2">
            {canReceive ? (
              <button type="button" className={`${primaryButton} min-h-11 px-4 text-sm`} onClick={actions.receive}>
                Registar próximo pacote
              </button>
            ) : null}
            {reception.complete ? (
              <button type="button" className={`${smallButton} min-h-11 px-4 text-sm`} onClick={actions.declareAll}>
                Chegaram todos os pacotes
              </button>
            ) : null}
            {reception.reopen ? (
              <button type="button" className={`${smallButton} min-h-11 px-4 text-sm`} onClick={actions.reopen}>
                Reabrir recepção
              </button>
            ) : null}
          </div>
        ) : null
      }
    >
      {view.allPackagesReceivedAt ? (
        <p className="mb-3 rounded-2xl bg-[var(--color-background-tertiary)] px-4 py-3 text-sm text-[var(--color-text-secondary)]">
          Recepção encerrada em {dateTime(view.allPackagesReceivedAt)}: não se registam mais pacotes nesta encomenda.
        </p>
      ) : null}
      {list.length === 0 ? (
        <EmptyNote>Ainda não há pacotes registados nesta encomenda.</EmptyNote>
      ) : (
        <div className="space-y-3">
          {list.map((pkg) => (
            <article key={pkg.id} className="rounded-2xl border border-[var(--color-border)] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-[var(--color-text-primary)]">Pacote #{pkg.packageNo}</p>
                {pkg.physicalStatus === "VOIDED" ? <WeightPill group="physical" code={pkg.physicalStatus} /> : null}
                {pkg.billingStatus ? <WeightPill group="billing" code={pkg.billingStatus} /> : null}
                {pkg.pickupStatus === "PICKED_UP" ? <WeightPill group="pickup" code={pkg.pickupStatus} /> : null}
                {pkg.readyForPickup ? <StatusPill status={null} label="Pronto a levantar" tone="success" /> : null}
                {pkg.correctionPending ? <StatusPill status={null} label="Correcção pendente" tone="warning" /> : null}
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {pkg.weightKg !== null ? <Fact label="Peso">{formatKg(pkg.weightKg)}</Fact> : null}
                {pkg.ratePerKg !== null ? <Fact label="Tarifa">{money(pkg.ratePerKg)} / kg</Fact> : null}
                {pkg.amountMzn !== null ? <Fact label="Valor">{money(pkg.amountMzn)}</Fact> : null}
                {pkg.receivedAt !== null ? <Fact label="Recebido em">{dateTime(pkg.receivedAt)}</Fact> : null}
                {pkg.receivedBy !== null && pkg.receivedBy !== undefined ? <Fact label="Recebido por">{text(pkg.receivedBy)}</Fact> : null}
                {pkg.trackingCode !== null ? <Fact label="Seguimento">{text(pkg.trackingCode)}</Fact> : null}
                {pkg.carrier !== null ? <Fact label="Transportadora">{text(pkg.carrier)}</Fact> : null}
              </div>
              {pkg.photos ? (
                <div className="mt-3 flex flex-wrap items-start gap-2">
                  <WeightFileButton target={{ kind: "scale", packageId: pkg.id }} label="Fotografia da balança" />
                  {(pkg.photos.length > 1 ? pkg.photos : []).map((photo) => (
                    <WeightFileButton
                      key={photo.id}
                      target={{ kind: "photo", photoId: photo.id }}
                      label={`${weightStatus("photo", photo.kind).label} · ${dateTime(photo.uploadedAt)}`}
                    />
                  ))}
                </div>
              ) : null}
              <PackageButtons view={view} pkg={pkg} actions={actions} />
            </article>
          ))}
        </div>
      )}
    </Section>
  );
}

/** Corrigir e anular, só quando o cargo pode e o estado do pacote o permite (o backend volta a verificar). */
function PackageButtons({ view, pkg, actions }: { view: OrderView; pkg: WeightPackageView; actions: Actions }) {
  const allowed = packageActions(view, pkg);
  if (!allowed.correct && !allowed.void) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--color-border)] pt-3">
      {allowed.correct ? (
        <button type="button" className={`${smallButton} min-h-11 px-4`} onClick={() => actions.correct(pkg)}>
          Corrigir peso
        </button>
      ) : null}
      {allowed.void ? (
        <button
          type="button"
          className={`${smallButton} min-h-11 px-4 text-[var(--color-danger)]`}
          onClick={() => actions.voidPackage(pkg)}
        >
          Anular pacote
        </button>
      ) : null}
    </div>
  );
}

function MinimumSection({ view, actions }: { view: OrderView; actions: Actions }) {
  const minimum = view.minimum!;
  const operation = allowedOperation(view, "SET_MINIMUM");
  const isSet = minimum.minimumAmountMzn !== null && minimum.minimumAmountMzn !== undefined;
  return (
    <Section
      title="Taxa mínima"
      description={isSet ? undefined : "Esta encomenda não tem taxa mínima."}
      action={
        operation ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={`${primaryButton} min-h-11 px-4 text-sm`} onClick={() => actions.minimum(false)}>
              {isSet ? "Alterar taxa mínima" : "Definir taxa mínima"}
            </button>
            {isSet ? (
              <button type="button" className={`${smallButton} min-h-11 px-4 text-sm`} onClick={() => actions.minimum(true)}>
                Retirar
              </button>
            ) : null}
          </div>
        ) : null
      }
    >
      {isSet ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Fact label="Valor mínimo">{money(minimum.minimumAmountMzn)}</Fact>
          <Fact label="Peso de referência">{formatKg(minimum.referenceWeightKg)}</Fact>
          <Fact label="Acerto em falta">{money(minimum.topUpDueMzn)}</Fact>
        </div>
      ) : null}
      {operation?.exceptional ? (
        <p className="mt-3 text-xs text-[var(--color-text-secondary)]">
          A taxa mínima é uma operação das Finanças: como SUPER_ADMIN, terá de indicar o motivo da intervenção.
        </p>
      ) : null}
    </Section>
  );
}

function ChargesSection({ view, actions }: { view: OrderView; actions: Actions }) {
  const list = view.charges!;
  const allowed = chargeActions(view);
  return (
    <Section
      title="Cobranças"
      action={
        allowed.create || allowed.request ? (
          <div className="flex flex-wrap gap-2">
            {allowed.create ? (
              <button type="button" className={`${primaryButton} min-h-11 px-4 text-sm`} onClick={actions.createCharge}>
                Criar cobrança
              </button>
            ) : null}
            {allowed.request ? (
              <button type="button" className={`${smallButton} min-h-11 px-4 text-sm`} onClick={actions.requestCharge}>
                Registar pedido do cliente
              </button>
            ) : null}
          </div>
        ) : null
      }
    >
      {list.length === 0 ? (
        <EmptyNote>Ainda não há cobranças nesta encomenda.</EmptyNote>
      ) : (
        <div className="space-y-3">
          {list.map((charge) => (
            <article key={charge.id} className="rounded-2xl border border-[var(--color-border)] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-[var(--color-text-primary)]">Cobrança {charge.chargeNo}</p>
                <WeightPill group="charge" code={charge.status} />
                {charge.origin ? <WeightPill group="origin" code={charge.origin} /> : null}
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {charge.totalAmountMzn !== null ? <Fact label="Total">{money(charge.totalAmountMzn)}</Fact> : null}
                {charge.packagesAmountMzn !== null ? <Fact label="Pacotes">{money(charge.packagesAmountMzn)}</Fact> : null}
                {charge.minimumTopUpMzn !== null ? <Fact label="Acerto mínimo">{money(charge.minimumTopUpMzn)}</Fact> : null}
                <Fact label="Criada em">{dateTime(charge.createdAt)}</Fact>
                {charge.paidAt ? <Fact label="Paga em">{dateTime(charge.paidAt)}</Fact> : null}
                {charge.cancelledAt ? <Fact label="Cancelada em">{dateTime(charge.cancelledAt)}</Fact> : null}
                {charge.createdBy !== null ? <Fact label="Criada por">{text(charge.createdBy)}</Fact> : null}
                {charge.cancelledBy !== null ? <Fact label="Cancelada por">{text(charge.cancelledBy)}</Fact> : null}
                {charge.cancelReason !== null ? <Fact label="Motivo do cancelamento">{text(charge.cancelReason)}</Fact> : null}
              </div>
              {charge.items && charge.items.length > 0 ? (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[480px] text-left text-sm">
                    <thead className="text-xs uppercase text-[var(--color-text-secondary)]">
                      <tr>
                        <th className="py-1 pr-3">Linha</th>
                        <th className="py-1 pr-3">Pacote</th>
                        <th className="py-1 pr-3">Peso</th>
                        <th className="py-1 pr-3">Tarifa</th>
                        <th className="py-1 pr-3">Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {charge.items.map((item, index) => (
                        <tr key={index} className={item.active ? "" : "opacity-50 line-through"}>
                          <td className="py-1 pr-3">{weightStatus("item", item.type).label}</td>
                          <td className="py-1 pr-3">{item.packageNo !== null ? `#${item.packageNo}` : "--"}</td>
                          <td className="py-1 pr-3">{item.weightKg !== null ? formatKg(item.weightKg) : "--"}</td>
                          <td className="py-1 pr-3">{item.ratePerKg !== null ? money(item.ratePerKg) : "--"}</td>
                          <td className="py-1 pr-3">{money(item.amountMzn)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
              <ChargeButtons charge={charge} allowed={allowed} counter={canRecordCounterPayment(view, charge)} actions={actions} />
            </article>
          ))}
        </div>
      )}
    </Section>
  );
}

/** Cancelar (Finanças) e pedir o cancelamento ao balcão, só no estado certo (o backend volta a verificar). */
function ChargeButtons({
  charge,
  allowed,
  counter,
  actions,
}: {
  charge: WeightChargeView;
  allowed: ReturnType<typeof chargeActions>;
  counter: boolean;
  actions: Actions;
}) {
  const cancel = allowed.cancel(charge);
  const request = allowed.requestCancel(charge);
  if (!cancel && !request && !counter) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--color-border)] pt-3">
      {counter ? (
        <button type="button" className={`${primaryButton} min-h-11 px-4 text-sm`} onClick={() => actions.counterPayment(charge)}>
          Registar pagamento ao balcão
        </button>
      ) : null}
      {cancel ? (
        <button
          type="button"
          className={`${smallButton} min-h-11 px-4 text-[var(--color-danger)]`}
          onClick={() => actions.cancelCharge(charge)}
        >
          Cancelar cobrança
        </button>
      ) : null}
      {request ? (
        <button type="button" className={`${smallButton} min-h-11 px-4`} onClick={() => actions.requestCancel(charge)}>
          Pedido de cancelamento do cliente
        </button>
      ) : null}
    </div>
  );
}

/** Estafeta e gestor de entregas: cobranças a receber na porta (só aparece com o registo permitido e em entrega). */
function CourierCashSection({ view, actions }: { view: OrderView; actions: Actions }) {
  const due = courierDueCharges(view);
  if (due.length === 0) return null;
  return (
    <Section
      title="Receber na entrega"
      description="O pagamento normal é por transferência. Dinheiro vivo só como excepção, com o motivo, e sempre o valor exacto."
    >
      <ul className="space-y-2 text-sm">
        {due.map((charge) => (
          <li
            key={charge.chargeId}
            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--color-border)] px-3 py-2"
          >
            <span>
              Cobrança {charge.chargeNo} · <strong>{money(charge.totalAmountMzn)}</strong>
            </span>
            <button type="button" className={`${smallButton} min-h-11 px-4`} onClick={() => actions.courierPayment(charge)}>
              Registar dinheiro recebido
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function PaymentsSection({ view, actions }: { view: OrderView; actions: Actions }) {
  const list = view.payments!;
  return (
    <Section title="Pagamentos">
      {list.length === 0 ? (
        <EmptyNote>Sem pagamentos registados.</EmptyNote>
      ) : (
        <div className="space-y-3">
          {list.map((payment) => (
            <article key={payment.id} className="rounded-2xl border border-[var(--color-border)] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <WeightPill group="method" code={payment.method} />
                <WeightPill group="payment" code={payment.status} />
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Fact label="Enviado em">{dateTime(payment.submittedAt)}</Fact>
                {payment.expectedAmountMzn !== null ? <Fact label="Esperado">{money(payment.expectedAmountMzn)}</Fact> : null}
                {payment.declaredAmountMzn !== null ? <Fact label="Declarado">{money(payment.declaredAmountMzn)}</Fact> : null}
                {payment.receivedAmountMzn !== null ? <Fact label="Recebido">{money(payment.receivedAmountMzn)}</Fact> : null}
                {payment.transactionReference !== null ? <Fact label="Referência">{text(payment.transactionReference)}</Fact> : null}
                {payment.cashHolder !== null ? <Fact label="Dinheiro com">{text(payment.cashHolder)}</Fact> : null}
                {payment.reviewedBy !== null ? <Fact label="Revisto por">{text(payment.reviewedBy)}</Fact> : null}
                {payment.reviewedAt !== null ? <Fact label="Revisto em">{dateTime(payment.reviewedAt)}</Fact> : null}
                {payment.reviewNote !== null ? <Fact label="Nota">{text(payment.reviewNote)}</Fact> : null}
                {payment.receiptStatus ? (
                  <Fact label="Recebimento">
                    {weightStatus("receipt", payment.receiptStatus).label}
                    {payment.inCourierHandover ? " · em transferência do estafeta" : ""}
                  </Fact>
                ) : null}
                {payment.voidedBy ? <Fact label="Anulado por">{text(payment.voidedBy)}</Fact> : null}
                {payment.voidedAt ? <Fact label="Anulado em">{dateTime(payment.voidedAt)}</Fact> : null}
                {payment.voidReason ? <Fact label="Motivo da anulação">{text(payment.voidReason)}</Fact> : null}
              </div>
              {payment.proofFileAvailable ? (
                <div className="mt-3">
                  <WeightFileButton target={{ kind: "proof", paymentId: payment.id }} label="Ver comprovativo" />
                </div>
              ) : null}
              <PaymentButtons view={view} payment={payment} actions={actions} />
            </article>
          ))}
        </div>
      )}
    </Section>
  );
}

function PickupsSection({ view, actions }: { view: OrderView; actions: Actions }) {
  const list = view.pickups!;
  const allowed = pickupActions(view);
  return (
    <Section
      title="Levantamentos"
      description="No balcão: nome e código (e documento se não for o cliente). Ao domicílio: marcado quando o estafeta confirma a entrega."
      action={
        allowed.handOver || allowed.regenerate ? (
          <div className="flex flex-wrap gap-2">
            {allowed.handOver ? (
              <button type="button" className={`${smallButton} min-h-11 px-4 text-sm`} onClick={actions.handOver}>
                Entregar pacotes
              </button>
            ) : null}
            {allowed.regenerate ? (
              <button type="button" className={`${smallButton} min-h-11 px-4 text-sm`} onClick={actions.regenerateCode}>
                Gerar código novo
              </button>
            ) : null}
          </div>
        ) : null
      }
    >
      {view.pickupBlockedByRefund ? (
        <p className="mb-3 rounded-2xl bg-[var(--color-background-tertiary)] px-4 py-3 text-sm text-[var(--color-text-secondary)]">
          Entrega bloqueada: há uma devolução do peso desta encomenda cancelada. Os pacotes só voltam a poder sair se as
          Finanças rejeitarem ou anularem a devolução.
        </p>
      ) : null}
      {list.length === 0 ? (
        <EmptyNote>Ainda não houve levantamentos.</EmptyNote>
      ) : (
        <ul className="space-y-2 text-sm">
          {list.map((pickup) => (
            <li key={pickup.id} className="rounded-2xl border border-[var(--color-border)] px-3 py-2">
              <span className="font-semibold">{dateTime(pickup.pickedUpAt)}</span> · {text(pickup.recipientName)} ·{" "}
              {text(pickup.packageCount)} pacote(s) · {pickupKindLabel(pickup)}
              {pickup.handedOverBy !== null && pickup.handedOverBy !== undefined ? <> · registado por {text(pickup.handedOverBy)}</> : null}
              {pickup.recipientIsCustomer === false ? (
                <> · não é o cliente{pickup.documentMasked ? <> (documento {pickup.documentMasked})</> : null}</>
              ) : null}
              {pickup.exceptional ? (
                <span className="ml-2">
                  <StatusPill status={null} label="Excepção" tone="warning" />
                  {pickup.exceptionReason ? <> {pickup.exceptionReason}</> : null}
                  {pickup.exceptionAuthorizedBy ? <> (autorizada por {pickup.exceptionAuthorizedBy})</> : null}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function WaiversSection({ view, actions }: { view: OrderView; actions: Actions }) {
  const list = view.waivers!;
  const allowed = waiverActions(view, actions.me);
  return (
    <Section
      title="Dispensas de pagamento"
      description="A operação pede, as Finanças decidem. Quem pede nunca decide."
      action={
        allowed.request ? (
          <button type="button" className={`${smallButton} min-h-11 px-4 text-sm`} onClick={actions.requestWaiver}>
            Pedir dispensa
          </button>
        ) : null
      }
    >
      {list.length === 0 ? (
        <EmptyNote>Sem pedidos de dispensa.</EmptyNote>
      ) : (
        <div className="space-y-3">
          {list.map((waiver) => (
            <article key={waiver.id} className="rounded-2xl border border-[var(--color-border)] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <WeightPill group="waiver" code={waiver.status} />
                <span className="text-sm text-[var(--color-text-secondary)]">Pacotes {packages(waiver.packageNos)}</span>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Fact label="Valor">{money(waiver.totalAmountMzn)}</Fact>
                <Fact label="Pedida por">{text(waiver.requestedBy)}</Fact>
                <Fact label="Pedida em">{dateTime(waiver.requestedAt)}</Fact>
                {waiver.decidedAt ? <Fact label="Decidida em">{dateTime(waiver.decidedAt)}</Fact> : null}
                {waiver.decidedBy !== null ? <Fact label="Decidida por">{text(waiver.decidedBy)}</Fact> : null}
                <Fact label="Justificação">{text(waiver.justification)}</Fact>
                {waiver.decisionNote !== null ? <Fact label="Nota da decisão">{text(waiver.decisionNote)}</Fact> : null}
              </div>
              {allowed.decide(waiver) ? (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--color-border)] pt-3">
                  {view.orderCancelled ? null : (
                    <button type="button" className={`${primaryButton} min-h-11 px-4 text-sm`} onClick={() => actions.decideWaiver(waiver, true)}>
                      Autorizar dispensa
                    </button>
                  )}
                  <button
                    type="button"
                    className={`${smallButton} min-h-11 px-4 text-[var(--color-danger)]`}
                    onClick={() => actions.decideWaiver(waiver, false)}
                  >
                    Rejeitar dispensa
                  </button>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </Section>
  );
}

function RequestsSection({ view, actions }: { view: OrderView; actions: Actions }) {
  const list = view.requests!;
  return (
    <Section title="Pedidos do cliente">
      {list.length === 0 ? (
        <EmptyNote>Sem pedidos.</EmptyNote>
      ) : (
        <div className="space-y-3">
          {list.map((request) => (
            <article key={request.id} className="rounded-2xl border border-[var(--color-border)] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold">{weightStatus("requestKind", request.kind).label}</p>
                <WeightPill group="request" code={request.status} />
                <WeightPill group="channel" code={request.channel} />
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Fact label="Pacotes">{packages(request.packageNos)}</Fact>
                <Fact label="Criado em">{dateTime(request.createdAt)}</Fact>
                {request.decidedAt ? <Fact label="Decidido em">{dateTime(request.decidedAt)}</Fact> : null}
                {request.decidedByLabel ? <Fact label="Decidido por">{text(request.decidedByLabel)}</Fact> : null}
                {request.reason ? <Fact label="Motivo">{request.reason}</Fact> : null}
                {request.outcomeNote ? <Fact label="Resultado">{request.outcomeNote}</Fact> : null}
                {request.registeredBy !== null ? <Fact label="Registado por">{text(request.registeredBy)}</Fact> : null}
              </div>
              {canDecideRequest(view, request) ? (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--color-border)] pt-3">
                  <button type="button" className={`${primaryButton} min-h-11 px-4 text-sm`} onClick={() => actions.decide(request, true)}>
                    Aprovar cancelamento
                  </button>
                  <button type="button" className={`${smallButton} min-h-11 px-4 text-sm`} onClick={() => actions.decide(request, false)}>
                    Recusar
                  </button>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </Section>
  );
}

/** Confirmar/rejeitar transferência e anular um pagamento confirmado por engano (o backend volta a verificar). */
function PaymentButtons({ view, payment, actions }: { view: OrderView; payment: WeightPaymentView; actions: Actions }) {
  const allowed = paymentActions(view, payment);
  if (!allowed.confirm && !allowed.reject && !allowed.void) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--color-border)] pt-3">
      {allowed.confirm ? (
        <button type="button" className={`${primaryButton} min-h-11 px-4 text-sm`} onClick={() => actions.confirmTransfer(payment)}>
          Confirmar pagamento
        </button>
      ) : null}
      {allowed.reject ? (
        <button
          type="button"
          className={`${smallButton} min-h-11 px-4 text-[var(--color-danger)]`}
          onClick={() => actions.rejectTransfer(payment)}
        >
          Rejeitar comprovativo
        </button>
      ) : null}
      {allowed.void ? (
        <button
          type="button"
          className={`${smallButton} min-h-11 px-4 text-[var(--color-danger)]`}
          onClick={() => actions.voidPayment(payment)}
        >
          Anular pagamento
        </button>
      ) : null}
    </div>
  );
}

/** Faltas do estafeta (decisão 9): nunca são dívida do cliente; as Finanças resolvem com uma nota. */
export function ShortfallList({
  list,
  canResolve,
  onResolve,
  showOrder = false,
}: {
  list: WeightShortfallView[];
  canResolve: (shortfall: WeightShortfallView) => boolean;
  onResolve: (shortfall: WeightShortfallView) => void;
  showOrder?: boolean;
}) {
  if (list.length === 0) return <EmptyNote>Sem faltas do estafeta.</EmptyNote>;
  return (
    <ul className="space-y-2 text-sm">
      {list.map((shortfall) => (
        <li key={shortfall.id} className="rounded-2xl border border-[var(--color-border)] px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <WeightPill group="shortfall" code={shortfall.status} />
            <span>
              Faltam <strong>{money(shortfall.shortfallMzn)}</strong> de {money(shortfall.expectedAmountMzn)}
            </span>
            <span className="text-[var(--color-text-secondary)]">· estafeta {text(shortfall.courier)}</span>
            {showOrder ? (
              <span className="text-[var(--color-text-secondary)]">· encomenda {text(shortfall.orderCode ?? shortfall.orderId)}</span>
            ) : null}
          </div>
          <p className="mt-1 text-[var(--color-text-secondary)]">
            Registada por {text(shortfall.createdBy)} em {dateTime(shortfall.createdAt)}
            {shortfall.resolvedBy ? ` · resolvida por ${shortfall.resolvedBy} em ${dateTime(shortfall.resolvedAt)}` : ""}
            {shortfall.resolutionNote ? ` · ${shortfall.resolutionNote}` : ""}
          </p>
          {canResolve(shortfall) ? (
            <div className="mt-2">
              <button type="button" className={`${smallButton} min-h-11 px-4`} onClick={() => onResolve(shortfall)}>
                Resolver falta
              </button>
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function FinanceSection({ view, actions }: { view: OrderView; actions: Actions }) {
  const finance = view.finance!;
  const position = finance.position;
  const direction = signedDifference(position.differenceMzn);
  const allowed = financeReviewActions(view, actions.me);
  const execution = settlementExecutionActions(view);
  return (
    <Section title="Finanças (interno)" description="Posição da encomenda, revisões de diferenças e correcções de peso.">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Fact label="Peso contado">{formatKg(position.countedWeightKg)}</Fact>
        <Fact label="Valor dos pacotes">{money(position.countedPackagesMzn)}</Fact>
        <Fact label="Acerto mínimo exigido">{money(position.requiredTopUpMzn)}</Fact>
        <Fact label="Acerto mínimo em falta">{money(position.topUpDueMzn)}</Fact>
        <Fact label="Acerto já cobrado">{money(position.chargedTopUpMzn)}</Fact>
        <Fact label="Total esperado">{money(position.expectedTotalMzn)}</Fact>
        <Fact label="Total coberto">{money(position.coveredTotalMzn)}</Fact>
        <Fact label="Diferença">
          {money(position.differenceMzn)}
          {direction === "positive" ? " (falta cobrar)" : direction === "negative" ? " (a devolver)" : ""}
        </Fact>
      </div>

      <h3 className="mt-6 text-sm font-semibold text-[var(--color-text-primary)]">Revisões de diferenças</h3>
      {finance.reviews.length === 0 ? (
        <div className="mt-2">
          <EmptyNote>Sem revisões.</EmptyNote>
        </div>
      ) : (
        <ul className="mt-2 space-y-2 text-sm">
          {finance.reviews.map((review) => (
            <li key={review.id} className="rounded-2xl border border-[var(--color-border)] px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <WeightPill group="review" code={review.status} />
                {review.decision ? <WeightPill group="decision" code={review.decision} /> : null}
                <span>Diferença {money(review.differenceMzn)}</span>
                <span className="text-[var(--color-text-secondary)]">· {dateTime(review.createdAt)}</span>
              </div>
              <p className="mt-1 text-[var(--color-text-secondary)]">
                {text(review.triggerReason)} · causada por {text(review.triggeredBy)}
                {review.decidedBy ? ` · decidida por ${review.decidedBy} em ${dateTime(review.decidedAt)}` : ""}
                {review.decisionNote ? ` · ${review.decisionNote}` : ""}
              </p>
              {review.undoneAt ? (
                <p className="mt-1 text-[var(--color-text-secondary)]">
                  Decisão desfeita por {text(review.undoneBy ?? null)} em {dateTime(review.undoneAt)} · {text(review.undoneReason ?? null)}
                </p>
              ) : null}
              {(review.executions ?? []).length > 0 ? (
                <ul className="mt-1 space-y-1">
                  {(review.executions ?? []).map((item) => (
                    <li key={`${item.kind}-${item.id}`} className="flex flex-wrap items-center gap-2">
                      <WeightPill group="executionKind" code={item.kind} />
                      <span>n.º {item.number ?? "--"} · {money(item.amountMzn)}</span>
                      <WeightPill group={item.kind === "EXTRA_CHARGE" ? "charge" : "refund"} code={item.status} />
                      <span className="text-[var(--color-text-secondary)]">
                        {text(item.createdBy)} · {dateTime(item.createdAt)}
                      </span>
                      {item.kind === "REFUND" && item.active ? (
                        <Link className="text-[var(--color-primary)] underline" href={`/admin/finance/orders/${view.orderId}`}>
                          Aprovar e pagar na ficha financeira
                        </Link>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              {awaitingExecution(review) && view.orderCancelled && review.decision === "EXTRA_CHARGE" ? (
                <p className="mt-1 text-[var(--color-text-secondary)]">
                  A encomenda foi cancelada: a cobrança adicional já não se cria.
                </p>
              ) : awaitingExecution(review) ? (
                <p className="mt-1 font-semibold text-[#C2410C]">
                  Por executar: {review.decision === "REFUND" ? "falta criar o reembolso" : "falta criar a cobrança adicional (os pacotes no armazém não saem até ser paga)"}.
                </p>
              ) : null}
              {execution.execute(review) ? (
                <div className="mt-2 flex flex-wrap gap-2 border-t border-[var(--color-border)] pt-2">
                  <button type="button" className={`${primaryButton} min-h-11 px-4 text-sm`} onClick={() => actions.executeSettlement(review)}>
                    {review.decision === "REFUND" ? "Criar reembolso" : "Criar cobrança adicional"}
                  </button>
                </div>
              ) : null}
              {allowed.decideReview(review) ? (
                <div className="mt-2 flex flex-wrap gap-2 border-t border-[var(--color-border)] pt-2">
                  <button type="button" className={`${primaryButton} min-h-11 px-4 text-sm`} onClick={() => actions.decideSettlement(review)}>
                    Decidir diferença
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <h3 className="mt-6 text-sm font-semibold text-[var(--color-text-primary)]">Correcções de peso</h3>
      {finance.corrections.length === 0 ? (
        <div className="mt-2">
          <EmptyNote>Sem correcções.</EmptyNote>
        </div>
      ) : (
        <ul className="mt-2 space-y-2 text-sm">
          {finance.corrections.map((correction) => (
            <li key={correction.id} className="rounded-2xl border border-[var(--color-border)] px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">Pacote {correction.packageNo !== null ? `#${correction.packageNo}` : "--"}</span>
                <WeightPill group="correction" code={correction.status} />
                <span>
                  {formatKg(correction.oldWeightKg)} → {formatKg(correction.newWeightKg)}
                  {correction.newRatePerKg != null && Number(correction.newRatePerKg) !== Number(correction.ratePerKg)
                    ? ` · tarifa ${money(correction.ratePerKg)} → ${money(correction.newRatePerKg)} / kg`
                    : ""}{" "}
                  · diferença {money(correction.differenceMzn)}
                </span>
                {correction.photoId !== null ? (
                  <WeightFileButton target={{ kind: "photo", photoId: correction.photoId }} label="Fotografia da correcção" />
                ) : null}
              </div>
              <p className="mt-1 text-[var(--color-text-secondary)]">
                {text(correction.reason)} · pedida por {text(correction.requestedBy)} em {dateTime(correction.requestedAt)}
                {correction.reviewedBy ? ` · revista por ${correction.reviewedBy}` : ""}
                {correction.reviewNote ? ` · ${correction.reviewNote}` : ""}
              </p>
              {allowed.reviewCorrection(correction) ? (
                <div className="mt-2 flex flex-wrap gap-2 border-t border-[var(--color-border)] pt-2">
                  <button type="button" className={`${primaryButton} min-h-11 px-4 text-sm`} onClick={() => actions.reviewCorrection(correction, true)}>
                    Aprovar correcção
                  </button>
                  <button
                    type="button"
                    className={`${smallButton} min-h-11 px-4 text-[var(--color-danger)]`}
                    onClick={() => actions.reviewCorrection(correction, false)}
                  >
                    Rejeitar correcção
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <h3 className="mt-6 text-sm font-semibold text-[var(--color-text-primary)]">Faltas do estafeta</h3>
      <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
        O cliente pagou o valor certo: uma falta do estafeta nunca é cobrada ao cliente nem descontada no pagamento do estafeta.
      </p>
      <div className="mt-2">
        <ShortfallList
          list={finance.courierShortfalls ?? []}
          canResolve={(shortfall) => canResolveShortfall(view, shortfall)}
          onResolve={actions.resolveShortfall}
        />
      </div>
      <div className="mt-4">
        <AdminBanner message="Uma diferença decidida como reembolso ou cobrança adicional executa-se com o botão da revisão, uma só vez. Se o reembolso for rejeitado ou anulado, ou a cobrança adicional cancelada, a diferença volta a «por decidir»." />
      </div>
    </Section>
  );
}
