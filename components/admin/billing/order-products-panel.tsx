"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import {
  ActionDialog,
  EmptyNote,
  Fact,
  StatusPill,
  billingWrite,
  dateTime,
  money,
  primaryButton,
  smallButton,
  type ActionRequest,
} from "@/components/admin/billing/ui";
import { AdminBanner, AdminFeedbackDock, AdminSectionSkeleton } from "@/components/admin/feedback-state";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { adminApiFetch, getApiErrorMessage } from "@/lib/admin/api-client";
import { reasonLabel, type OrderLine, type PriceAdjustment, type SupplementaryCharge } from "@/lib/admin/billing";
import { quoteShippingLabel } from "@/lib/admin/quote-weight";
import { canManageFinance, canManageOrders } from "@/lib/admin/permissions";

const API = "/api/admin/billing/orders";

type Loaded = { lines: OrderLine[]; adjustments: PriceAdjustment[]; charges: SupplementaryCharge[]; errors: string[] };

function percent(value: number | string | null) {
  if (value === null || value === undefined || value === "") return "--";
  const parsed = Number(value);
  return Number.isFinite(parsed) ? `${parsed > 0 ? "+" : ""}${parsed.toFixed(2)}%` : "--";
}

/**
 * Produtos (linhas) de uma encomenda por link, com o preco de cada um na cotacao activa, as mudancas de
 * preco do fornecedor e as cobrancas adicionais. As regras (3%, prazos, quem pode alterar) sao do backend.
 */
