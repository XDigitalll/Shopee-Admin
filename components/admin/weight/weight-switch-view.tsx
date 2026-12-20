"use client";

import { useState } from "react";

import { ActionDialog, EmptyNote, Fact, Section, billingWrite, dateTime, money, smallButton, type ActionRequest } from "@/components/admin/billing/ui";
import { AdminBanner } from "@/components/admin/feedback-state";
import { WeightLoadError, WeightLoading, useWeightResource } from "@/components/admin/weight/weight-common";
import { WeightTierTable } from "@/components/admin/weight/weight-tier-table";
import {
  WEIGHT_REASON_MIN,
  WEIGHT_SWITCH_API,
  canSwitchOn,
  requiredReason,
  weightWriteErrorMessage,
  type WeightSwitchView,
  rateTiers,
  tierRangeLabel,
} from "@/lib/admin/weight-billing";

/**
 * Fase 3.12 (decisão D): ligar ou desligar a cobrança por peso. Só o SUPER_ADMIN, com motivo; só se liga com uma tarifa
 * em vigor. Vale para encomendas externas novas: as que já existem não mudam.
 */
export function WeightSwitch() {
  const { data, error, loading, reload } = useWeightResource<WeightSwitchView>(WEIGHT_SWITCH_API);
  const [dialog, setDialog] = useState<ActionRequest | null>(null);
  const [notice, setNotice] = useState("");

  function openSwitch(current: WeightSwitchView) {
    const enabled = !current.enabled;
    setNotice("");
    setDialog({
      title: enabled ? "Ligar a cobrança por peso" : "Desligar a cobrança por peso",
      message: enabled
        ? `As encomendas externas criadas a partir de agora pagam o peso à parte, à chegada a Maputo (tarifa actual: ${rateTiers({ tiers: current.currentRateTiers, ratePerKg: current.currentRatePerKg }).map((tier, index, all) => `${tierRangeLabel(all, index).toLowerCase()}, ${money(tier.ratePerKg)} por kg`).join("; ")}), e deixam de ter comissão na cotação. As encomendas que já existem não mudam.`
        : "As encomendas externas criadas a partir de agora voltam à cotação habitual, com comissão. As encomendas que já estão a ser cobradas por peso continuam assim até ao fim.",
      confirmLabel: enabled ? "Ligar" : "Desligar",
      danger: !enabled,
      fields: [
        {
          name: "reason",
          label: "Motivo",
          kind: "textarea",
          required: true,
          maxLength: 1000,
          hint: `Obrigatório (mínimo ${WEIGHT_REASON_MIN} caracteres). Fica no histórico.`,
        },
      ],
      submit: async (values) => {
        const reason = requiredReason(values.reason, `Indique o motivo (mínimo ${WEIGHT_REASON_MIN} caracteres).`);
        if (reason.error) throw new Error(reason.error);
        try {
          const saved = await billingWrite<WeightSwitchView>(WEIGHT_SWITCH_API, "PUT", { enabled, reason: reason.value });
          setNotice(saved.enabled ? "Cobrança por peso ligada para as encomendas novas." : "Cobrança por peso desligada para as encomendas novas.");
        } catch (failure) {
          throw new Error(weightWriteErrorMessage(failure, "Não foi possível alterar a cobrança por peso."));
        }
      },
    });
  }

  const blocked = data !== null && !data.enabled && !canSwitchOn(data);
  return (
    <Section
      title="Interruptor da cobrança por peso"
      description="Vale só para encomendas externas novas. Só o SUPER_ADMIN altera."
      action={
        data && !blocked ? (
          <button type="button" className={smallButton} onClick={() => openSwitch(data)}>
            {data.enabled ? "Desligar" : "Ligar"}
          </button>
        ) : null
      }
    >
      {notice ? (
        <div className="mb-3">
          <AdminBanner message={notice} tone="success" />
        </div>
      ) : null}
      {loading && !data ? <WeightLoading message="A obter o estado da cobrança por peso." /> : null}
      {error && !data ? <WeightLoadError error={error} onRetry={reload} deniedMessage="Só o SUPER_ADMIN consulta este interruptor." /> : null}
      {data ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Fact label="Cobrança por peso">
              <strong>{data.enabled ? "Ligada" : "Desligada"}</strong>
            </Fact>
            <Fact label="Tarifa em vigor">{canSwitchOn(data) ? <WeightTierTable rate={{ tiers: data.currentRateTiers, ratePerKg: data.currentRatePerKg }} /> : "Sem tarifa"}</Fact>
            <Fact label="Última alteração">
              {data.lastChange ? `${dateTime(data.lastChange.changedAt)} · ${data.lastChange.changedBy ?? "--"}` : "Nunca alterada"}
            </Fact>
          </div>
          {data.lastChange?.reason ? (
            <p className="break-words text-sm text-[var(--color-text-secondary)]">Motivo: {data.lastChange.reason}</p>
          ) : null}
          {blocked ? <EmptyNote>Para ligar, defina primeiro a tarifa por kg.</EmptyNote> : null}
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
