"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { EmptyNote, Fact, Section, StatusPill, dateTime, money, primaryButton, smallButton } from "@/components/admin/billing/ui";
import { AdminBanner, AdminSectionSkeleton, AdminStateCard } from "@/components/admin/feedback-state";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { adminApiFetch, getApiErrorMessage } from "@/lib/admin/api-client";
import {
  APPROVAL_KINDS,
  approvalKindMeta,
  approvalsQuery,
  type ApprovalFilters,
  type ApprovalItem,
  type Page,
} from "@/lib/admin/billing";
import { canManageFinance } from "@/lib/admin/permissions";

const API = "/api/admin/billing/finance/approvals";
const PAGE_SIZE = 20;

const EMPTY_FILTERS: ApprovalFilters = { kind: "", q: "", from: "", to: "", overdue: false, page: 0, size: PAGE_SIZE };

type Loaded = { page: Page<ApprovalItem> | null; summary: Record<string, number> | null; error: string };

async function fetchQueue(filters: ApprovalFilters): Promise<Loaded> {
  const [pageResult, summaryResult] = await Promise.allSettled([
    adminApiFetch<Page<ApprovalItem>>(`${API}?${approvalsQuery(filters)}`),
    adminApiFetch<Record<string, number>>(`${API}/summary`),
  ]);
  return {
    page: pageResult.status === "fulfilled" ? pageResult.value : null,
    summary: summaryResult.status === "fulfilled" ? summaryResult.value : null,
    error: pageResult.status === "rejected" ? getApiErrorMessage(pageResult.reason) : "",
  };
}

/**
 * Fila central da equipa financeira. Só mostra e filtra: as decisões (aprovar, rejeitar, rever) tomam-se na ficha
 * financeira da encomenda, onde o backend aplica as regras D4, a separação de funções e a idempotência.
 */
