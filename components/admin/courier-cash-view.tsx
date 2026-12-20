"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { DeliveryPageFrame } from "@/components/admin/delivery-module";
import {
  AdminConfirmDialog,
  AdminFeedbackDock,
  AdminSectionSkeleton,
  AdminStateCard,
} from "@/components/admin/feedback-state";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { adminApiFetch, getApiErrorMessage } from "@/lib/admin/api-client";
import { WEIGHT_INTERVENTION_REASON_MIN, weightReconcileMode, type WeightReconcileMode } from "@/lib/admin/billing";
import { getNormalizedRoles } from "@/lib/admin/roles";
import {
  COURIER_CASH_ALERT_HOURS,
  handoverHasWeightCash,
  HANDOVER_STATUS_LABELS,
  TRANSFER_CHANNEL_OPTIONS,
  cashReasonFromNote,
  formatHeldFor,
  sumSelected,
  cashItemKey,
  cashKindLabel,
  splitSelection,
  transferChannelLabel,
  type CourierCashHandover,
  type CourierCashPayment,
  type CourierCashSummary,
} from "@/lib/admin/courier-cash";
import { formatMoney } from "@/lib/admin/format";
import { canManageFinance } from "@/lib/admin/permissions";

type Feedback = { tone: "success" | "error" | "loading"; message: string } | null;

type PayToAccount = {
  method: string;
  accountNumber: string;
  accountHolder: string | null;
  bankName: string | null;
};

const MIN_REFERENCE_LENGTH = 4;
const HOLDERS_API = "/api/admin/finance/cod-cash/holders";

type LoadResult<T> = { ok: true; data: T } | { ok: false; error: string };

async function request<T>(path: string, fallback: string): Promise<LoadResult<T>> {
  try {
    return { ok: true, data: await adminApiFetch<T>(path) };
  } catch (error) {
    return { ok: false, error: getApiErrorMessage(error) || fallback };
  }
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-PT", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function SummaryTile({ label, value, helper, tone }: { label: string; value: string; helper?: string; tone?: "warn" | "muted" }) {
  const color = tone === "warn" ? "#B91C1C" : tone === "muted" ? "var(--color-text-secondary)" : "var(--color-text-primary)";
  return (
    <div className="admin-card min-w-0 p-4">
      <p className="text-xs text-[var(--color-text-secondary)]">{label}</p>
      <p className="mt-1.5 break-words font-[family-name:var(--font-sora)] text-lg font-semibold leading-tight sm:text-2xl" style={{ color }}>
        {value}
      </p>
      {helper ? <p className="mt-1 text-xs text-[var(--color-text-secondary)]">{helper}</p> : null}
    </div>
  );
}

function HandoverStatusBadge({ status }: { status: CourierCashHandover["status"] }) {
  const classes =
    status === "CONFIRMED"
      ? "bg-[#EAF3DE] text-[#27500A]"
      : status === "REJECTED"
        ? "bg-[#FEE2E2] text-[#991B1B]"
        : "bg-[#FEF3C7] text-[#92400E]";
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${classes}`}>{HANDOVER_STATUS_LABELS[status] ?? status}</span>;
}

function OverdueNotice({ hours }: { hours: number }) {
  return (
    <div role="alert" className="rounded-[20px] border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
      <span className="font-black">Dinheiro em mao ha mais de {hours}h.</span> Transfere hoje para a conta da empresa e regista a referencia aqui.
    </div>
  );
}

function CashPaymentLine({
  payment,
  orderHref,
  selectable,
  checked,
  onToggle,
}: {
  payment: CourierCashPayment;
  orderHref?: string | null;
  selectable?: boolean;
  checked?: boolean;
  onToggle?: () => void;
}) {
  const reason = cashReasonFromNote(payment.note);
  const label = payment.orderCode ?? (payment.orderId ? `Encomenda #${payment.orderId}` : `Pagamento #${payment.paymentId ?? payment.receiptId}`);
  const kindLabel = cashKindLabel(payment);
  const body = (
    <>
      <div className="min-w-0 flex-1">
        <p className="break-all text-sm font-semibold text-[var(--color-text-primary)]">
          {orderHref ? (
            <Link href={orderHref} className="underline-offset-2 hover:underline">
              {label}
            </Link>
          ) : (
            label
          )}
        </p>
        {kindLabel ? <p className="mt-0.5 text-xs font-semibold text-[#1D4ED8]">{kindLabel}</p> : null}
        <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
          Recebido {formatDateTime(payment.collectedAt)} · {formatHeldFor(payment.collectedAt)}
        </p>
        {reason ? <p className="mt-0.5 truncate text-xs text-[var(--color-text-secondary)]" title={reason}>Motivo: {reason}</p> : null}
      </div>
      <p className="shrink-0 text-sm font-black text-[var(--color-text-primary)]">{formatMoney(payment.amount)}</p>
    </>
  );

  if (selectable) {
    return (
      <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-[16px] border border-[var(--color-border)] px-3 py-2.5">
        <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={Boolean(checked)} onChange={onToggle} aria-label={`Incluir ${label}`} />
        {body}
      </label>
    );
  }
  return <div className="flex items-start gap-3 rounded-[16px] border border-[var(--color-border)] px-3 py-2.5">{body}</div>;
}

