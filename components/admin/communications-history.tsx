"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { EmptyNote, Fact, Section, StatusPill, dateTime, primaryButton, smallButton } from "@/components/admin/billing/ui";
import { AdminBanner, AdminSectionSkeleton } from "@/components/admin/feedback-state";
import { adminApiFetch, getApiErrorMessage } from "@/lib/admin/api-client";
import {
  ADMIN_ACTION_KINDS,
  DISPATCH_CHANNELS,
  DISPATCH_FILTER_STATUSES,
  adminActionLabel,
  dayBoundary,
  dispatchHistoryText,
  dispatchSearch,
  reasonLabel,
  statusMeta,
  type CommunicationAdminAction,
  type DispatchDetail,
  type DispatchFilters,
  type DispatchItem,
  type OutboxEventItem,
  type Page,
} from "@/lib/admin/billing";

const API = "/api/super-admin/communications";
const PAGE_SIZE = 25;

const EMPTY: DispatchFilters = { status: "", channel: "", eventType: "", recipient: "", from: "", to: "", page: 0, size: PAGE_SIZE };

type Result =
  | { target: "dispatches"; page: Page<DispatchItem> | null; error: string }
  | { target: "events"; page: Page<OutboxEventItem> | null; error: string };

async function fetchDispatches(filters: DispatchFilters): Promise<Result> {
  const { target, query } = dispatchSearch(filters);
  try {
    if (target === "events") {
      return { target, page: await adminApiFetch<Page<OutboxEventItem>>(`${API}/outbox/events?${query}`), error: "" };
    }
    return { target, page: await adminApiFetch<Page<DispatchItem>>(`${API}/dispatches?${query}`), error: "" };
  } catch (failure) {
    return { target, page: null, error: getApiErrorMessage(failure) } as Result;
  }
}