export function FinanceApprovalsView() {
  const { profile } = useAdminAuth();
  const allowed = canManageFinance(profile);
  const [filters, setFilters] = useState<ApprovalFilters>(EMPTY_FILTERS);
  const [draft, setDraft] = useState({ q: "", from: "", to: "" });
  const [data, setData] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!allowed) return;
    let active = true;
    fetchQueue(filters).then((next) => {
      if (!active) return;
      setData(next);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [allowed, filters]);

  const change = useCallback((patch: Partial<ApprovalFilters>) => {
    setLoading(true);
    setFilters((current) => ({ ...current, page: 0, ...patch }));
  }, []);

  if (!allowed) {
    return <AdminStateCard title="Sem acesso" message="As pendências financeiras são reservadas à equipa financeira." tone="error" />;
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    change({ q: draft.q, from: draft.from, to: draft.to });
  }

  function clear() {
    setDraft({ q: "", from: "", to: "" });
    change({ ...EMPTY_FILTERS });
  }

  const summary = data?.summary ?? null;
  const total = summary ? Object.values(summary).reduce((sum, value) => sum + Number(value || 0), 0) : null;
  const page = data?.page ?? null;
  const items = page?.content ?? [];
  const filtered = Boolean(filters.kind || filters.q || filters.from || filters.to || filters.overdue);

  return (
    <div className="space-y-4 sm:space-y-6">
      <div>
        <p className="text-xs font-black uppercase tracking-[0.18em] text-[#C2410C]">Finanças</p>
        <h1 className="font-[family-name:var(--font-sora)] text-2xl font-semibold text-[var(--color-text-primary)]">Pendências financeiras</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Tudo o que espera uma decisão ou um pagamento, de todas as encomendas. Abra a ficha financeira para decidir.
        </p>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Tipo de pendência">
        <button
          type="button"
          role="tab"
          aria-selected={filters.kind === ""}
          className={filters.kind === "" ? primaryButton : smallButton}
          onClick={() => change({ kind: "" })}
        >
          Todas{total !== null ? ` (${total})` : ""}
        </button>
        {APPROVAL_KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            role="tab"
            aria-selected={filters.kind === kind}
            className={filters.kind === kind ? primaryButton : smallButton}
            onClick={() => change({ kind })}
          >
            {approvalKindMeta(kind).label}{summary ? ` (${summary[kind] ?? 0})` : ""}
          </button>
        ))}
      </div>

      <Section title="Filtros" description="A pesquisa e os filtros são aplicados no servidor, sobre todas as pendências.">
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-sm lg:col-span-2">
            <span className="font-semibold">Encomenda ou cliente</span>
            <input
              className="admin-input mt-1.5 block w-full"
              placeholder="Referência da encomenda ou nome do cliente"
              maxLength={120}
              value={draft.q}
              onChange={(event) => setDraft((current) => ({ ...current, q: event.target.value }))}
            />
          </label>
          <label className="text-sm">
            <span className="font-semibold">Desde</span>
            <input type="date" className="admin-input mt-1.5 block w-full" value={draft.from} onChange={(event) => setDraft((current) => ({ ...current, from: event.target.value }))} />
          </label>
          <label className="text-sm">
            <span className="font-semibold">Até</span>
            <input type="date" className="admin-input mt-1.5 block w-full" value={draft.to} onChange={(event) => setDraft((current) => ({ ...current, to: event.target.value }))} />
          </label>
          <div className="flex items-end gap-2">
            <button type="submit" className={primaryButton}>Filtrar</button>
            <button type="button" className={smallButton} onClick={clear} disabled={!filtered && !draft.q && !draft.from && !draft.to}>Limpar</button>
          </div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2 lg:col-span-5">
            <input type="checkbox" checked={filters.overdue} onChange={(event) => change({ overdue: event.target.checked })} />
            <span>Só com o prazo vencido (pagamento da cobrança ou revisão posterior D4)</span>
          </label>
        </form>
      </Section>

      <Section
        title={page ? `${page.totalElements} pendência(s)${filtered ? " com estes filtros" : ""}` : "Pendências"}
        action={<button type="button" className={smallButton} disabled={loading} onClick={() => change({ page: filters.page })}>{loading ? "A actualizar…" : "Actualizar"}</button>}
      >
        {!data ? <AdminSectionSkeleton /> : data.error ? <AdminBanner tone="error" message={data.error} /> : items.length === 0 ? (
          <EmptyNote>{filtered ? "Nenhuma pendência corresponde a estes filtros." : "Não há pendências financeiras."}</EmptyNote>
        ) : (
          <>
            <ul className="space-y-3" aria-busy={loading}>
              {items.map((item) => {
                const meta = approvalKindMeta(item.kind);
                return (
                  <li key={`${item.kind}-${item.id}`} className="rounded-2xl border border-[var(--color-border)] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold">
                        {meta.action} · {money(item.amount, item.currency ?? "MZN")}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        {item.overdue ? <StatusPill status="EXPIRED" label="Prazo vencido" /> : null}
                        <StatusPill status={item.status} />
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-5">
                      <Fact label="Encomenda">{item.orderCode || `#${item.orderId}`}</Fact>
                      <Fact label="Cliente">{item.customerName || "--"}</Fact>
                      <Fact label="Data">{dateTime(item.createdAt)}</Fact>
                      <Fact label={meta.responsible}>{item.responsible || "--"}</Fact>
                      <Fact label="Prazo">{item.dueAt ? dateTime(item.dueAt) : "--"}</Fact>
                    </div>
                    {item.detail && item.kind !== "CHARGE" ? (
                      <p className="mt-2 break-words text-sm text-[var(--color-text-secondary)]">{item.detail}</p>
                    ) : null}
                    <div className="mt-3">
                      <Link className={primaryButton} href={`/admin/finance/orders/${item.orderId}`}>Abrir ficha financeira</Link>
                    </div>
                  </li>
                );
              })}
            </ul>
            {page && page.totalPages > 1 ? (
              <div className="mt-3 flex items-center justify-between text-sm text-[var(--color-text-secondary)]">
                <button type="button" className={smallButton} disabled={loading || filters.page <= 0} onClick={() => change({ page: filters.page - 1 })}>Anterior</button>
                <span>Página {filters.page + 1} de {page.totalPages}</span>
                <button type="button" className={smallButton} disabled={loading || filters.page >= page.totalPages - 1} onClick={() => change({ page: filters.page + 1 })}>Seguinte</button>
              </div>
            ) : null}
          </>
        )}
      </Section>
    </div>
  );
}