function HandoverCard({ handover, orderHref }: { handover: CourierCashHandover; orderHref?: (payment: CourierCashPayment) => string | null }) {
  return (
    <div className="rounded-[18px] border border-[var(--color-border)] p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-black text-[var(--color-text-primary)]">{formatMoney(handover.amount)}</p>
        <HandoverStatusBadge status={handover.status} />
      </div>
      <p className="mt-1 break-all text-xs text-[var(--color-text-secondary)]">
        {transferChannelLabel(handover.transferChannel)} · Ref. <span className="font-semibold text-[var(--color-text-primary)]">{handover.transferReference}</span>
      </p>
      <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
        Enviada {formatDateTime(handover.submittedAt)} · {handover.paymentCount} {handover.paymentCount === 1 ? "entrega" : "entregas"}
      </p>
      {handover.note ? <p className="mt-1 text-xs text-[var(--color-text-secondary)]">Nota: {handover.note}</p> : null}
      {handover.status === "REJECTED" && handover.rejectionReason ? (
        <p className="mt-2 rounded-xl bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
          Rejeitada pelo financeiro: {handover.rejectionReason}. O dinheiro voltou a contar como em mao.
        </p>
      ) : null}
      {handover.payments.length > 0 && orderHref ? (
        <div className="mt-2 space-y-1.5">
          {handover.payments.map((payment) => (
            <CashPaymentLine key={cashItemKey(payment)} payment={payment} orderHref={orderHref(payment)} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

// ───────────────────────────── estafeta: Dinheiro em mao ─────────────────────────────

export function DeliveryCashView() {
  const [summary, setSummary] = useState<CourierCashSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [accounts, setAccounts] = useState<PayToAccount[] | null>(null);
  const [accountsFailed, setAccountsFailed] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [reference, setReference] = useState("");
  const [channel, setChannel] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [feedback, setFeedback] = useState<Feedback>(null);

  const apply = useCallback((result: LoadResult<CourierCashSummary>) => {
    if (result.ok) {
      setSummary(result.data);
      setLoadError("");
      // Por defeito vai tudo: o normal e transferir todo o dinheiro de uma vez.
      setSelected(new Set((result.data?.inHand ?? []).map(cashItemKey)));
    } else {
      setLoadError(result.error);
    }
    setLoading(false);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    apply(await request<CourierCashSummary>("/api/admin/delivery/cash/me", "Nao foi possivel carregar o dinheiro em mao."));
  }, [apply]);

  useEffect(() => {
    let active = true;
    request<CourierCashSummary>("/api/admin/delivery/cash/me", "Nao foi possivel carregar o dinheiro em mao.").then((result) => {
      if (active) apply(result);
    });
    adminApiFetch<PayToAccount[]>("/api/admin/delivery/pay-to-accounts")
      .then((data) => {
        if (active) setAccounts(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (active) setAccountsFailed(true);
      });
    return () => {
      active = false;
    };
  }, [apply]);

  const inHand = useMemo(() => summary?.inHand ?? [], [summary]);
  const selectedTotal = useMemo(() => sumSelected(inHand, selected), [inHand, selected]);
  const alertHours = summary?.alertHours ?? COURIER_CASH_ALERT_HOURS;

  function toggle(key: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError("");
    const cleanReference = reference.trim();
    if (selected.size === 0) {
      setFormError("Escolhe pelo menos uma entrega.");
      return;
    }
    if (cleanReference.length < MIN_REFERENCE_LENGTH) {
      setFormError("Escreve a referencia da transferencia (o ID que aparece na mensagem do M-Pesa, e-Mola ou banco).");
      return;
    }
    setSubmitting(true);
    setFeedback({ tone: "loading", message: "A registar a transferencia..." });
    try {
      const handover = await adminApiFetch<CourierCashHandover>("/api/admin/delivery/cash/handovers", {
        method: "POST",
        body: JSON.stringify({
          ...splitSelection(inHand, selected),
          transferReference: cleanReference,
          transferChannel: channel || null,
          note: note.trim() || null,
        }),
        headers: { "Content-Type": "application/json" },
      });
      setReference("");
      setNote("");
      setChannel("");
      setFeedback({
        tone: "success",
        message: `Transferencia de ${formatMoney(handover?.amount ?? selectedTotal)} registada. Fica por confirmar ate o financeiro a ver na conta.`,
      });
      await load();
    } catch (error) {
      const message = getApiErrorMessage(error) || "Nao foi possivel registar a transferencia.";
      setFormError(message);
      setFeedback({ tone: "error", message });
    } finally {
      setSubmitting(false);
    }
  }

  const pendingHandovers = (summary?.handovers ?? []).filter((handover) => handover.status === "SUBMITTED");
  const pastHandovers = (summary?.handovers ?? []).filter((handover) => handover.status !== "SUBMITTED");

  return (
    <DeliveryPageFrame
      eyebrow="Dinheiro vivo"
      title="Dinheiro em mao"
      description="Dinheiro vivo recebido nas entregas. Transfere tudo para o numero da empresa e regista a referencia; o financeiro confirma."
    >
      <AdminFeedbackDock feedback={feedback} onClose={() => setFeedback(null)} />

      {loading && !summary ? (
        <AdminSectionSkeleton title="A carregar o dinheiro em mao" message="Estamos a somar o dinheiro vivo recebido nas tuas entregas." rows={3} />
      ) : loadError && !summary ? (
        <AdminStateCard
          tone="error"
          title="Nao foi possivel carregar o dinheiro em mao"
          message={`${loadError} O valor pode nao ser zero: tenta de novo.`}
          action={<button type="button" onClick={() => void load()} className="admin-button-danger min-h-11 justify-center">Tentar de novo</button>}
        />
      ) : summary ? (
        <div className="space-y-4 sm:space-y-6">
          {summary.overdue ? <OverdueNotice hours={alertHours} /> : null}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <SummaryTile
              label="Em mao"
              value={formatMoney(summary.cashInHand)}
              helper={`${summary.cashInHandCount} ${summary.cashInHandCount === 1 ? "entrega" : "entregas"}`}
              tone={summary.overdue ? "warn" : undefined}
            />
            <SummaryTile
              label="Por confirmar"
              value={formatMoney(summary.pendingConfirmation)}
              helper="Ja transferido, a espera do financeiro"
              tone="muted"
            />
            <div className="col-span-2 lg:col-span-1">
              <SummaryTile
                label="Mais antigo em mao"
                value={summary.oldestCollectedAt ? formatHeldFor(summary.oldestCollectedAt) : "—"}
                helper={`Aviso a partir de ${alertHours}h`}
                tone={summary.overdue ? "warn" : "muted"}
              />
            </div>
          </div>

          {inHand.length === 0 ? (
            <AdminStateCard
              title="Nao tens dinheiro em mao"
              message={pendingHandovers.length > 0
                ? "Todo o dinheiro ja foi transferido. Falta o financeiro confirmar."
                : "Quando receberes dinheiro vivo numa entrega, aparece aqui para transferires para a empresa."}
            />
          ) : (
            <form onSubmit={submit} className="admin-card space-y-4 p-4 sm:p-5" aria-label="Transferir dinheiro para a empresa">
              <div>
                <h2 className="font-[family-name:var(--font-sora)] text-lg font-semibold text-[var(--color-text-primary)]">Transferir para a empresa</h2>
                <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
                  1. Envia o dinheiro para um destes numeros. 2. Escolhe as entregas. 3. Escreve a referencia da transferencia.
                </p>
              </div>

              {accounts && accounts.length > 0 ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {accounts.map((account) => (
                    <div key={`${account.method}-${account.accountNumber}`} className="rounded-[16px] border border-[var(--color-border)] px-3 py-2.5">
                      <p className="text-xs font-semibold text-[var(--color-text-secondary)]">
                        {transferChannelLabel(account.method)}{account.bankName ? ` · ${account.bankName}` : ""}
                      </p>
                      <p className="mt-0.5 break-all text-base font-black text-[var(--color-text-primary)]">{account.accountNumber}</p>
                      {account.accountHolder ? <p className="text-xs text-[var(--color-text-secondary)]">{account.accountHolder}</p> : null}
                    </div>
                  ))}
                </div>
              ) : accountsFailed ? (
                <p className="rounded-[16px] bg-[#FEF2F2] px-3 py-2 text-sm text-[#991B1B]">
                  Nao foi possivel carregar o numero da empresa. Pede-o ao gestor antes de transferir.
                </p>
              ) : accounts ? (
                <p className="rounded-[16px] bg-[#FFFBEB] px-3 py-2 text-sm text-[#92400E]">
                  Nao ha numero da empresa configurado. Pede ao gestor para onde transferir.
                </p>
              ) : null}

              <fieldset className="min-w-0 space-y-2">
                <legend className="mb-2 flex w-full items-center justify-between gap-2 text-sm font-semibold text-[var(--color-text-primary)]">
                  <span>Entregas incluidas</span>
                  <button
                    type="button"
                    className="-my-2 min-h-10 rounded-xl px-2 text-xs font-semibold text-[var(--color-danger)]"
                    onClick={() =>
                      setSelected(selected.size === inHand.length ? new Set() : new Set(inHand.map(cashItemKey)))
                    }
                  >
                    {selected.size === inHand.length ? "Limpar" : "Escolher todas"}
                  </button>
                </legend>
                {inHand.map((payment) => (
                  <CashPaymentLine
                    key={cashItemKey(payment)}
                    payment={payment}
                    selectable
                    checked={selected.has(cashItemKey(payment))}
                    onToggle={() => toggle(cashItemKey(payment))}
                  />
                ))}
              </fieldset>

              <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
                <label className="block text-sm font-semibold text-[var(--color-text-primary)]">
                  Como transferiste
                  <select value={channel} onChange={(event) => setChannel(event.target.value)} className="admin-input mt-1.5 min-h-11 w-full">
                    <option value="">Escolher (opcional)</option>
                    {TRANSFER_CHANNEL_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm font-semibold text-[var(--color-text-primary)]">
                  Referencia da transferencia
                  <input
                    value={reference}
                    onChange={(event) => setReference(event.target.value)}
                    className="admin-input mt-1.5 min-h-11 w-full"
                    maxLength={120}
                    autoComplete="off"
                    placeholder="Ex.: ID da transaccao M-Pesa"
                  />
                </label>
              </div>
              <label className="block text-sm font-semibold text-[var(--color-text-primary)]">
                Nota (opcional)
                <textarea
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  className="admin-input mt-1.5 min-h-[64px] w-full"
                  maxLength={1000}
                />
              </label>

              {formError ? (
                <p role="alert" className="rounded-[16px] bg-[#FEF2F2] px-3 py-2 text-sm text-[#991B1B]">{formError}</p>
              ) : null}

              <button
                type="submit"
                disabled={submitting || selected.size === 0}
                className="admin-button-danger min-h-12 w-full justify-center sm:w-auto"
              >
                {submitting ? "A registar..." : `Registar transferencia de ${formatMoney(selectedTotal)}`}
              </button>
            </form>
          )}

          {pendingHandovers.length > 0 || pastHandovers.length > 0 ? (
            <section className="admin-card space-y-3 p-4 sm:p-5">
              <h2 className="font-[family-name:var(--font-sora)] text-lg font-semibold text-[var(--color-text-primary)]">As tuas transferencias</h2>
              {[...pendingHandovers, ...pastHandovers].map((handover) => (
                <HandoverCard key={handover.id} handover={handover} />
              ))}
            </section>
          ) : null}
        </div>
      ) : null}
    </DeliveryPageFrame>
  );
}

// ───────────────────────────── financeiro: Dinheiro com estafetas ─────────────────────────────

type ReviewState = { handover: CourierCashHandover; action: "confirm" | "reject" } | null;

function financeOrderHref(payment: CourierCashPayment) {
  return payment.orderId ? `/admin/finance/orders/${payment.orderId}` : null;
}

export function FinanceCourierCashView() {
  const { profile } = useAdminAuth();
  const allowed = canManageFinance(profile);
  const roles = getNormalizedRoles(profile);
  const actorEmail = profile?.email ?? null;
  const [holders, setHolders] = useState<CourierCashSummary[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [review, setReview] = useState<ReviewState>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const apply = useCallback((result: LoadResult<CourierCashSummary[]>) => {
    if (result.ok) {
      setHolders(Array.isArray(result.data) ? result.data : []);
      setLoadError("");
    } else {
      setLoadError(result.error);
    }
    setLoading(false);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    apply(await request<CourierCashSummary[]>(HOLDERS_API, "Nao foi possivel carregar o dinheiro com estafetas."));
  }, [apply]);

  useEffect(() => {
    if (!allowed) return;
    let active = true;
    request<CourierCashSummary[]>(HOLDERS_API, "Nao foi possivel carregar o dinheiro com estafetas.").then((result) => {
      if (active) apply(result);
    });
    return () => {
      active = false;
    };
  }, [allowed, apply]);

  const totals = useMemo(() => {
    const list = holders ?? [];
    return {
      inHand: list.reduce((sum, holder) => sum + Number(holder.cashInHand || 0), 0),
      pending: list.reduce((sum, holder) => sum + Number(holder.pendingConfirmation || 0), 0),
      overdue: list.filter((holder) => holder.overdue).length,
    };
  }, [holders]);

  if (!allowed) {
    return <AdminStateCard title="Sem acesso" message="O dinheiro com estafetas e reservado a equipa financeira." tone="error" />;
  }

  /** Transferencia so com dinheiro LEGACY: regras de sempre ("routine"). Com dinheiro de peso: regras do peso. */
  function confirmMode(handover: CourierCashHandover): WeightReconcileMode {
    if (!handoverHasWeightCash(handover)) return "routine";
    return weightReconcileMode(roles, actorEmail, [handover.holderEmail, handover.submittedBy]);
  }

  function openReview(handover: CourierCashHandover, action: "confirm" | "reject") {
    setRejectReason("");
    setReviewError("");
    setReview({ handover, action });
  }

  async function runReview() {
    if (!review) return;
    const { handover, action } = review;
    const reason = rejectReason.trim();
    const intervention = action === "confirm" && confirmMode(handover) === "intervention";
    if (action === "reject" && reason.length < 3) {
      setReviewError("Escreve o motivo da rejeicao (ex.: transferencia nao aparece no extracto).");
      return;
    }
    if (intervention && reason.length < WEIGHT_INTERVENTION_REASON_MIN) {
      setReviewError(`Escreve o motivo da intervencao (minimo ${WEIGHT_INTERVENTION_REASON_MIN} caracteres).`);
      return;
    }
    setPending(true);
    setReviewError("");
    try {
      await adminApiFetch<CourierCashHandover>(`/api/admin/finance/cod-cash/handovers/${handover.id}/${action}`, {
        method: "PATCH",
        body: JSON.stringify(action === "reject" || intervention ? { reason } : {}),
        headers: { "Content-Type": "application/json" },
      });
      setReview(null);
      setFeedback({
        tone: "success",
        message: action === "confirm"
          ? `Recebimento de ${formatMoney(handover.amount)} confirmado. O dinheiro ficou reconciliado.`
          : `Transferencia rejeitada. ${formatMoney(handover.amount)} voltou a contar como em mao do estafeta.`,
      });
      await load();
    } catch (error) {
      setReviewError(getApiErrorMessage(error) || "Nao foi possivel concluir. Tenta de novo.");
    } finally {
      setPending(false);
    }
  }

  const list = holders ?? [];

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.18em] text-[#C2410C]">Finanças</p>
          <h1 className="font-[family-name:var(--font-sora)] text-2xl font-semibold text-[var(--color-text-primary)]">Dinheiro com estafetas</h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Dinheiro vivo recebido nas entregas. Confirma cada transferencia quando a vires na conta da empresa.
          </p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="admin-button-muted min-h-11 justify-center">
          {loading ? "A actualizar..." : "Actualizar"}
        </button>
      </div>

      <AdminFeedbackDock feedback={feedback} onClose={() => setFeedback(null)} />

      {loading && holders === null ? (
        <AdminSectionSkeleton title="A carregar o dinheiro com estafetas" message="Estamos a somar o dinheiro vivo por estafeta." rows={3} />
      ) : loadError && holders === null ? (
        <AdminStateCard
          tone="error"
          title="Nao foi possivel carregar o dinheiro com estafetas"
          message={`${loadError} A lista pode nao estar vazia: tenta de novo.`}
          action={<button type="button" onClick={() => void load()} className="admin-button-danger min-h-11 justify-center">Tentar de novo</button>}
        />
      ) : (
        <>
          {loadError ? (
            <p role="alert" className="rounded-[16px] bg-[#FEF2F2] px-3 py-2 text-sm text-[#991B1B]">
              {loadError} Os valores abaixo podem estar desactualizados.
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <SummaryTile label="Em mao dos estafetas" value={formatMoney(totals.inHand)} />
            <SummaryTile label="Transferido, por confirmar" value={formatMoney(totals.pending)} tone="muted" />
            <div className="col-span-2 lg:col-span-1">
              <SummaryTile
                label={`Com dinheiro ha mais de ${COURIER_CASH_ALERT_HOURS}h`}
                value={`${totals.overdue} ${totals.overdue === 1 ? "estafeta" : "estafetas"}`}
                tone={totals.overdue > 0 ? "warn" : "muted"}
              />
            </div>
          </div>

          {list.length === 0 ? (
            <AdminStateCard title="Nenhum dinheiro com estafetas" message="Nao ha dinheiro vivo por transferir nem transferencias por confirmar." />
          ) : (
            <div className="grid gap-4">
              {list.map((holder) => {
                const pendingHandovers = holder.handovers.filter((handover) => handover.status === "SUBMITTED");
                return (
                  <section key={holder.holderEmail} className="admin-card space-y-3 p-4 sm:p-5" aria-label={`Dinheiro de ${holder.holderName ?? holder.holderEmail}`}>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <h2 className="truncate font-[family-name:var(--font-sora)] text-lg font-semibold text-[var(--color-text-primary)]">
                          {holder.holderName ?? holder.holderEmail}
                        </h2>
                        {holder.holderName ? <p className="truncate text-xs text-[var(--color-text-secondary)]">{holder.holderEmail}</p> : null}
                      </div>
                      {holder.overdue ? (
                        <span className="inline-flex w-fit rounded-full bg-[#FEE2E2] px-2.5 py-1 text-xs font-semibold text-[#991B1B]">
                          Ha mais de {holder.alertHours ?? COURIER_CASH_ALERT_HOURS}h com dinheiro
                        </span>
                      ) : null}
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-sm">
                      <div className="rounded-[14px] bg-[var(--color-background-secondary)] px-3 py-2">
                        <p className="text-xs text-[var(--color-text-secondary)]">Em mao</p>
                        <p className="font-black text-[var(--color-text-primary)]">{formatMoney(holder.cashInHand)}</p>
                        <p className="text-xs text-[var(--color-text-secondary)]">
                          {holder.cashInHandCount} {holder.cashInHandCount === 1 ? "entrega" : "entregas"}
                          {holder.oldestCollectedAt ? ` · ${formatHeldFor(holder.oldestCollectedAt)}` : ""}
                        </p>
                      </div>
                      <div className="rounded-[14px] bg-[var(--color-background-secondary)] px-3 py-2">
                        <p className="text-xs text-[var(--color-text-secondary)]">Por confirmar</p>
                        <p className="font-black text-[var(--color-text-primary)]">{formatMoney(holder.pendingConfirmation)}</p>
                        <p className="text-xs text-[var(--color-text-secondary)]">
                          {pendingHandovers.length} {pendingHandovers.length === 1 ? "transferencia" : "transferencias"}
                        </p>
                      </div>
                    </div>

                    {pendingHandovers.map((handover) => {
                      const canConfirm = confirmMode(handover) !== null;
                      return (
                        <div key={handover.id} className="space-y-2">
                          <HandoverCard handover={handover} orderHref={financeOrderHref} />
                          {!canConfirm ? (
                            <p className="rounded-[14px] bg-[var(--color-background-secondary)] px-3 py-2 text-xs text-[var(--color-text-secondary)]">
                              Inclui dinheiro da cobranca por peso: so outra pessoa das Financas pode confirmar esta transferencia.
                            </p>
                          ) : null}
                          <div className={canConfirm ? "grid grid-cols-2 gap-2 sm:flex sm:justify-end" : "flex justify-end"}>
                            <button type="button" className="admin-button-muted min-h-11 justify-center" onClick={() => openReview(handover, "reject")}>
                              Rejeitar
                            </button>
                            {canConfirm ? (
                              <button type="button" className="admin-button-danger min-h-11 justify-center" onClick={() => openReview(handover, "confirm")}>
                                Confirmar recebimento
                              </button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}

                    {holder.inHand.length > 0 ? (
                      <details className="rounded-[16px] border border-[var(--color-border)] px-3 py-2">
                        <summary className="cursor-pointer text-sm font-semibold text-[var(--color-text-primary)]">
                          Ver dinheiro ainda em mao ({holder.inHand.length})
                        </summary>
                        <div className="mt-2 space-y-1.5">
                          {holder.inHand.map((payment) => (
                            <CashPaymentLine key={cashItemKey(payment)} payment={payment} orderHref={financeOrderHref(payment)} />
                          ))}
                        </div>
                      </details>
                    ) : null}
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}

      <AdminConfirmDialog
        open={review !== null}
        title={review?.action === "reject" ? "Rejeitar transferencia" : "Confirmar recebimento"}
        message={review
          ? review.action === "reject"
            ? `Nao encontraste ${formatMoney(review.handover.amount)} (ref. ${review.handover.transferReference}) na conta da empresa? O dinheiro volta a contar como em mao do estafeta.`
            : `Confirmas que ${formatMoney(review.handover.amount)} (ref. ${review.handover.transferReference}) entrou na conta da empresa? ${review.handover.paymentCount === 1 ? "O pagamento fica reconciliado." : `Os ${review.handover.paymentCount} pagamentos ficam reconciliados.`}`
          : ""}
        confirmLabel={review?.action === "reject" ? "Rejeitar" : "Confirmar"}
        danger={review?.action === "reject"}
        pending={pending}
        onConfirm={() => void runReview()}
        onCancel={() => {
          if (!pending) setReview(null);
        }}
      >
        {review?.action === "confirm" && confirmMode(review.handover) === "intervention" ? (
          <label className="mt-3 block text-sm font-semibold text-[var(--color-text-primary)]">
            Motivo da intervencao
            <span className="mt-1 block text-xs font-normal text-[var(--color-text-secondary)]">
              Esta transferencia inclui dinheiro da cobranca por peso, que e tarefa das Financas. Como SUPER_ADMIN, fica
              registado como intervencao excepcional (minimo {WEIGHT_INTERVENTION_REASON_MIN} caracteres).
            </span>
            <textarea
              value={rejectReason}
              onChange={(event) => setRejectReason(event.target.value)}
              className="admin-input mt-1.5 min-h-[72px] w-full"
              maxLength={1000}
              placeholder="Ex.: Financas ausentes no fecho do mes"
            />
          </label>
        ) : null}
        {review?.action === "reject" ? (
          <label className="mt-3 block text-sm font-semibold text-[var(--color-text-primary)]">
            Motivo
            <textarea
              value={rejectReason}
              onChange={(event) => setRejectReason(event.target.value)}
              className="admin-input mt-1.5 min-h-[72px] w-full"
              maxLength={1000}
              placeholder="Ex.: transferencia nao aparece no extracto"
            />
          </label>
        ) : null}
        {reviewError ? (
          <p role="alert" className="mt-3 rounded-[14px] bg-[#FEF2F2] px-3 py-2 text-sm text-[#991B1B]">{reviewError}</p>
        ) : null}
      </AdminConfirmDialog>
    </div>
  );
}
