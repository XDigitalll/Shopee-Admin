"use client";

import { useCallback, useEffect, useState } from "react";

import {
  ActionDialog,
  EmptyNote,
  Fact,
  Section,
  StatusPill,
  billingWrite,
  dateTime,
  primaryButton,
  smallButton,
  type ActionRequest,
} from "@/components/admin/billing/ui";
import { CommunicationAdminHistory, DispatchExplorer } from "@/components/admin/communications-history";
import { AdminBanner, AdminFeedbackDock, AdminSectionSkeleton, AdminStateCard } from "@/components/admin/feedback-state";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { adminApiFetch, getApiErrorMessage } from "@/lib/admin/api-client";
import {
  OUTBOX_MODES,
  dispatchReviewActions,
  isFinancialDispatch,
  reasonLabel,
  type DispatchReviewAction,
  type DispatchReviewItem,
  type OutboxSettings,
  type ShadowDivergence,
  type ShadowReport,
} from "@/lib/admin/billing";
import { isSuperAdmin } from "@/lib/admin/roles";

const API = "/api/super-admin/communications";

const STATE_LEGEND: Array<{ status: string; text: string }> = [
  { status: "SENT", text: "O fornecedor respondeu a aceitar a mensagem." },
  { status: "SKIPPED", text: "Decidiu-se não enviar (canal desligado, sem contacto, cliente não quer). Tem motivo." },
  { status: "FAILED", text: "Há prova de que não foi aceite: recusada, ou o pedido nunca saiu. Pode repetir sozinho." },
  { status: "UNCERTAIN", text: "Não se sabe se chegou (timeout de leitura, ligação cortada). Não financeiro: repete aos 10 min e a 1 h." },
  { status: "REVIEW_REQUIRED", text: "Precisa de decisão humana. Um envio financeiro em dúvida nunca é repetido sozinho." },
  { status: "DEAD", text: "Evento do outbox que falhou 10 vezes a publicar. Precisa de investigação." },
];

const REVIEW_COPY: Record<DispatchReviewAction, { label: string; title: string; message: string; danger?: boolean }> = {
  MARK_SENT: {
    label: "Marcar como enviado",
    title: "Marcar como enviado",
    message: "Use só quando confirmou com o fornecedor ou com o destinatário que a mensagem chegou.",
  },
  RESEND: {
    label: "Reenviar",
    title: "Reenviar a mensagem",
    message: "Cria um novo envio, que o sistema existente envia no ciclo seguinte. O destinatário pode receber a mensagem duas vezes se a primeira afinal chegou.",
    danger: true,
  },
  DISCARD: {
    label: "Não reenviar",
    title: "Fechar sem reenviar",
    message: "O envio fica fechado e a mensagem não volta a ser enviada.",
    danger: true,
  },
};

function count(value: number | null | undefined) {
  return value === null || value === undefined ? "--" : new Intl.NumberFormat("pt-PT").format(value);
}

function seconds(value: number | null | undefined) {
  return value === null || value === undefined ? "--" : `${value.toFixed(1)} s`;
}

type Loaded<T> = { value: T | null; error: string };

async function fetchInto<T>(path: string): Promise<Loaded<T>> {
  try {
    return { value: await adminApiFetch<T>(path), error: "" };
  } catch (failure) {
    return { value: null, error: getApiErrorMessage(failure) };
  }
}