export function OrderProductsPanel({
  orderId,
  onChanged,
  weightBilled = false,
}: {
  orderId: string | number;
  onChanged?: () => void;
  /** Fase 3.12: encomenda por peso (sem comissão; o envio é a entrega da loja oficial). */
  weightBilled?: boolean;
}) {
  const { profile } = useAdminAuth();
  const canEdit = canManageOrders(profile);
  const finance = canManageFinance(profile);
  const [data, setData] = useState<Loaded | null>(null);
  const [fatal, setFatal] = useState("");
  const [dialog, setDialog] = useState<ActionRequest | null>(null);
  const [notice, setNotice] = useState("");

  const fetchAll = useCallback(async (): Promise<{ fatal: string; data: Loaded | null }> => {
    const results = await Promise.allSettled([
      adminApiFetch<OrderLine[]>(`${API}/${orderId}/external-lines`),
      adminApiFetch<PriceAdjustment[]>(`${API}/${orderId}/price-adjustments`),
      adminApiFetch<SupplementaryCharge[]>(`${API}/${orderId}/supplementary-charges`),
    ]);
    const errors = results
      .filter((result): result is PromiseRejectedResult => result.status === "rejected")
      .map((result) => getApiErrorMessage(result.reason));
    if (results[0].status === "rejected") {
      return { fatal: errors[0] ?? "Não foi possível carregar os produtos.", data: null };
    }
    return {
      fatal: "",
      data: {
        lines: results[0].value ?? [],
        adjustments: results[1].status === "fulfilled" ? results[1].value ?? [] : [],
        charges: results[2].status === "fulfilled" ? results[2].value ?? [] : [],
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
    let active = true;
    fetchAll().then((next) => {
      if (active) apply(next);
    });
    return () => {
      active = false;
    };
  }, [apply, fetchAll]);

  const [successMessage, setSuccessMessage] = useState("");
  function ask(request: ActionRequest, success: string) {
    setNotice("");
    setSuccessMessage(success);
    setDialog(request);
  }
  function done() {
    setDialog(null);
    setNotice(successMessage);
    void load();
    onChanged?.();
  }

  const lineFields = (line?: OrderLine) => [
    { name: "link", label: "Link do produto", initial: line?.link ?? "", hint: "Tem de começar por http:// ou https://." },
    { name: "store", label: "Loja", initial: line?.store ?? "" },
    { name: "quantity", label: "Quantidade", kind: "number" as const, required: true, initial: String(line?.quantity ?? 1) },
    { name: "description", label: "Descrição (cor, tamanho, modelo)", kind: "textarea" as const, initial: line?.description ?? "" },
  ];
  const lineBody = (values: Record<string, string>) => ({
    link: values.link?.trim() || null,
    store: values.store?.trim() || null,
    quantity: Number(values.quantity),
    description: values.description?.trim() || null,
  });

  function addLine() {
    ask({
      title: "Adicionar produto",
      message: "Só é possível alterar os produtos antes de o cliente aprovar a cotação. Depois de alterar, a cotação tem de ser actualizada.",
      confirmLabel: "Adicionar produto",
      fields: lineFields(),
      submit: (values) => billingWrite(`${API}/${orderId}/external-lines`, "POST", lineBody(values)),
    }, "Produto adicionado.");
  }

  function editLine(line: OrderLine) {
    ask({
      title: `Editar produto ${line.lineNo}`,
      message: "Só é possível alterar os produtos antes de o cliente aprovar a cotação.",
      confirmLabel: "Guardar produto",
      fields: lineFields(line),
      submit: (values) => billingWrite(`${API}/${orderId}/external-lines/${line.id}`, "PUT", lineBody(values)),
    }, "Produto actualizado.");
  }

  function removeLine(line: OrderLine) {
    ask({
      title: `Remover produto ${line.lineNo}`,
      message: "O produto deixa de fazer parte da encomenda. Não é possível remover o único produto: nesse caso cancele a encomenda.",
      confirmLabel: "Remover produto",
      danger: true,
      fields: [{ name: "reason", label: "Motivo", kind: "textarea", required: true, hint: "Mínimo 5 caracteres." }],
      submit: (values) => billingWrite(`${API}/${orderId}/external-lines/${line.id}/remove`, "POST", { reason: values.reason }),
    }, "Produto removido.");
  }

  function recordSupplierPrice(line: OrderLine) {
    ask({
      title: `Novo preço do fornecedor — produto ${line.lineNo}`,
      message: `Preço cotado: ${money(line.price?.unitPriceOrigin ?? null, line.price?.currency ?? "")} por unidade. Até 3% de subida a ShopeeMz suporta; acima disso o cliente escolhe pagar a diferença ou retirar o produto; uma descida beneficia o cliente. O sistema aplica a regra sozinho.`,
      confirmLabel: "Registar preço",
      fields: [
        { name: "newUnitPrice", label: `Novo preço unitário (${line.price?.currency ?? "moeda da cotação"})`, kind: "number", required: true },
        { name: "note", label: "Nota interna", kind: "textarea" },
      ],
      submit: (values) =>
        billingWrite(`${API}/${orderId}/price-adjustments`, "POST", {
          lineId: line.id,
          newUnitPrice: Number(values.newUnitPrice),
          note: values.note?.trim() || null,
        }),
    }, "Mudança de preço registada.");
  }

  return (
    <section className="admin-card p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-[family-name:var(--font-sora)] text-lg font-semibold text-[var(--color-text-primary)]">Produtos e preços</h2>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">Cada produto da encomenda, com o preço na cotação activa.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {finance ? <Link href={`/admin/finance/orders/${orderId}`} className={smallButton}>Ficha financeira</Link> : null}
          {canEdit ? <button type="button" className={primaryButton} onClick={addLine}>Adicionar produto</button> : null}
        </div>
      </div>

      <div className="mt-4 space-y-3">
        <AdminFeedbackDock feedback={notice ? { tone: "success", message: notice } : null} onClose={() => setNotice("")} />
        {fatal ? (
          <div className="space-y-2">
            <AdminBanner tone="error" message={fatal} />
            <button type="button" className={smallButton} onClick={() => void load()}>Tentar novamente</button>
          </div>
        ) : !data ? <AdminSectionSkeleton /> : (
          <>
            {data.errors.map((message) => <AdminBanner key={message} tone="error" message={`Parte da informação não carregou: ${message}`} />)}
            {data.lines.length === 0 ? <EmptyNote>Esta encomenda não tem produtos registados.</EmptyNote> : (
              <ul className="space-y-3">
                {data.lines.map((line) => {
                  const active = line.status === "ACTIVE";
                  return (
                    <li key={line.id} className={`rounded-2xl border border-[var(--color-border)] p-4 ${active ? "" : "opacity-70"}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold">Produto {line.lineNo}{line.store ? ` · ${line.store}` : ""}</p>
                        <StatusPill status={line.status} />
                      </div>
                      {line.description ? <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{line.description}</p> : null}
                      {line.link ? (
                        <a href={line.link} target="_blank" rel="noopener noreferrer" className="mt-1 block break-all text-sm text-[var(--color-danger)] underline">
                          {line.link}
                        </a>
                      ) : null}
                      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
                        <Fact label="Quantidade">{line.quantity}</Fact>
                        <Fact label="Preço unitário">{line.price ? money(line.price.unitPriceOrigin, line.price.currency ?? "") : "Sem preço por produto"}</Fact>
                        <Fact label="Produto (MZN)">{money(line.price?.productAmountMzn ?? null)}</Fact>
                        <Fact label="Total do produto (MZN)"><strong>{money(line.price?.totalMzn ?? null)}</strong></Fact>
                      </div>
                      {line.price ? (
                        <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
                          {quoteShippingLabel(weightBilled, "Envio")} {money(line.price.shippingMzn)} · risco {money(line.price.riskMzn)} · alfândega {money(line.price.customsMzn)}
                          {weightBilled ? "" : ` · comissão ${money(line.price.commissionMzn)}`} · urgência {money(line.price.urgentMzn)} · cotação v{line.price.pricingVersion ?? "--"}
                        </p>
                      ) : null}
                      {line.removalReason ? <p className="mt-2 text-xs text-[var(--color-text-secondary)]">Removido em {dateTime(line.removedAt)}: {line.removalReason}</p> : null}
                      {canEdit && active ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button type="button" className={smallButton} onClick={() => editLine(line)}>Editar</button>
                          <button type="button" className={smallButton} onClick={() => recordSupplierPrice(line)}>Registar preço do fornecedor</button>
                          <button type="button" className={smallButton} onClick={() => removeLine(line)}>Remover</button>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}

            {data.adjustments.length > 0 ? (
              <div>
                <h3 className="mt-2 text-sm font-semibold">Mudanças de preço do fornecedor</h3>
                <ul className="mt-2 space-y-2">
                  {data.adjustments.map((adjustment) => (
                    <li key={adjustment.id} className="rounded-xl bg-[var(--color-background-tertiary)] p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold">
                          Produto {adjustment.lineNo}: {money(adjustment.oldUnitPriceOrigin, adjustment.currency ?? "")} → {money(adjustment.newUnitPriceOrigin, adjustment.currency ?? "")} ({percent(adjustment.changePercent)})
                        </p>
                        <StatusPill status={adjustment.outcome} />
                      </div>
                      <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                        Diferença {money(adjustment.differenceMzn)} · registado por {adjustment.createdBy ?? "--"} em {dateTime(adjustment.createdAt)}
                        {adjustment.decisionDeadline ? ` · cliente decide até ${dateTime(adjustment.decisionDeadline)}` : ""}
                        {adjustment.decidedAt ? ` · decidido em ${dateTime(adjustment.decidedAt)}` : ""}
                      </p>
                      {adjustment.note ? <p className="mt-1 text-xs text-[var(--color-text-secondary)]">Nota: {adjustment.note}</p> : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {data.charges.length > 0 ? (
              <div>
                <h3 className="mt-2 text-sm font-semibold">Cobranças adicionais</h3>
                <ul className="mt-2 space-y-2">
                  {data.charges.map((charge) => (
                    <li key={charge.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--color-background-tertiary)] p-3 text-sm">
                      <span>
                        N.º {charge.chargeNo} · {money(charge.amount, charge.currency ?? "MZN")} · {reasonLabel(charge.reasonType)}
                        {charge.lineNo ? ` (produto ${charge.lineNo})` : ""} · prazo {dateTime(charge.dueAt)}
                      </span>
                      <StatusPill status={charge.status} />
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
                  A compra no fornecedor fica bloqueada enquanto houver uma cobrança por liquidar ou uma decisão do cliente pendente.
                  {finance ? " Os comprovativos analisam-se na ficha financeira." : " Os comprovativos são analisados pela equipa financeira."}
                </p>
              </div>
            ) : null}
          </>
        )}
      </div>

      <ActionDialog request={dialog} onClose={() => setDialog(null)} onDone={done} />
    </section>
  );
}
