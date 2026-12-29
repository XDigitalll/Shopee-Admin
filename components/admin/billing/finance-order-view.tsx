"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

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
import { ActionError, AdminBanner, AdminFeedbackDock, AdminSectionSkeleton, AdminStateCard } from "@/components/admin/feedback-state";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { adminApiFetch, getApiErrorMessage } from "@/lib/admin/api-client";
import { getNormalizedRoles } from "@/lib/admin/roles";
import {
  RECEIPT_COMPONENTS,
  RECEIPT_SOURCES,
  REFUND_REASONS,
  canRequestWaiver,
  canReviewProof,
  evidencePath,
  isOwnRequest,
  isWeightCancellationRefund,
  isWeightRefund,
  needsPostReview,
  openAttempt,
  reasonLabel,
  receiptActions,
  weightReconcileMode,
  weightRefundMode,
  WEIGHT_INTERVENTION_REASON_MIN,
  refundActions,
  statusMeta,
  waiverActions,
  type AdminRefund,
  type ChargeProof,
  type EvidenceTarget,
  type FinanceOrderOverview,
  type OrderLine,
  type PriceAdjustment,
  type Receipt,
  type RefundBalance,
  type RefundSuggestion,
  type RefundSummary,
  type SupplementaryCharge,
  type Waiver,
} from "@/lib/admin/billing";
import { canManageFinance } from "@/lib/admin/permissions";

const API = "/api/admin/billing/finance";

function statusLabel(status: string) {
  return statusMeta(status).label;
}

type Loaded = {
  summary: RefundSummary | null;
  refunds: AdminRefund[];
  charges: SupplementaryCharge[];
  waivers: Waiver[];
  receipts: Receipt[];
  overview: FinanceOrderOverview | null;
  lines: OrderLine[];
  adjustments: PriceAdjustment[];
  errors: string[];
};

const SELF_APPROVAL_FIELDS = [
  {
    name: "selfApprovalReason",
    label: "Justificação da auto-aprovação",
    kind: "textarea" as const,
    required: true,
    hint: "Mínimo 30 caracteres. Limite acumulado de 2.000 MT por encomenda; fica sujeita a revisão posterior por outra pessoa.",
  },
];

function form(values: Record<string, string | null | undefined>, file?: File | null) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) {
    if (value !== null && value !== undefined && value.trim() !== "") data.set(key, value.trim());
  }
  if (file) data.set("file", file);
  return data;
}

function BalanceCard({ title, balance }: { title: string; balance: RefundBalance }) {
  return (
    <div className="rounded-2xl border border-[var(--color-border)] p-4">
      <p className="text-sm font-semibold text-[var(--color-text-primary)]">{title}</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Fact label="Recebido e confirmado">{money(balance.received)}</Fact>
        <Fact label="Disponível para reembolso"><strong>{money(balance.available)}</strong></Fact>
        <Fact label="Reservado (pedidos em curso)">{money(balance.reserved)}</Fact>
        <Fact label="Já reembolsado">{money(balance.paid)}</Fact>
      </div>
    </div>
  );
}