/** Gestao do Outbox e da validacao SHADOW. Nao envia mensagens: consulta e regista decisoes nos endpoints existentes. */
export function CommunicationsView() {
  const [historyVersion, setHistoryVersion] = useState(0);
  const { profile } = useAdminAuth();
  const allowed = isSuperAdmin(profile);
  const [settings, setSettings] = useState<Loaded<OutboxSettings> | null>(null);
  const [queue, setQueue] = useState<Loaded<DispatchReviewItem[]> | null>(null);
  const [report, setReport] = useState<Loaded<ShadowReport> | null>(null);
  const [divergences, setDivergences] = useState<Loaded<ShadowDivergence[]> | null>(null);
  const [kind, setKind] = useState("");
  const [dialog, setDialog] = useState<ActionRequest | null>(null);
  const [successMessage, setSuccessMessage] = useState("");
  const [notice, setNotice] = useState("");

  const fetchAll = useCallback(async () => {
    const [nextSettings, nextQueue, nextReport, nextDivergences] = await Promise.all([
      fetchInto<OutboxSettings>(`${API}/outbox/settings`),
      fetchInto<DispatchReviewItem[]>(`${API}/dispatches/review?limit=100`),
      fetchInto<ShadowReport>(`${API}/shadow/report`),
      fetchInto<ShadowDivergence[]>(`${API}/shadow/divergences?limit=100${kind ? `&kind=${kind}` : ""}`),
    ]);
    return { nextSettings, nextQueue, nextReport, nextDivergences };
  }, [kind]);

  const apply = useCallback((next: {
    nextSettings: Loaded<OutboxSettings>;
    nextQueue: Loaded<DispatchReviewItem[]>;
    nextReport: Loaded<ShadowReport>;
    nextDivergences: Loaded<ShadowDivergence[]>;
  }) => {
    setSettings(next.nextSettings);
    setQueue(next.nextQueue);
    setReport(next.nextReport);
    setDivergences(next.nextDivergences);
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

  function ask(request: ActionRequest, success: string) {
    setNotice("");
    setSuccessMessage(success);
    setDialog(request);
  }

  function changeMode() {
    const current = settings?.value;
    ask({
      title: "Alterar o modo do outbox",
      message:
        "OFF: só o sistema antigo. SHADOW: o sistema antigo envia e o novo só regista para comparação (abre a janela de observação). ON: os tipos indicados passam a ser enviados pelo sistema novo. A alteração fica no histórico com o seu nome e o motivo.",
      confirmLabel: "Alterar modo",
      danger: true,
      fields: [
        { name: "mode", label: "Modo", kind: "select", required: true, initial: current?.mode ?? "OFF", options: OUTBOX_MODES.map((value) => ({ value, label: value })) },
        {
          name: "enabledEventTypes",
          label: "Tipos de evento activos (só no modo ON)",
          kind: "textarea",
          initial: (current?.enabledEventTypes ?? []).join(", "),
          hint: "Separados por vírgula, por exemplo ORDER_IN_TRANSIT. Cada activação exige o registo assinado.",
          when: (values) => values.mode === "ON",
        },
        { name: "confirmation", label: "Escreva o modo escolhido para confirmar", required: true, hint: "Por exemplo: SHADOW" },
        { name: "reason", label: "Motivo", kind: "textarea", required: true, hint: "Mínimo 10 caracteres." },
      ],
      submit: async (values) => {
        if (values.confirmation.trim().toUpperCase() !== values.mode) {
          throw new Error("A confirmação não corresponde ao modo escolhido.");
        }
        const enabledEventTypes = values.mode === "ON"
          ? values.enabledEventTypes.split(/[\s,;]+/).map((item) => item.trim().toUpperCase()).filter(Boolean)
          : [];
        await billingWrite(`${API}/outbox/settings`, "PUT", { mode: values.mode, enabledEventTypes, reason: values.reason });
      },
    }, "Modo do outbox alterado.");
  }

  function review(item: DispatchReviewItem, action: DispatchReviewAction) {
    const copy = REVIEW_COPY[action];
    const financial = isFinancialDispatch(item);
    ask({
      title: `${copy.title} — envio #${item.id}`,
      message: `${copy.message}${financial && action === "RESEND" ? " Este envio é financeiro: confirme primeiro com o fornecedor ou o cliente." : ""}`,
      confirmLabel: copy.label,
      danger: copy.danger,
      fields: [{ name: "reason", label: "Motivo", kind: "textarea", required: true, hint: "Mínimo 10 caracteres." }],
      submit: (values) => billingWrite(`${API}/dispatches/${item.id}/review`, "POST", { action, reason: values.reason }),
    }, "Decisão registada.");
  }

  function restartWindow() {
    ask({
      title: "Reiniciar a janela SHADOW",
      message: "Recomeça a contagem dos dias de observação. Obrigatório depois de alterar o relay, a política de canais, o cálculo de destinatários ou o comparador, ou perante uma divergência sem explicação.",
      confirmLabel: "Reiniciar contagem",
      danger: true,
      fields: [{ name: "reason", label: "Motivo", kind: "textarea", required: true, hint: "Mínimo 10 caracteres." }],
      submit: (values) => billingWrite(`${API}/shadow/window/restart`, "POST", { reason: values.reason }),
    }, "Janela reiniciada.");
  }

  function registerFrequent() {
    ask({
      title: "Registar combinações frequentes",
      message: "Regista-se antes de abrir a janela, a partir da contagem de 30 dias. Formato: EVENTO|CANAL|PUBLICO, uma por linha.",
      confirmLabel: "Registar",
      fields: [
        { name: "combinations", label: "Combinações", kind: "textarea", required: true, hint: "Exemplo: ORDER_IN_TRANSIT|EMAIL|CUSTOMER" },
        { name: "reason", label: "Motivo", kind: "textarea", required: true, hint: "Mínimo 10 caracteres." },
      ],
      submit: (values) =>
        billingWrite(`${API}/shadow/frequent-combinations`, "PUT", {
          combinations: values.combinations.split(/[\n,;]+/).map((item) => item.trim().toUpperCase()).filter(Boolean),
          reason: values.reason,
        }),
    }, "Combinações frequentes registadas.");
  }

  if (!allowed) {
    return <AdminStateCard title="Sem acesso" message="A gestão do outbox é reservada ao SUPER_ADMIN." tone="error" />;
  }

  const shadow = report?.value ?? null;
  const mode = settings?.value?.mode ?? null;

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.18em] text-[#C2410C]">Super admin</p>
          <h1 className="font-[family-name:var(--font-sora)] text-2xl font-semibold text-[var(--color-text-primary)]">Comunicações — Outbox e SHADOW</h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">Estado do envio de notificações, envios em dúvida e comparação entre o sistema antigo e o novo.</p>
        </div>
        <button type="button" className={smallButton} onClick={() => void load()}>Actualizar</button>
      </div>

      <AdminFeedbackDock feedback={notice ? { tone: "success", message: notice } : null} onClose={() => setNotice("")} />

      <Section
        title="Modo do outbox"
        description="O modo vive na base de dados e começa em OFF. Esta página nunca o altera sozinha."
        action={<button type="button" className={smallButton} onClick={changeMode} disabled={!settings?.value}>Alterar modo…</button>}
      >
        {!settings ? <AdminSectionSkeleton /> : settings.error ? <AdminBanner tone="error" message={settings.error} /> : (
          <div className="grid gap-3 md:grid-cols-3">
            <Fact label="Modo actual"><span className="text-lg font-semibold">{mode}</span></Fact>
            <Fact label="Tipos enviados pelo sistema novo">{settings.value?.enabledEventTypes.length ? settings.value.enabledEventTypes.join(", ") : "Nenhum"}</Fact>
            <Fact label="Janela SHADOW aberta em">{dateTime(shadow?.window.windowStartedAt)}</Fact>
          </div>
        )}
      </Section>

      <Section title="O que significa cada estado">
        <ul className="grid gap-2 md:grid-cols-2">
          {STATE_LEGEND.map((item) => (
            <li key={item.status} className="flex items-start gap-3 rounded-xl bg-[var(--color-background-tertiary)] p-3 text-sm">
              <StatusPill status={item.status} label={item.status} />
              <span className="text-[var(--color-text-secondary)]">{item.text}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section
        title={`Envios que precisam de atenção${queue?.value ? ` (${queue.value.length})` : ""}`}
        description="Envios com resultado desconhecido (UNCERTAIN) e envios que exigem revisão manual (REVIEW_REQUIRED), com o motivo."
      >
        {!queue ? <AdminSectionSkeleton /> : queue.error ? <AdminBanner tone="error" message={queue.error} /> : (queue.value ?? []).length === 0 ? (
          <EmptyNote>Não há envios em dúvida nem à espera de revisão.</EmptyNote>
        ) : (
          <ul className="space-y-3">
            {(queue.value ?? []).map((item) => (
              <li key={item.id} className="rounded-2xl border border-[var(--color-border)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold">Envio #{item.id} · {item.eventType} · {item.channel}</p>
                  <div className="flex flex-wrap gap-2">
                    {isFinancialDispatch(item) ? <StatusPill status="REVIEW_REQUIRED" label="Financeiro" /> : null}
                    {item.possibleDuplicate ? <StatusPill status="UNCERTAIN" label="Possível duplicado" /> : null}
                    <StatusPill status={item.status} />
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
                  <Fact label="Encomenda">{item.orderCode ?? `#${item.orderId}`}</Fact>
                  <Fact label="Público">{item.audience ?? "CUSTOMER"}</Fact>
                  <Fact label="Template">{item.templateKey ?? "--"}</Fact>
                  <Fact label="Vezes em dúvida">{item.uncertainCount}</Fact>
                  <Fact label="Criado">{dateTime(item.createdAt)}</Fact>
                  <Fact label="Última alteração">{dateTime(item.updatedAt)}</Fact>
                  <Fact label="Motivo da revisão">{item.reviewReason ?? "--"}</Fact>
                </div>
                {item.lastError ? <p className="mt-2 break-words rounded-xl bg-[var(--color-background-tertiary)] p-3 text-xs text-[var(--color-text-secondary)]">Último erro: {item.lastError}</p> : null}
                <div className="mt-3 flex flex-wrap gap-2">
                  {dispatchReviewActions(item).map((action) => (
                    <button key={action} type="button" className={action === "MARK_SENT" ? primaryButton : smallButton} onClick={() => review(item, action)}>
                      {REVIEW_COPY[action].label}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        title="Relatório SHADOW"
        description="Compara o que o sistema antigo enviou com o que o novo teria enviado. Os testes automatizados não substituem a observação real."
        action={
          <div className="flex flex-wrap gap-2">
            <button type="button" className={smallButton} onClick={registerFrequent}>Combinações frequentes…</button>
            <button type="button" className={smallButton} onClick={restartWindow}>Reiniciar janela…</button>
          </div>
        }
      >
        {!report ? <AdminSectionSkeleton /> : report.error ? <AdminBanner tone="error" message={report.error} /> : !shadow ? <EmptyNote>Relatório indisponível.</EmptyNote> : (
          <div className="space-y-4">
            <AdminBanner tone={shadow.overall.startsWith("SHADOW_NAO_APROVADO") ? "error" : "info"} message={shadow.overall} />
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Fact label="Dias de janela">{count(shadow.window.days)}</Fact>
              <Fact label="Eventos capturados">{count(shadow.totalEvents)}</Fact>
              <Fact label="Eventos comparados">{count(shadow.totalCompared)}</Fact>
              <Fact label="Combinações frequentes registadas">{shadow.window.frequentBaselineRegistered ? "Sim" : "Não"}</Fact>
              <Fact label="Por comparar há mais de 15 min">{count(shadow.comparatorLag.pendingOverFifteenMinutes)}</Fact>
              <Fact label="Envios UNCERTAIN">{count(shadow.uncertain.uncertain)}</Fact>
              <Fact label="Envios REVIEW_REQUIRED">{count(shadow.uncertain.reviewRequired)} ({count(shadow.uncertain.financialReviewRequired)} financeiros)</Fact>
              <Fact label="Possíveis duplicados">{count(shadow.duplicates.dispatchesFlaggedPossibleDuplicate)}</Fact>
              <Fact label="Outbox: publicados">{count(shadow.relay.published)}</Fact>
              <Fact label="Outbox: FAILED">{count(shadow.relay.failed)}</Fact>
              <Fact label="Outbox: DEAD">{count(shadow.relay.dead)}</Fact>
              <Fact label="Atraso do relay (p95 / p99)">{seconds(shadow.relay.lagP95Seconds)} / {seconds(shadow.relay.lagP99Seconds)}</Fact>
            </div>

            <div>
              <h3 className="text-sm font-semibold">Critérios de aceitação</h3>
              <div className="admin-table-scroll mt-2 overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="text-xs uppercase text-[var(--color-text-secondary)]">
                    <tr><th className="py-2 pr-3">Critério</th><th className="py-2 pr-3">Alvo</th><th className="py-2 pr-3">Alcançado</th><th className="py-2">Estado</th></tr>
                  </thead>
                  <tbody>
                    {shadow.criteria.map((criterion) => (
                      <tr key={criterion.code} className="border-t border-[var(--color-border)] align-top">
                        <td className="py-2 pr-3"><strong>{criterion.code}</strong> — {criterion.name}</td>
                        <td className="py-2 pr-3">{criterion.target}</td>
                        <td className="py-2 pr-3">{criterion.achieved}</td>
                        <td className="py-2"><StatusPill status={criterion.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h3 className="text-sm font-semibold">Volume e recomendação por tipo de evento</h3>
              {shadow.volumeByEventType.length === 0 ? <div className="mt-2"><EmptyNote>Ainda não há eventos capturados nesta janela.</EmptyNote></div> : (
                <div className="admin-table-scroll mt-2 overflow-x-auto">
                  <table className="w-full min-w-[720px] text-left text-sm">
                    <thead className="text-xs uppercase text-[var(--color-text-secondary)]">
                      <tr>
                        <th className="py-2 pr-3">Tipo</th><th className="py-2 pr-3">Eventos</th><th className="py-2 pr-3">Iguais</th>
                        <th className="py-2 pr-3">Dif. esperada</th><th className="py-2 pr-3">Divergentes</th><th className="py-2 pr-3">Em falta (antigo)</th><th className="py-2">Recomendação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shadow.volumeByEventType.map((volume) => {
                        const recommendation = shadow.recommendations.find((item) => item.eventType === volume.eventType);
                        return (
                          <tr key={volume.eventType} className="border-t border-[var(--color-border)] align-top">
                            <td className="py-2 pr-3">{volume.eventType}{volume.financial ? " (financeiro)" : ""}</td>
                            <td className="py-2 pr-3">{count(volume.events)}</td>
                            <td className="py-2 pr-3">{count(volume.matched)}</td>
                            <td className="py-2 pr-3">{count(volume.expectedDifference)}</td>
                            <td className="py-2 pr-3">{count(volume.divergent)}</td>
                            <td className="py-2 pr-3">{count(volume.missingInLegacy)}</td>
                            <td className="py-2">
                              {recommendation ? <StatusPill status={recommendation.verdict} /> : "--"}
                              {recommendation?.reasons.length ? <p className="mt-1 text-xs text-[var(--color-text-secondary)]">{recommendation.reasons.join(" · ")}</p> : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <h3 className="text-sm font-semibold">Divergências reais</h3>
                {shadow.realDivergences.length === 0 ? <p className="mt-2 text-sm text-[var(--color-text-secondary)]">Nenhuma.</p> : (
                  <ul className="mt-2 space-y-1 text-sm">
                    {shadow.realDivergences.map((item, index) => (
                      <li key={index}>{reasonLabel(item.kind)} — {item.eventType} · {item.channel} · {item.audience}: <strong>{count(item.total)}</strong></li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h3 className="text-sm font-semibold">Diferenças esperadas</h3>
                {shadow.expectedDifferences.length === 0 ? <p className="mt-2 text-sm text-[var(--color-text-secondary)]">Nenhuma.</p> : (
                  <ul className="mt-2 space-y-1 text-sm">
                    {shadow.expectedDifferences.map((item, index) => (
                      <li key={index}>{item.eventType} · {item.channel} · {item.audience}: <strong>{count(item.total)}</strong></li>
                    ))}
                  </ul>
                )}
                <p className="mt-2 text-xs text-[var(--color-text-secondary)]">Avisos internos à equipa financeira, que o sistema antigo não envia.</p>
              </div>
            </div>
          </div>
        )}
      </Section>

      <Section
        title="Divergências recentes"
        description="Sem endereços: só a chave do destinatário e o detalhe técnico."
        action={
          <select className="admin-input" value={kind} onChange={(event) => setKind(event.target.value)} aria-label="Filtrar por tipo de divergência">
            <option value="">Todas as reais</option>
            {["MISSING_IN_OUTBOX", "EXTRA_IN_OUTBOX", "DIFFERENT_TEMPLATE", "DIFFERENT_RECIPIENT", "DIFFERENT_SKIP_DECISION", "MISSING_IN_LEGACY", "EXPECTED_DIFFERENCE"].map((value) => (
              <option key={value} value={value}>{reasonLabel(value)}</option>
            ))}
          </select>
        }
      >
        {!divergences ? <AdminSectionSkeleton /> : divergences.error ? <AdminBanner tone="error" message={divergences.error} /> : (divergences.value ?? []).length === 0 ? (
          <EmptyNote>Sem divergências registadas.</EmptyNote>
        ) : (
          <ul className="space-y-2">
            {(divergences.value ?? []).map((item) => (
              <li key={item.id} className="rounded-xl bg-[var(--color-background-tertiary)] p-3 text-sm">
                <p className="font-semibold">{reasonLabel(item.kind)} · {item.event_type ?? "--"} · {item.channel ?? "--"} · {item.audience ?? "--"}</p>
                <p className="mt-1 break-words text-xs text-[var(--color-text-secondary)]">
                  Encomenda #{item.order_id ?? "--"} · evento {item.timeline_event_id ?? "--"} · {dateTime(item.created_at)}
                  {item.detail ? ` · ${item.detail}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {/* E7.1 — consulta de envios e histórico de decisões. Recarregam depois de cada acção desta página. */}
      <DispatchExplorer key={`dispatches-${historyVersion}`} />
      <CommunicationAdminHistory key={`history-${historyVersion}`} />

      <ActionDialog
        request={dialog}
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          setNotice(successMessage);
          setHistoryVersion((current) => current + 1);
          void load();
        }}
      />
    </div>
  );
}
