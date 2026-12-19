"use client";

import { useState } from "react";

import { ActionDialog, Fact, Section, billingWrite, smallButton, type ActionRequest } from "@/components/admin/billing/ui";
import { AdminBanner } from "@/components/admin/feedback-state";
import { WeightLoadError, WeightLoading, useWeightResource } from "@/components/admin/weight/weight-common";
import {
  WEIGHT_NOTIFICATIONS_API,
  WEIGHT_REASON_MIN,
  describeReminderDays,
  formatReminderDays,
  parseReminderDays,
  weightWriteErrorMessage,
  type WeightNotificationSettingsView,
} from "@/lib/admin/weight-billing";

/**
 * Fase 3.10: interruptor das mensagens ao cliente e dias dos lembretes (decisão E). Mudar exige motivo e fica no
 * histórico. Não liga a cobrança por peso: é um interruptor à parte, que começa desligado.
 */
export function WeightCustomerMessages() {
  const { data, error, loading, reload } = useWeightResource<WeightNotificationSettingsView>(WEIGHT_NOTIFICATIONS_API);
  const [dialog, setDialog] = useState<ActionRequest | null>(null);
  const [notice, setNotice] = useState("");

  function openEdit(current: WeightNotificationSettingsView) {
    setNotice("");
    setDialog({
      title: "Mensagens ao cliente da cobrança por peso",
      message:
        "Com as mensagens ligadas, o cliente recebe avisos da cobrança, do pagamento e dos pacotes pelos canais habituais, e lembretes enquanto a cobrança estiver por pagar. Não liga a cobrança por peso.",
      confirmLabel: "Guardar",
      fields: [
        {
          name: "enabled",
          label: "Mensagens",
          kind: "select",
          required: true,
          initial: current.enabled ? "true" : "false",
          options: [
            { value: "false", label: "Desligadas" },
            { value: "true", label: "Ligadas" },
          ],
        },
        {
          name: "reminderDays",
          label: "Lembretes (dias depois de criada a cobrança)",
          required: true,
          initial: formatReminderDays(current.reminderDays),
          maxLength: 40,
          hint: "Ex.: 3, 7. Até 5 dias, de 1 a 90, por ordem crescente.",
        },
        {
          name: "reason",
          label: "Motivo",
          kind: "textarea",
          required: true,
          hint: `Obrigatório (mínimo ${WEIGHT_REASON_MIN} caracteres). Fica no histórico.`,
        },
      ],
      submit: async (values) => {
        const parsed = parseReminderDays(values.reminderDays ?? "");
        if ("error" in parsed) throw new Error(parsed.error);
        const reason = String(values.reason ?? "").trim();
        if (reason.length < WEIGHT_REASON_MIN) throw new Error(`Indique o motivo (mínimo ${WEIGHT_REASON_MIN} caracteres).`);
        const enabled = values.enabled === "true";
        try {
          const saved = await billingWrite<WeightNotificationSettingsView>(WEIGHT_NOTIFICATIONS_API, "PUT", {
            enabled,
            reminderDays: parsed.days,
            reason,
          });
          setNotice(
            `Mensagens ${saved.enabled ? "ligadas" : "desligadas"}; lembretes aos ${describeReminderDays(saved.reminderDays)}.`,
          );
        } catch (failure) {
          throw new Error(weightWriteErrorMessage(failure, "Não foi possível guardar as mensagens."));
        }
      },
    });
  }

  return (
    <Section
      title="Mensagens ao cliente"
      description="Avisos da cobrança por peso enviados ao cliente e lembretes de cobranças por pagar. Só o SUPER_ADMIN altera."
      action={
        data ? (
          <button type="button" className={smallButton} onClick={() => openEdit(data)}>
            Alterar
          </button>
        ) : null
      }
    >
      {notice ? (
        <div className="mb-3">
          <AdminBanner message={notice} tone="success" />
        </div>
      ) : null}
      {loading && !data ? <WeightLoading message="A obter as mensagens ao cliente." /> : null}
      {error && !data ? <WeightLoadError error={error} onRetry={reload} deniedMessage="Só o SUPER_ADMIN consulta as mensagens ao cliente." /> : null}
      {data ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Fact label="Mensagens">
            <strong>{data.enabled ? "Ligadas" : "Desligadas"}</strong>
          </Fact>
          <Fact label="Lembretes">
            {data.reminderDays.length > 0 ? `Aos ${describeReminderDays(data.reminderDays)} depois de criada a cobrança` : "Sem lembretes"}
          </Fact>
        </div>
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