function Pager({ page, pages, disabled, onChange }: { page: number; pages: number; disabled: boolean; onChange: (page: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className="mt-3 flex items-center justify-between text-sm text-[var(--color-text-secondary)]">
      <button type="button" className={smallButton} disabled={disabled || page <= 0} onClick={() => onChange(page - 1)}>Anterior</button>
      <span>Página {page + 1} de {pages}</span>
      <button type="button" className={smallButton} disabled={disabled || page >= pages - 1} onClick={() => onChange(page + 1)}>Seguinte</button>
    </div>
  );
}

function DispatchDetailPanel({ dispatchId, onClose }: { dispatchId: number; onClose: () => void }) {
  const [state, setState] = useState<{ detail: DispatchDetail | null; error: string } | null>(null);

  useEffect(() => {
    let active = true;
    adminApiFetch<DispatchDetail>(`${API}/dispatches/${dispatchId}`)
      .then((detail) => {
        if (active) setState({ detail, error: "" });
      })
      .catch((failure) => {
        if (active) setState({ detail: null, error: getApiErrorMessage(failure) });
      });
    return () => {
      active = false;
    };
  }, [dispatchId]);

  if (!state) return <div className="mt-3"><AdminSectionSkeleton /></div>;
  if (state.error || !state.detail) return <div className="mt-3"><AdminBanner tone="error" message={state.error || "Envio não encontrado."} /></div>;
  const { detail } = state;

  return (
    <div className="mt-3 space-y-3 rounded-2xl bg-[var(--color-background-tertiary)] p-4 text-sm">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Fact label="Modelo">{detail.dispatch.templateKey} {detail.templateVersion ?? ""}</Fact>
        <Fact label="Origem">{detail.triggerSource ?? "--"}</Fact>
        <Fact label="Fornecedor">{detail.provider ?? "--"}{detail.responseCode ? ` · código ${detail.responseCode}` : ""}</Fact>
        <Fact label="Próxima tentativa">{detail.nextRetryAt ? dateTime(detail.nextRetryAt) : "--"}</Fact>
        <Fact label="Resultado desconhecido">{detail.uncertainCount > 0 ? `${detail.uncertainCount} vez(es)` : "Nunca"}</Fact>
        <Fact label="Possível duplicado">{detail.possibleDuplicate ? "Sim" : "Não"}</Fact>
        <Fact label="Reenvio manual">{detail.dispatch.manualResend ? `Sim, pedido por ${detail.requestedBy ?? "--"}` : "Não"}</Fact>
        <Fact label="Motivo de não envio">{detail.dispatch.skipReason ? reasonLabel(detail.dispatch.skipReason) : "--"}</Fact>
      </div>
      {detail.dispatch.lastError ? <p className="break-words text-[var(--color-danger)]">Motivo da falha: {detail.dispatch.lastError}</p> : null}
      {detail.resendReason ? <p className="break-words">Motivo do reenvio: {detail.resendReason}</p> : null}
      {detail.reviewedBy ? (
        <p className="break-words">
          Decisão de {detail.reviewedBy} em {dateTime(detail.reviewedAt)}: {adminActionLabel(`REVIEW_${detail.dispatch.reviewAction}`)}
          {detail.reviewNote ? ` — ${detail.reviewNote}` : ""}
        </p>
      ) : null}

      <div>
        <p className="font-semibold">Histórico de tentativas e estados</p>
        {detail.history.length === 0 ? (
          <p className="mt-1 text-[var(--color-text-secondary)]">
            Sem histórico detalhado: este envio é anterior ao registo de tentativas. Mostra-se apenas o estado actual ({detail.dispatch.attemptCount} tentativa(s)).
          </p>
        ) : (
          <ol className="mt-2 space-y-2">
            {detail.history.map((entry) => (
              <li key={entry.id} className="border-l-2 border-[var(--color-border)] pl-3">
                <p className="font-medium">{dispatchHistoryText(entry)} · tentativa {entry.attemptCount}</p>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  {dateTime(entry.occurredAt)}{entry.actor ? ` · ${entry.actor}` : ""}{entry.responseCode ? ` · código ${entry.responseCode}` : ""}
                </p>
                {entry.lastError ? <p className="break-words text-xs text-[var(--color-danger)]">{entry.lastError}</p> : null}
                {entry.note ? <p className="break-words text-xs text-[var(--color-text-secondary)]">{entry.note}</p> : null}
              </li>
            ))}
          </ol>
        )}
      </div>

      {detail.related.length > 0 ? (
        <div>
          <p className="font-semibold">Outros envios do mesmo evento, canal e modelo</p>
          <ul className="mt-1 space-y-1 text-[var(--color-text-secondary)]">
            {detail.related.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-2">
                <span>Envio #{item.id} · {dateTime(item.createdAt)}{item.manualResend ? " · reenvio manual" : ""}</span>
                <StatusPill status={item.status} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <button type="button" className={smallButton} onClick={onClose}>Fechar detalhe</button>
    </div>
  );
}

/** Consulta dos envios individuais (e dos eventos DEAD do outbox). Só leitura: nada aqui envia mensagens. */
export function DispatchExplorer() {
  const [filters, setFilters] = useState<DispatchFilters>(EMPTY);
  const [draft, setDraft] = useState({ eventType: "", recipient: "", from: "", to: "" });
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    fetchDispatches(filters).then((next) => {
      if (!active) return;
      setResult(next);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [filters]);

  const change = useCallback((patch: Partial<DispatchFilters>) => {
    setLoading(true);
    setOpen(null);
    setFilters((current) => ({ ...current, page: 0, ...patch }));
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    change({ eventType: draft.eventType, recipient: draft.recipient, from: draft.from, to: draft.to });
  }

  const dead = filters.status === "DEAD";
  const page = result?.page ?? null;

  return (
    <Section
      title="Envios individuais"
      description="Todas as mensagens registadas, mais recentes primeiro. Os endereços aparecem sempre mascarados."
      action={<button type="button" className={smallButton} disabled={loading} onClick={() => change({ page: filters.page })}>{loading ? "A actualizar…" : "Actualizar"}</button>}
    >
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <label className="text-sm">
          <span className="font-semibold">Estado</span>
          <select className="admin-input mt-1.5 block w-full" value={filters.status} onChange={(event) => change({ status: event.target.value })}>
            <option value="">Todos</option>
            {DISPATCH_FILTER_STATUSES.map((status) => <option key={status} value={status}>{status} — {statusMeta(status).label}</option>)}
          </select>
        </label>
        <label className="text-sm">
          <span className="font-semibold">Canal</span>
          <select className="admin-input mt-1.5 block w-full" value={filters.channel} disabled={dead} onChange={(event) => change({ channel: event.target.value })}>
            <option value="">Todos</option>
            {DISPATCH_CHANNELS.map((channel) => <option key={channel} value={channel}>{channel}</option>)}
          </select>
        </label>
        <label className="text-sm">
          <span className="font-semibold">Tipo de evento</span>
          <input className="admin-input mt-1.5 block w-full" placeholder="ex.: REFUND_APPROVED" maxLength={80} value={draft.eventType} onChange={(event) => setDraft((current) => ({ ...current, eventType: event.target.value }))} />
        </label>
        <label className="text-sm">
          <span className="font-semibold">Destinatário</span>
          <input className="admin-input mt-1.5 block w-full" placeholder="email ou número" maxLength={120} disabled={dead} value={draft.recipient} onChange={(event) => setDraft((current) => ({ ...current, recipient: event.target.value }))} />
        </label>
        <label className="text-sm">
          <span className="font-semibold">Desde</span>
          <input type="date" className="admin-input mt-1.5 block w-full" value={draft.from} onChange={(event) => setDraft((current) => ({ ...current, from: event.target.value }))} />
        </label>
        <label className="text-sm">
          <span className="font-semibold">Até</span>
          <input type="date" className="admin-input mt-1.5 block w-full" value={draft.to} onChange={(event) => setDraft((current) => ({ ...current, to: event.target.value }))} />
        </label>
        <div className="flex gap-2 sm:col-span-2 lg:col-span-6">
          <button type="submit" className={primaryButton}>Filtrar</button>
          <button type="button" className={smallButton} onClick={() => { setDraft({ eventType: "", recipient: "", from: "", to: "" }); change({ ...EMPTY }); }}>Limpar</button>
        </div>
      </form>

      {dead ? (
        <div className="mt-3">
          <AdminBanner tone="info" message="DEAD é o estado de um evento que nunca chegou a criar envios (a publicação falhou até ao limite). Por isso não tem canal nem destinatário." />
        </div>
      ) : null}

      <div className="mt-4" aria-busy={loading}>
        {!result ? <AdminSectionSkeleton /> : result.error ? <AdminBanner tone="error" message={result.error} /> : !page || page.content.length === 0 ? (
          <EmptyNote>Nenhum registo corresponde a estes filtros.</EmptyNote>
        ) : (
          <>
            <p className="mb-3 text-sm text-[var(--color-text-secondary)]">{page.totalElements} registo(s)</p>
            {result.target === "events" ? (
              <ul className="space-y-3">
                {result.page?.content.map((item) => (
                  <li key={item.id} className="rounded-2xl border border-[var(--color-border)] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold">Evento #{item.id} · {item.eventType}{item.financial ? " · financeiro" : ""}</p>
                      <StatusPill status={item.status} />
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
                      <Fact label="Encomenda">{item.orderCode || `#${item.orderId}`}</Fact>
                      <Fact label="Tentativas de publicação">{item.attempts}</Fact>
                      <Fact label="Criado">{dateTime(item.createdAt)}</Fact>
                      <Fact label="Publicado">{item.publishedAt ? dateTime(item.publishedAt) : "Nunca"}</Fact>
                    </div>
                    {item.lastError ? <p className="mt-2 break-words text-sm text-[var(--color-danger)]">Motivo da falha: {item.lastError}</p> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <ul className="space-y-3">
                {result.page?.content.map((item) => (
                  <li key={item.id} className="rounded-2xl border border-[var(--color-border)] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold">Envio #{item.id} · {item.eventType} · {item.channel}{item.financial ? " · financeiro" : ""}</p>
                      <div className="flex flex-wrap items-center gap-2">
                        {item.reviewAction ? <StatusPill status="CONFIRMED" label={adminActionLabel(`REVIEW_${item.reviewAction}`)} /> : null}
                        <StatusPill status={item.status} />
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-5">
                      <Fact label="Encomenda">{item.orderCode || `#${item.orderId}`}</Fact>
                      <Fact label="Destinatário">{item.recipientMasked || "--"}</Fact>
                      <Fact label="Público">{item.audience ? reasonLabel(item.audience) : "--"}</Fact>
                      <Fact label="Tentativas">{item.attemptCount}</Fact>
                      <Fact label="Criado">{dateTime(item.createdAt)}</Fact>
                    </div>
                    {item.lastError ? <p className="mt-2 break-words text-sm text-[var(--color-danger)]">Motivo da falha: {item.lastError}</p> : null}
                    {item.skipReason ? <p className="mt-2 text-sm text-[var(--color-text-secondary)]">Não enviado: {reasonLabel(item.skipReason)}</p> : null}
                    <div className="mt-3">
                      <button type="button" className={smallButton} aria-expanded={open === item.id} onClick={() => setOpen(open === item.id ? null : item.id)}>
                        {open === item.id ? "Esconder detalhe" : "Ver detalhe e tentativas"}
                      </button>
                    </div>
                    {open === item.id ? <DispatchDetailPanel dispatchId={item.id} onClose={() => setOpen(null)} /> : null}
                  </li>
                ))}
              </ul>
            )}
            <Pager page={filters.page} pages={page.totalPages} disabled={loading} onChange={(next) => change({ page: next })} />
          </>
        )}
      </div>
    </Section>
  );
}

type HistoryFilters = { kind: string; actor: string; from: string; to: string; page: number };

async function fetchHistory(filters: HistoryFilters) {
  const params = new URLSearchParams({ page: String(filters.page), size: String(PAGE_SIZE) });
  if (filters.kind) params.set("kind", filters.kind);
  if (filters.actor.trim()) params.set("actor", filters.actor.trim());
  const from = dayBoundary(filters.from, false);
  const to = dayBoundary(filters.to, true);
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  try {
    return { page: await adminApiFetch<Page<CommunicationAdminAction>>(`${API}/history?${params.toString()}`), error: "" };
  } catch (failure) {
    return { page: null, error: getApiErrorMessage(failure) };
  }
}

/** Histórico de decisões administrativas. Só leitura: não há forma de editar nem apagar registos. */
export function CommunicationAdminHistory() {
  const [filters, setFilters] = useState<HistoryFilters>({ kind: "", actor: "", from: "", to: "", page: 0 });
  const [draft, setDraft] = useState({ actor: "", from: "", to: "" });
  const [state, setState] = useState<{ page: Page<CommunicationAdminAction> | null; error: string } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    fetchHistory(filters).then((next) => {
      if (!active) return;
      setState(next);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [filters]);

  const change = useCallback((patch: Partial<HistoryFilters>) => {
    setLoading(true);
    setFilters((current) => ({ ...current, page: 0, ...patch }));
  }, []);

  const page = state?.page ?? null;

  return (
    <Section
      title="Histórico administrativo"
      description="Quem alterou o modo, reiniciou a janela SHADOW ou decidiu sobre um envio, quando e porquê. Só de leitura."
      action={<button type="button" className={smallButton} disabled={loading} onClick={() => change({ page: filters.page })}>{loading ? "A actualizar…" : "Actualizar"}</button>}
    >
      <form
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
        onSubmit={(event) => {
          event.preventDefault();
          change({ actor: draft.actor, from: draft.from, to: draft.to });
        }}
      >
        <label className="text-sm">
          <span className="font-semibold">Tipo de decisão</span>
          <select className="admin-input mt-1.5 block w-full" value={filters.kind} onChange={(event) => change({ kind: event.target.value })}>
            <option value="">Todas</option>
            {ADMIN_ACTION_KINDS.map((kind) => <option key={kind} value={kind}>{adminActionLabel(kind)}</option>)}
          </select>
        </label>
        <label className="text-sm">
          <span className="font-semibold">Responsável</span>
          <input className="admin-input mt-1.5 block w-full" placeholder="email" maxLength={120} value={draft.actor} onChange={(event) => setDraft((current) => ({ ...current, actor: event.target.value }))} />
        </label>
        <label className="text-sm">
          <span className="font-semibold">Desde</span>
          <input type="date" className="admin-input mt-1.5 block w-full" value={draft.from} onChange={(event) => setDraft((current) => ({ ...current, from: event.target.value }))} />
        </label>
        <label className="text-sm">
          <span className="font-semibold">Até</span>
          <input type="date" className="admin-input mt-1.5 block w-full" value={draft.to} onChange={(event) => setDraft((current) => ({ ...current, to: event.target.value }))} />
        </label>
        <div className="flex items-end"><button type="submit" className={primaryButton}>Filtrar</button></div>
      </form>

      <div className="mt-4" aria-busy={loading}>
        {!state ? <AdminSectionSkeleton /> : state.error ? <AdminBanner tone="error" message={state.error} /> : !page || page.content.length === 0 ? (
          <EmptyNote>Não há decisões registadas com estes filtros.</EmptyNote>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="text-xs uppercase text-[var(--color-text-secondary)]">
                  <tr>
                    <th className="py-2 pr-4">Data</th>
                    <th className="py-2 pr-4">Decisão</th>
                    <th className="py-2 pr-4">Responsável</th>
                    <th className="py-2 pr-4">Alteração</th>
                    <th className="py-2 pr-4">Motivo</th>
                  </tr>
                </thead>
                <tbody>
                  {page.content.map((action, index) => (
                    <tr key={`${action.kind}-${action.occurredAt}-${action.dispatchId ?? index}`} className="border-t border-[var(--color-border)] align-top">
                      <td className="whitespace-nowrap py-2 pr-4">{dateTime(action.occurredAt)}</td>
                      <td className="py-2 pr-4 font-semibold">{adminActionLabel(action.kind)}</td>
                      <td className="py-2 pr-4">{action.actor ?? "--"}</td>
                      <td className="py-2 pr-4">
                        {action.dispatchId ? (
                          <span>
                            Envio #{action.dispatchId}
                            {action.orderId ? <> · <Link className="underline" href={`/admin/orders/${action.orderId}`}>{action.orderCode || `encomenda #${action.orderId}`}</Link></> : null}
                            {action.newValue ? ` · ficou ${statusMeta(action.newValue).label}` : ""}
                          </span>
                        ) : (
                          <span className="break-all">{action.oldValue || "(vazio)"} → {action.newValue || "(vazio)"}</span>
                        )}
                      </td>
                      <td className="max-w-md break-words py-2 pr-4 text-[var(--color-text-secondary)]">{action.reason ?? "--"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={filters.page} pages={page.totalPages} disabled={loading} onChange={(next) => change({ page: next })} />
          </>
        )}
      </div>
    </Section>
  );
}