export function FinanceOrderView({ orderId }: { orderId: string }) {
  const { profile } = useAdminAuth();
  const actor = profile?.email ?? null;
  const roles = getNormalizedRoles(profile);
  const receiptActor = { roles, email: actor };
  const allowed = canManageFinance(profile);
  const [data, setData] = useState<Loaded | null>(null);
  const [fatal, setFatal] = useState("");
  const [dialog, setDialog] = useState<ActionRequest | null>(null);
  const [notice, setNotice] = useState("");
  const [inlineError, setInlineError] = useState("");
  const [revealed, setRevealed] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const fetchAll = useCallback(async (): Promise<{ fatal: string; data: Loaded | null }> => {
    const paths = [
      `${API}/orders/${orderId}/refund-summary`,
      `${API}/orders/${orderId}/refunds`,
      `${API}/supplementary-charges/orders/${orderId}`,
      `${API}/supplementary-charges/orders/${orderId}/waivers`,
      `${API}/receipts/orders/${orderId}`,
      // Leitura minima da encomenda para a equipa financeira (FINANCE_MANAGER nao le /admin/orders/**).
      `${API}/orders/${orderId}/overview`,
      `${API}/orders/${orderId}/lines`,
      `${API}/orders/${orderId}/price-adjustments`,
    ];
    const results = await Promise.allSettled(paths.map((path) => adminApiFetch<unknown>(path)));
    const value = <T,>(index: number, fallback: T) => {
      const result = results[index];
      return result.status === "fulfilled" && result.value != null ? (result.value as T) : fallback;
    };
    const errors = results
      .filter((result): result is PromiseRejectedResult => result.status === "rejected")
      .map((result) => getApiErrorMessage(result.reason));
    if (errors.length === results.length) {
      return { fatal: errors[0] ?? "Não foi possível carregar a ficha financeira.", data: null };
    }
    return {
      fatal: "",
      data: {
        summary: value<RefundSummary | null>(0, null),
        refunds: value<AdminRefund[]>(1, []),
        charges: value<SupplementaryCharge[]>(2, []),
        waivers: value<Waiver[]>(3, []),
        receipts: value<Receipt[]>(4, []),
        overview: value<FinanceOrderOverview | null>(5, null),
        lines: value<OrderLine[]>(6, []),
        adjustments: value<PriceAdjustment[]>(7, []),
        errors: Array.from(new Set(errors)),
      },
    };
  }, [orderId]);

  const apply = useCallback((next: { fatal: string; data: Loaded | null }) => {
    setFatal(next.fatal);
    if (next.data) setData(next.data);
  }, []);

  const load = useCallback(async () => apply(await fetchAll()), [apply, fetchAll]);

  useEffect(() => {
    if (!allowed) return;
    let active = true;
    fetchAll().then((next) => {
      if (active) apply(next);
    });
    return () => {
      active = false;
    };
  }, [allowed, apply, fetchAll]);

  function done(message: string) {
    return () => {
      setDialog(null);
      setNotice(message);
      setInlineError("");
      void load();
    };
  }
  const [onDone, setOnDone] = useState<() => void>(() => () => undefined);
  function ask(request: ActionRequest, successMessage: string) {
    setNotice("");
    setOnDone(() => done(successMessage));
    setDialog(request);
  }

  async function quick(id: string, action: () => Promise<void>) {
    if (busy) return;
    setBusy(id);
    setInlineError("");
    try {
      await action();
    } catch (failure) {
      setInlineError(getApiErrorMessage(failure));
    } finally {
      setBusy(null);
    }
  }

  // ── Evidencias (comprovativos, recebimentos, pedidos e pagamentos de reembolso) ──
  // O backend devolve uma ligacao assinada de curta duracao e regista quem abriu. Nada e guardado no browser.
  function openEvidence(id: string, target: EvidenceTarget) {
    void quick(id, async () => {
      const result = await adminApiFetch<{ url: string }>(`${API}/${evidencePath(target, orderId)}&_=${Date.now()}`);
      if (result?.url) window.open(result.url, "_blank", "noopener,noreferrer");
    });
  }

  function evidenceButton(id: string, target: EvidenceTarget, label = "Ver evidência (ligação de 5 min)") {
    return (
      <button type="button" className={smallButton} disabled={busy === id} onClick={() => openEvidence(id, target)}>
        {busy === id ? "A abrir…" : label}
      </button>
    );
  }

  function approveProof(charge: SupplementaryCharge, proof: ChargeProof) {
    ask({
      title: `Aprovar comprovativo da cobrança n.º ${charge.chargeNo}`,
      message: `O cliente declarou ${money(proof.declaredAmount)} para uma cobrança de ${money(charge.amount)}. Indique o valor que entrou mesmo na conta.`,
      confirmLabel: "Aprovar pagamento",
      fields: [
        { name: "receivedAmount", label: "Valor efectivamente recebido (MZN)", kind: "number", required: true, initial: String(proof.declaredAmount ?? "") },
        { name: "note", label: "Nota interna", kind: "textarea" },
      ],
      submit: (values) =>
        billingWrite(`${API}/supplementary-charges/proofs/${proof.id}/approve`, "POST", {
          receivedAmount: Number(values.receivedAmount),
          note: values.note || null,
        }),
    }, "Comprovativo aprovado.");
  }

  function rejectProof(charge: SupplementaryCharge, proof: ChargeProof) {
    ask({
      title: `Rejeitar comprovativo da cobrança n.º ${charge.chargeNo}`,
      message: "O cliente é avisado e pode enviar um novo comprovativo dentro do novo prazo.",
      confirmLabel: "Rejeitar comprovativo",
      danger: true,
      fields: [{ name: "note", label: "Motivo (visível para o cliente)", kind: "textarea", required: true }],
      submit: (values) => billingWrite(`${API}/supplementary-charges/proofs/${proof.id}/reject`, "POST", { note: values.note }),
    }, "Comprovativo rejeitado.");
  }

  // ── Isencoes ──
  function requestWaiver(charge: SupplementaryCharge) {
    ask({
      title: `Pedir isenção da cobrança n.º ${charge.chargeNo}`,
      message: `A ShopeeMz prescinde de ${money(charge.amount)}. O pedido precisa da aprovação de outra pessoa da equipa financeira.`,
      confirmLabel: "Pedir isenção",
      fields: [{ name: "reason", label: "Motivo da isenção", kind: "textarea", required: true, hint: "Mínimo 30 caracteres." }],
      submit: (values) => billingWrite(`${API}/supplementary-charges/${charge.id}/waivers`, "POST", { reason: values.reason }),
    }, "Pedido de isenção registado.");
  }

  function approveWaiver(waiver: Waiver) {
    const own = isOwnRequest(waiver, actor);
    ask({
      title: "Aprovar isenção",
      message: own
        ? "Este pedido foi feito por si. Só pode aprová-lo com auto-aprovação justificada, dentro do limite."
        : `Isenção de ${money(waiver.amount)} pedida por ${waiver.requestedBy ?? "--"}.`,
      confirmLabel: own ? "Auto-aprovar" : "Aprovar isenção",
      fields: own ? SELF_APPROVAL_FIELDS : [],
      submit: (values) =>
        billingWrite(`${API}/supplementary-charges/waivers/${waiver.id}/approve`, "POST", own
          ? { selfApproval: true, selfApprovalReason: values.selfApprovalReason }
          : { selfApproval: false }),
    }, "Isenção aprovada.");
  }

  function reasonAction(title: string, message: string, confirmLabel: string, path: string, success: string, danger = false) {
    ask({
      title,
      message,
      confirmLabel,
      danger,
      fields: [{ name: "reason", label: "Motivo", kind: "textarea", required: true, hint: "Mínimo 10 caracteres." }],
      submit: (values) => billingWrite(path, "POST", { reason: values.reason }),
    }, success);
  }

  // ── Recibos ──
  function recordReceipt() {
    ask({
      title: "Registar recebimento confirmado",
      message: "Use quando o dinheiro entrou na conta e ainda não existe recibo. Só valores reconciliados contam para reembolsos.",
      confirmLabel: "Registar recibo",
      fields: [
        { name: "component", label: "Componente", kind: "select", required: true, options: RECEIPT_COMPONENTS.map((value) => ({ value, label: reasonLabel(value) })) },
        { name: "source", label: "Origem", kind: "select", required: true, options: RECEIPT_SOURCES.map((value) => ({ value, label: reasonLabel(value) })) },
        { name: "receivedAmount", label: "Valor recebido (MZN)", kind: "number", required: true },
        { name: "reference", label: "Referência da transacção", hint: "Obrigatória se não anexar o extracto." },
        { name: "note", label: "Nota interna", kind: "textarea" },
        { name: "file", label: "Extracto ou comprovativo", kind: "file" },
      ],
      submit: (values, files) =>
        billingWrite(`${API}/receipts/orders/${orderId}`, "POST", form({
          component: values.component,
          source: values.source,
          receivedAmount: values.receivedAmount,
          reference: values.reference,
          note: values.note,
        }, files.file)),
    }, "Recibo registado e reconciliado.");
  }

  function reconcileReceipt(receipt: Receipt) {
    // Recibo da cobrança por peso reconciliado pelo SUPER_ADMIN: intervenção excepcional, com motivo (vai na nota).
    const intervention = receipt.component === "WEIGHT"
      && weightReconcileMode(roles, actor, [receipt.createdBy]) === "intervention";
    ask({
      title: "Reconciliar recibo",
      message: `Esperado ${money(receipt.expectedAmount)} · declarado ${money(receipt.declaredAmount)}. Confirme o valor que entrou mesmo na conta.`
        + (intervention ? " Reconciliar a cobrança por peso é uma tarefa das Finanças: como SUPER_ADMIN, fica registado como intervenção excepcional." : ""),
      confirmLabel: "Reconciliar",
      fields: [
        { name: "receivedAmount", label: "Valor efectivamente recebido (MZN)", kind: "number", required: true },
        { name: "reference", label: "Referência da transacção", initial: receipt.reference ?? "" },
        intervention
          ? { name: "note", label: "Motivo da intervenção", kind: "textarea" as const, required: true, hint: `Mínimo ${WEIGHT_INTERVENTION_REASON_MIN} caracteres. Fica na auditoria.` }
          : { name: "note", label: "Nota interna", kind: "textarea" as const },
        { name: "file", label: "Extracto", kind: "file" },
      ],
      submit: (values, files) =>
        billingWrite(`${API}/receipts/${receipt.id}/reconcile`, "POST", form({
          receivedAmount: values.receivedAmount,
          reference: values.reference,
          note: values.note,
        }, files.file)),
    }, "Recibo reconciliado.");
  }

  // ── Reembolsos ──
  function createRefund(suggestion?: RefundSuggestion) {
    const summary = data?.summary;
    const initial = (value: unknown) => (value === null || value === undefined ? "" : String(value));
    const cancellation = (data?.refunds ?? []).filter((refund) => refund.reasonType === "ORDER_CANCELLED");
    const lines = data?.lines ?? [];
    const decreases = (data?.adjustments ?? []).filter((item) => item.outcome === "PRICE_DECREASE");
    ask({
      title: "Novo pedido de reembolso",
      message: "Sem valores, o backend usa o máximo permitido para o tipo. Nunca é possível pedir mais do que o disponível.",
      confirmLabel: "Criar pedido",
      fields: [
        { name: "reasonType", label: "Tipo", kind: "select", required: true, initial: initial(suggestion?.reasonType), options: REFUND_REASONS.map((value) => ({ value, label: reasonLabel(value) })) },
        lines.length > 0
          ? {
            name: "lineId", label: "Produto", kind: "select" as const, initial: initial(suggestion?.lineId),
            options: lines.map((line) => ({ value: String(line.id), label: `Produto ${line.lineNo} — ${statusLabel(line.status)} — ${money(line.price?.totalMzn ?? null)}` })),
            when: (values: Record<string, string>) => values.reasonType === "PRODUCT_REMOVED",
          }
          : { name: "lineId", label: "Identificador do produto (linha)", kind: "number" as const, initial: initial(suggestion?.lineId), when: (values: Record<string, string>) => values.reasonType === "PRODUCT_REMOVED" },
        decreases.length > 0
          ? {
            name: "adjustmentId", label: "Descida de preço", kind: "select" as const, initial: initial(suggestion?.adjustmentId),
            options: decreases.map((item) => ({ value: String(item.id), label: `Produto ${item.lineNo} — diferença ${money(item.differenceMzn)}` })),
            when: (values: Record<string, string>) => values.reasonType === "PRICE_DECREASE",
          }
          : { name: "adjustmentId", label: "Identificador da descida de preço", kind: "number" as const, initial: initial(suggestion?.adjustmentId), when: (values: Record<string, string>) => values.reasonType === "PRICE_DECREASE" },
        {
          name: "relatedRefundId",
          label: "Reembolso de cancelamento a que se liga",
          kind: "select",
          required: cancellation.length > 0,
          options: cancellation.map((refund) => ({ value: String(refund.id), label: `N.º ${refund.refundNo} — ${money(refund.amount)}` })),
          when: (values) => values.reasonType === "OTHER" && cancellation.length > 0,
        },
        { name: "goodsAmount", label: `Bens (MZN) — disponível ${money(summary?.goods.available ?? null)}`, kind: "number", initial: initial(suggestion?.goodsAmount), when: (values) => values.reasonType !== "DELIVERY_FEE_EXCEPTION" },
        { name: "deliveryAmount", label: `Entrega (MZN) — disponível ${money(summary?.delivery.available ?? null)}`, kind: "number", initial: initial(suggestion?.deliveryAmount) },
        { name: "reason", label: "Motivo", kind: "textarea", required: true },
        { name: "file", label: "Evidência", kind: "file", hint: "Obrigatória na excepção de taxa de entrega.", when: (values) => values.reasonType === "DELIVERY_FEE_EXCEPTION" || values.reasonType === "OTHER" },
      ],
      submit: (values, files) =>
        billingWrite(`${API}/orders/${orderId}/refunds`, "POST", form({
          reasonType: values.reasonType,
          lineId: values.reasonType === "PRODUCT_REMOVED" ? values.lineId : null,
          adjustmentId: values.reasonType === "PRICE_DECREASE" ? values.adjustmentId : null,
          relatedRefundId: values.reasonType === "OTHER" ? values.relatedRefundId : null,
          goodsAmount: values.reasonType === "DELIVERY_FEE_EXCEPTION" ? null : values.goodsAmount,
          deliveryAmount: values.deliveryAmount,
          reason: values.reason,
        }, files.file)),
    }, "Pedido de reembolso criado.");
  }

  function approveRefund(refund: AdminRefund) {
    if (isWeightRefund(refund)) {
      // Fase 3.8 (decisão 20): outra pessoa das Finanças aprova; sem auto-aprovação; o SUPER_ADMIN indica o motivo.
      const intervention = weightRefundMode(roles) === "intervention";
      ask({
        title: `Aprovar reembolso n.º ${refund.refundNo}`,
        message: `Devolução de ${money(refund.amount)} ${isWeightCancellationRefund(refund) ? "do peso pago numa encomenda cancelada" : "de uma diferença de peso"}, pedida por ${refund.requestedBy ?? "--"}. `
          + "Este reembolso nunca é auto-aprovado."
          + (intervention ? " Aprovar é uma tarefa das Finanças: como SUPER_ADMIN, fica registado como intervenção excepcional." : ""),
        confirmLabel: "Aprovar reembolso",
        fields: intervention
          ? [{ name: "note", label: "Motivo da intervenção", kind: "textarea" as const, required: true, hint: `Mínimo ${WEIGHT_INTERVENTION_REASON_MIN} caracteres. Fica na auditoria.` }]
          : [],
        submit: (values) =>
          billingWrite(`${API}/refunds/${refund.id}/approve`, "POST", intervention
            ? { selfApproval: false, note: values.note }
            : { selfApproval: false }),
      }, "Reembolso aprovado. O cliente tem de confirmar o destino.");
      return;
    }
    const own = isOwnRequest(refund, actor);
    ask({
      title: `Aprovar reembolso n.º ${refund.refundNo}`,
      message: own
        ? `Este pedido de ${money(refund.amount)} foi feito por si. Só pode aprová-lo com auto-aprovação justificada, dentro do limite.`
        : `Reembolso de ${money(refund.amount)} pedido por ${refund.requestedBy ?? "--"}.`,
      confirmLabel: own ? "Auto-aprovar" : "Aprovar reembolso",
      fields: own ? SELF_APPROVAL_FIELDS : [],
      submit: (values) =>
        billingWrite(`${API}/refunds/${refund.id}/approve`, "POST", own
          ? { selfApproval: true, selfApprovalReason: values.selfApprovalReason }
          : { selfApproval: false }),
    }, "Reembolso aprovado. O cliente tem de confirmar o destino.");
  }

  function startPayout(refund: AdminRefund) {
    ask({
      title: `Iniciar pagamento do reembolso n.º ${refund.refundNo}`,
      message: `Vai registar que está a enviar ${money(refund.amount)} para ${refund.destination?.masked ?? "--"}. A transferência é feita por si, fora do painel; depois registe o resultado.`,
      confirmLabel: "Iniciar pagamento",
      submit: () => billingWrite(`${API}/refunds/${refund.id}/payouts`, "POST"),
    }, "Pagamento iniciado. Registe o resultado depois de fazer a transferência.");
  }

  function payoutResult(refund: AdminRefund) {
    const attempt = openAttempt(refund);
    if (!attempt) return;
    ask({
      title: `Resultado do pagamento (tentativa ${attempt.attemptNo})`,
      message: "Se não tiver a certeza de que o dinheiro saiu, escolha \"Resultado desconhecido\": fica em revisão e nunca se paga duas vezes.",
      confirmLabel: "Registar resultado",
      fields: [
        {
          name: "status", label: "Resultado", kind: "select", required: true,
          options: [
            { value: "SUCCEEDED", label: "Enviado com sucesso" },
            { value: "FAILED", label: "Falhou (o dinheiro não saiu)" },
            { value: "UNCERTAIN", label: "Resultado desconhecido" },
          ],
        },
        { name: "reference", label: "Referência da transferência", required: true, when: (values) => values.status === "SUCCEEDED" },
        { name: "file", label: "Comprovativo da transferência", kind: "file", required: true, when: (values) => values.status === "SUCCEEDED" },
        { name: "providerFee", label: "Taxa do prestador (MZN)", kind: "number", when: (values) => values.status === "SUCCEEDED" },
        { name: "failureReason", label: "O que aconteceu", kind: "textarea", required: true, when: (values) => values.status === "FAILED" || values.status === "UNCERTAIN" },
      ],
      submit: (values, files) =>
        billingWrite(`${API}/refunds/${refund.id}/payouts/${attempt.id}/result`, "POST", form({
          status: values.status,
          reference: values.status === "SUCCEEDED" ? values.reference : null,
          providerFee: values.status === "SUCCEEDED" ? values.providerFee : null,
          failureReason: values.status === "SUCCEEDED" ? null : values.failureReason,
        }, values.status === "SUCCEEDED" ? files.file : null)),
    }, "Resultado registado.");
  }

  function revealDestination(refund: AdminRefund) {
    void quick(`destination-${refund.id}`, async () => {
      const result = await adminApiFetch<{ destination: string }>(`${API}/refunds/${refund.id}/destination?_=${Date.now()}`);
      if (!result?.destination) return;
      setRevealed((current) => ({ ...current, [refund.id]: result.destination }));
      window.setTimeout(() => setRevealed((current) => {
        const next = { ...current };
        delete next[refund.id];
        return next;
      }), 60_000);
    });
  }

  if (!allowed) {
    return <AdminStateCard title="Sem acesso" message="A ficha financeira é reservada à equipa financeira." tone="error" />;
  }
  if (fatal) {
    return (
      <AdminStateCard
        title="Não foi possível carregar"
        message={fatal}
        tone="error"
        action={<button type="button" className={smallButton} onClick={() => void load()}>Tentar novamente</button>}
      />
    );
  }
  if (!data) return <AdminSectionSkeleton />;

  const { summary, refunds, charges, waivers, receipts, overview, lines, adjustments } = data;

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.18em] text-[#C2410C]">Ficha financeira</p>
          <h1 className="font-[family-name:var(--font-sora)] text-2xl font-semibold text-[var(--color-text-primary)]">
            Encomenda {overview?.code || `#${orderId}`}
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            {overview?.customerName ? `${overview.customerName} · ` : ""}
            {overview?.totalAmount != null ? `total ${money(overview.totalAmount)} · ` : ""}
            estado: {overview?.status ?? summary?.orderStatus ?? "--"} · n.º interno {orderId}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/finance/approvals" className={smallButton}>Pendências financeiras</Link>
          <button type="button" className={smallButton} onClick={() => void load()}>Actualizar</button>
        </div>
      </div>

      <AdminFeedbackDock feedback={notice ? { tone: "success", message: notice } : null} onClose={() => setNotice("")} />
      {data.errors.map((message) => <AdminBanner key={message} message={`Parte da ficha não carregou: ${message}`} tone="error" />)}
      <ActionError message={inlineError} />

      <Section title="Valores recebidos e disponíveis" description="Só conta o dinheiro recebido e reconciliado. Valores esperados ou declarados pelo cliente não são dinheiro recebido.">
        {summary ? (
          <div className="space-y-3">
            <div className="grid gap-3 md:grid-cols-2">
              <BalanceCard title="Bens" balance={summary.goods} />
              <BalanceCard title="Entrega" balance={summary.delivery} />
            </div>
            {summary.pendingReceipts > 0 ? (
              <AdminBanner tone="info" message={`${summary.pendingReceipts} recebimento(s) por reconciliar: ainda não contam como disponíveis.`} />
            ) : null}
            {summary.suggestions.length > 0 ? (
              <div className="rounded-2xl bg-[var(--color-background-tertiary)] p-4 text-sm">
                <p className="font-semibold">Reembolsos sugeridos pelo sistema</p>
                <ul className="mt-2 space-y-1 text-[var(--color-text-secondary)]">
                  {summary.suggestions.map((item, index) => (
                    <li key={index} className="flex flex-wrap items-center justify-between gap-2">
                      <span>{item.description} — bens {money(item.goodsAmount)}, entrega {money(item.deliveryAmount)}</span>
                      <button type="button" className={smallButton} onClick={() => createRefund(item)}>Preparar pedido</button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : <EmptyNote>Resumo indisponível.</EmptyNote>}
      </Section>

      <Section title="Produtos e preços" description="Só leitura. Use os identificadores para pedir reembolsos por produto ou por descida de preço.">
        {lines.length === 0 ? <EmptyNote>Esta encomenda não tem produtos individuais registados.</EmptyNote> : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="text-xs uppercase text-[var(--color-text-secondary)]">
                <tr>
                  <th className="py-2 pr-4">Produto</th>
                  <th className="py-2 pr-4">Id</th>
                  <th className="py-2 pr-4">Qtd.</th>
                  <th className="py-2 pr-4">Preço por unidade</th>
                  <th className="py-2 pr-4">Total (MZN)</th>
                  <th className="py-2 pr-4">Estado</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => (
                  <tr key={line.id} className="border-t border-[var(--color-border)] align-top">
                    <td className="py-2 pr-4">
                      <span className="font-semibold">Produto {line.lineNo}</span>
                      {line.description ? <span className="block max-w-xs break-words text-xs text-[var(--color-text-secondary)]">{line.description}</span> : null}
                    </td>
                    <td className="py-2 pr-4 font-mono text-xs">{line.id}</td>
                    <td className="py-2 pr-4">{line.quantity}</td>
                    <td className="py-2 pr-4">{line.price ? money(line.price.unitPriceOrigin, line.price.currency ?? "") : "Por cotar"}</td>
                    <td className="py-2 pr-4 font-semibold">{money(line.price?.totalMzn ?? null)}</td>
                    <td className="py-2 pr-4"><StatusPill status={line.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {adjustments.length > 0 ? (
          <div className="mt-4">
            <p className="text-sm font-semibold">Ajustes de preço</p>
            <ul className="mt-2 space-y-1 text-sm text-[var(--color-text-secondary)]">
              {adjustments.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center gap-2">
                  <span>
                    Ajuste <span className="font-mono text-xs">{item.id}</span> · produto {item.lineNo} · {money(item.oldUnitPriceOrigin, item.currency ?? "")} → {money(item.newUnitPriceOrigin, item.currency ?? "")} · diferença {money(item.differenceMzn)}
                  </span>
                  <StatusPill status={item.outcome} />
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Section>

      <Section
        title="Recebimentos e reconciliação"
        description="Cada pagamento recebido tem um recibo. Reconciliar confirma o valor que entrou na conta."
        action={<button type="button" className={primaryButton} onClick={recordReceipt}>Registar recebimento</button>}
      >
        {receipts.length === 0 ? <EmptyNote>Ainda não há recebimentos registados nesta encomenda.</EmptyNote> : (
          <ul className="space-y-3">
            {receipts.map((receipt) => (
              <li key={receipt.id} className="rounded-2xl border border-[var(--color-border)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold">{reasonLabel(receipt.component)} · {reasonLabel(receipt.source)}</p>
                  <StatusPill status={receipt.status} />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
                  <Fact label="Esperado">{money(receipt.expectedAmount)}</Fact>
                  <Fact label="Declarado">{money(receipt.declaredAmount)}</Fact>
                  <Fact label="Recebido">{money(receipt.receivedAmount)}</Fact>
                  <Fact label="Referência">{receipt.reference || "--"}</Fact>
                  <Fact label="Registado">{dateTime(receipt.createdAt)} · {receipt.createdBy ?? "--"}</Fact>
                  <Fact label="Reconciliado">{receipt.reconciledAt ? `${dateTime(receipt.reconciledAt)} · ${receipt.reconciledBy ?? "--"}` : "--"}</Fact>
                  <Fact label="Evidência">
                    {receipt.hasEvidence ? evidenceButton(`evidence-receipt-${receipt.id}`, { kind: "receipt", receiptId: receipt.id }) : "Sem anexo"}
                  </Fact>
                  {receipt.voidReason ? <Fact label="Anulado">{receipt.voidedBy ?? "--"}: {receipt.voidReason}</Fact> : null}
                </div>
                {receipt.note ? <p className="mt-2 text-sm text-[var(--color-text-secondary)]">Nota: {receipt.note}</p> : null}
                <div className="mt-3 flex flex-wrap gap-2">
                  {receiptActions(receipt, receiptActor).includes("reconcile") ? <button type="button" className={primaryButton} onClick={() => reconcileReceipt(receipt)}>Reconciliar</button> : null}
                  {receiptActions(receipt, receiptActor).includes("void") ? (
                    <button type="button" className={smallButton} onClick={() => reasonAction("Anular recibo", "Um recibo anulado deixa de contar como dinheiro recebido.", "Anular recibo", `${API}/receipts/${receipt.id}/void`, "Recibo anulado.", true)}>Anular</button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Cobranças adicionais" description="Criadas quando o cliente aceita pagar uma subida de preço acima de 3%.">
        {charges.length === 0 ? <EmptyNote>Esta encomenda não tem cobranças adicionais.</EmptyNote> : (
          <ul className="space-y-3">
            {charges.map((charge) => {
              const chargeWaivers = waivers.filter((waiver) => waiver.chargeId === charge.id);
              return (
                <li key={charge.id} className="rounded-2xl border border-[var(--color-border)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold">Cobrança n.º {charge.chargeNo} · {money(charge.amount, charge.currency ?? "MZN")}</p>
                    <StatusPill status={charge.status} />
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
                    <Fact label="Motivo">{reasonLabel(charge.reasonType)}</Fact>
                    <Fact label="Produto">{charge.lineNo ? `Produto ${charge.lineNo}` : "--"}</Fact>
                    <Fact label="Prazo">{dateTime(charge.dueAt)}</Fact>
                    <Fact label="Pago em">{dateTime(charge.paidAt)}</Fact>
                  </div>
                  {charge.cancelReason ? <p className="mt-2 text-sm text-[var(--color-text-secondary)]">Anulada: {charge.cancelReason}</p> : null}

                  {charge.proofs.length > 0 ? (
                    <div className="mt-3 space-y-2">
                      {charge.proofs.map((proof) => (
                        <div key={proof.id} className="rounded-xl bg-[var(--color-background-tertiary)] p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-semibold">Comprovativo de {dateTime(proof.submittedAt)}</p>
                            <StatusPill status={proof.status} />
                          </div>
                          <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
                            <Fact label="Declarado">{money(proof.declaredAmount)}</Fact>
                            <Fact label="Recebido">{money(proof.receivedAmount)}</Fact>
                            <Fact label="Método">{reasonLabel(proof.paymentMethod)}</Fact>
                            <Fact label="Referência">{proof.transactionReference || "--"}</Fact>
                            <Fact label="Pagador">{[proof.payerName, proof.payerPhone].filter(Boolean).join(" · ") || "--"}</Fact>
                            <Fact label="Analisado por">{proof.reviewedBy ? `${proof.reviewedBy} · ${dateTime(proof.reviewedAt)}` : "--"}</Fact>
                          </div>
                          {proof.reviewNote ? <p className="mt-2 text-sm text-[var(--color-text-secondary)]">Nota: {proof.reviewNote}</p> : null}
                          <div className="mt-3 flex flex-wrap gap-2">
                            {evidenceButton(`evidence-proof-${proof.id}`, { kind: "proof", proofId: proof.id }, "Ver comprovativo (ligação de 5 min)")}
                            {canReviewProof(proof) ? (
                              <>
                                <button type="button" className={primaryButton} onClick={() => approveProof(charge, proof)}>Aprovar</button>
                                <button type="button" className={smallButton} onClick={() => rejectProof(charge, proof)}>Rejeitar</button>
                              </>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {chargeWaivers.map((waiver) => (
                    <div key={waiver.id} className="mt-3 rounded-xl border border-dashed border-[var(--color-border)] p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold">Isenção de {money(waiver.amount)}</p>
                        <StatusPill status={waiver.status} label={waiver.status === "REQUESTED" ? "Aguarda aprovação" : undefined} />
                      </div>
                      <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{waiver.reason}</p>
                      <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                        Pedido por {waiver.requestedBy ?? "--"} em {dateTime(waiver.requestedAt)}
                        {waiver.approvedBy ? ` · aprovado por ${waiver.approvedBy}${waiver.selfApproval ? " (auto-aprovação)" : ""}` : ""}
                        {waiver.rejectedBy ? ` · rejeitado por ${waiver.rejectedBy}: ${waiver.rejectReason ?? ""}` : ""}
                      </p>
                      {needsPostReview(waiver) ? <p className="mt-1 text-xs font-semibold text-[#C2410C]">Revisão posterior até {dateTime(waiver.postReviewDueAt)}</p> : null}
                      <div className="mt-2 flex flex-wrap gap-2">
                        {waiverActions(waiver, actor).includes("approve") ? <button type="button" className={primaryButton} onClick={() => approveWaiver(waiver)}>Aprovar</button> : null}
                        {waiverActions(waiver, actor).includes("reject") ? (
                          <button type="button" className={smallButton} onClick={() => reasonAction("Rejeitar isenção", "A cobrança continua a aguardar pagamento.", "Rejeitar isenção", `${API}/supplementary-charges/waivers/${waiver.id}/reject`, "Isenção rejeitada.", true)}>Rejeitar</button>
                        ) : null}
                        {waiverActions(waiver, actor).includes("post-review") ? (
                          <button type="button" className={primaryButton} onClick={() => reasonAction("Revisão posterior da isenção", "Confirme que reviu esta auto-aprovação.", "Registar revisão", `${API}/supplementary-charges/waivers/${waiver.id}/post-review`, "Revisão registada.")}>Registar revisão posterior</button>
                        ) : null}
                      </div>
                    </div>
                  ))}

                  {canRequestWaiver(charge, waivers) ? (
                    <div className="mt-3"><button type="button" className={smallButton} onClick={() => requestWaiver(charge)}>Pedir isenção</button></div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section
        title="Reembolsos"
        description="Pedido → aprovação por outra pessoa → cliente confirma o destino → pagamento → resultado."
        action={<button type="button" className={primaryButton} onClick={() => createRefund()}>Novo reembolso</button>}
      >
        {refunds.length === 0 ? <EmptyNote>Esta encomenda não tem reembolsos.</EmptyNote> : (
          <ul className="space-y-3">
            {refunds.map((refund) => {
              const actions = refundActions(refund, actor, roles);
              const weightRefund = isWeightRefund(refund);
              const weightCancellation = isWeightCancellationRefund(refund);
              const undoNote = weightRefund && !weightCancellation ? " A decisão da diferença de peso é desfeita e volta a «por decidir» na encomenda." : "";
              const attempt = openAttempt(refund);
              return (
                <li key={refund.id} className="rounded-2xl border border-[var(--color-border)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold">Reembolso n.º {refund.refundNo} · {money(refund.amount)}</p>
                    <StatusPill status={refund.status} />
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
                    <Fact label="Tipo">{reasonLabel(refund.reasonType)}</Fact>
                    <Fact label="Bens">{money(refund.goodsAmount)}</Fact>
                    <Fact label="Entrega">{money(refund.deliveryAmount)}</Fact>
                    {weightRefund ? <Fact label="Peso">{money(refund.weightAmount ?? null)}</Fact> : null}
                    <Fact label="Evidência">
                      {refund.hasEvidence ? evidenceButton(`evidence-refund-${refund.id}`, { kind: "refund", refundId: refund.id }) : "Sem anexo"}
                    </Fact>
                    <Fact label="Pedido por">{refund.requestedBy ?? "--"} · {dateTime(refund.requestedAt)}</Fact>
                    <Fact label="Aprovado por">{refund.approvedBy ? `${refund.approvedBy}${refund.selfApproval ? " (auto-aprovação)" : ""} · ${dateTime(refund.approvedAt)}` : "--"}</Fact>
                    <Fact label="Destino">
                      {refund.destination ? (
                        <span>{reasonLabel(refund.destination.method)} {revealed[refund.id] ?? refund.destination.masked ?? ""} <StatusPill status={refund.destination.status} /></span>
                      ) : "Ainda não indicado"}
                    </Fact>
                    <Fact label="Pago">{refund.paidAt ? `${dateTime(refund.paidAt)} · ref. ${refund.paidReference ?? "--"}` : "--"}</Fact>
                  </div>
                  {refund.requestReason ? <p className="mt-2 text-sm text-[var(--color-text-secondary)]">Motivo: {refund.requestReason}</p> : null}
                  {weightRefund ? <p className="mt-1 text-xs text-[var(--color-text-secondary)]">{weightCancellation ? "Peso já pago numa encomenda cancelada." : `Executa a diferença de peso decidida na revisão n.º ${refund.weightSettlementReviewId ?? "--"}.`} Aprova outra pessoa das Finanças (sem auto-aprovação).</p> : null}
                  {refund.relatedRefundId ? <p className="mt-1 text-xs text-[var(--color-text-secondary)]">Adicional ao reembolso de cancelamento (id {refund.relatedRefundId}).</p> : null}
                  {refund.selfApprovalReason ? <p className="mt-1 text-xs text-[var(--color-text-secondary)]">Justificação da auto-aprovação: {refund.selfApprovalReason}</p> : null}
                  {refund.rejectReason ? <p className="mt-1 text-sm text-[var(--color-danger)]">Rejeitado por {refund.rejectedBy ?? "--"}: {refund.rejectReason}</p> : null}
                  {refund.cancelReason ? <p className="mt-1 text-sm text-[var(--color-text-secondary)]">Anulado por {refund.cancelledBy ?? "--"}: {refund.cancelReason}</p> : null}
                  {needsPostReview(refund) ? <p className="mt-1 text-xs font-semibold text-[#C2410C]">Revisão posterior até {dateTime(refund.postReviewDueAt)}</p> : null}
                  {refund.postReviewedBy ? <p className="mt-1 text-xs text-[var(--color-text-secondary)]">Revisto por {refund.postReviewedBy} em {dateTime(refund.postReviewedAt)}</p> : null}
                  {attempt?.status === "UNCERTAIN" ? (
                    <div className="mt-2"><AdminBanner tone="error" message="Há um pagamento com resultado desconhecido. Novas tentativas estão bloqueadas até ser esclarecido com o prestador." /></div>
                  ) : null}

                  {refund.attempts.length > 0 ? (
                    <ul className="mt-3 space-y-1 text-xs text-[var(--color-text-secondary)]">
                      {refund.attempts.map((item) => (
                        <li key={item.id} className="flex flex-wrap items-center gap-2">
                          <span>Tentativa {item.attemptNo} · {dateTime(item.startedAt)} · {item.startedBy ?? "--"}</span>
                          <StatusPill status={item.status} />
                          {item.reference ? <span>ref. {item.reference}</span> : null}
                          {item.failureReason ? <span>{item.failureReason}</span> : null}
                          {item.hasEvidence
                            ? evidenceButton(`evidence-attempt-${item.id}`, { kind: "attempt", refundId: refund.id, attemptId: item.id }, "Ver comprovativo do pagamento")
                            : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  {actions.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {actions.includes("approve") ? <button type="button" className={primaryButton} onClick={() => approveRefund(refund)}>Aprovar</button> : null}
                      {actions.includes("reject") ? <button type="button" className={smallButton} onClick={() => reasonAction(`Rejeitar reembolso n.º ${refund.refundNo}`, `O valor reservado volta a ficar disponível.${undoNote}`, "Rejeitar reembolso", `${API}/refunds/${refund.id}/reject`, "Reembolso rejeitado.", true)}>Rejeitar</button> : null}
                      {actions.includes("reveal-destination") ? (
                        <button type="button" className={smallButton} disabled={busy === `destination-${refund.id}`} onClick={() => revealDestination(refund)}>
                          {revealed[refund.id] ? "Número visível durante 1 minuto" : "Ver número completo (consulta registada)"}
                        </button>
                      ) : null}
                      {actions.includes("start-payout") ? <button type="button" className={primaryButton} onClick={() => startPayout(refund)}>Iniciar pagamento</button> : null}
                      {actions.includes("payout-result") ? <button type="button" className={primaryButton} onClick={() => payoutResult(refund)}>Registar resultado</button> : null}
                      {actions.includes("post-review") ? <button type="button" className={primaryButton} onClick={() => reasonAction("Revisão posterior do reembolso", "Confirme que reviu esta auto-aprovação.", "Registar revisão", `${API}/refunds/${refund.id}/post-review`, "Revisão registada.")}>Registar revisão posterior</button> : null}
                      {actions.includes("cancel") ? <button type="button" className={smallButton} onClick={() => reasonAction(`Anular reembolso n.º ${refund.refundNo}`, `Só é possível anular um reembolso que ainda não foi enviado.${undoNote}`, "Anular reembolso", `${API}/refunds/${refund.id}/cancel`, "Reembolso anulado.", true)}>Anular</button> : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <ActionDialog request={dialog} onClose={() => setDialog(null)} onDone={onDone} />
    </div>
  );
}
