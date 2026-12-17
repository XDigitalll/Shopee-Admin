"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { StatusPill, smallButton } from "@/components/admin/billing/ui";
import { ActionError, AdminSectionSkeleton, AdminStateCard } from "@/components/admin/feedback-state";
import { ApiError, adminApiFetch, adminFetchFile, getApiErrorMessage } from "@/lib/admin/api-client";
import {
  weightFilePath,
  weightStatus,
  type WeightStatusGroup,
} from "@/lib/admin/weight-billing";
import { weightFileType } from "@/lib/admin/weight-proxy";

/**
 * Ligação "← Cobrança por peso". Área de toque de 44 px (confortável no telemóvel); as margens negativas mantêm o
 * aspecto e o espaçamento de antes. Quem a usa decide se o cargo pode abrir a visão geral.
 */
export function WeightBackLink() {
  return (
    <Link
      href="/admin/weight"
      className="-my-3 flex min-h-11 w-fit items-center text-sm font-semibold text-[var(--color-danger)]"
    >
      ← Cobrança por peso
    </Link>
  );
}

/** Estado traduzido para português, com o tom certo (não usa as etiquetas financeiras antigas). */
export function WeightPill({ group, code }: { group: WeightStatusGroup; code: string | null | undefined }) {
  const meta = weightStatus(group, code);
  return <StatusPill status={code} label={meta.label} tone={meta.tone} />;
}

type Resource<T> = {
  data: T | null;
  error: unknown;
  loading: boolean;
  /** Momento (ms) em que a resposta chegou; serve para comparar datas sem chamar Date.now() durante o render. */
  fetchedAt: number | null;
  reload: () => void;
};

/**
 * Leitura de um endpoint de consulta. A sessão expirada é tratada pelo adminApiFetch (renova ou leva ao login);
 * aqui só fica o erro para mostrar. Passar null não faz pedido (ex.: cargo sem acesso a esta parte).
 */
export function useWeightResource<T>(path: string | null): Resource<T> {
  const [attempt, setAttempt] = useState(0);
  const key = path ? `${path}#${attempt}` : null;
  // O resultado guarda a chave do pedido que o produziu: enquanto não chegar o do pedido actual, está a carregar.
  const [result, setResult] = useState<{ key: string; data: T | null; error: unknown; fetchedAt: number } | null>(null);

  useEffect(() => {
    if (!path || !key) return;
    let active = true;
    adminApiFetch<T>(path)
      .then((data) => {
        if (active) setResult({ key, data, error: null, fetchedAt: Date.now() });
      })
      .catch((error: unknown) => {
        if (active) setResult({ key, data: null, error, fetchedAt: Date.now() });
      });
    return () => {
      active = false;
    };
  }, [path, key]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  const current = result && result.key === key ? result : null;
  // Ao recarregar o mesmo endereço (ex.: depois de registar um pacote), os dados anteriores ficam à vista até chegar a
  // resposta nova, em vez de a página inteira voltar ao esqueleto. Nunca se mostram dados de outro endereço.
  const stale = !current && path && result && result.key.startsWith(`${path}#`) && result.data !== null ? result : null;
  return {
    data: current?.data ?? stale?.data ?? null,
    error: current?.error ?? null,
    loading: Boolean(key) && !current,
    fetchedAt: current?.fetchedAt ?? stale?.fetchedAt ?? null,
    reload,
  };
}

export function isAccessDenied(error: unknown) {
  return error instanceof ApiError && error.status === 403;
}

/** Erro de carregamento: acesso negado não oferece "tentar de novo" (não vai mudar); os outros sim. */
export function WeightLoadError({ error, onRetry, deniedMessage }: { error: unknown; onRetry: () => void; deniedMessage: string }) {
  if (isAccessDenied(error)) {
    return <AdminStateCard title="Sem acesso" message={deniedMessage} tone="error" compact />;
  }
  return (
    <AdminStateCard
      title="Não foi possível carregar"
      message={getApiErrorMessage(error)}
      tone="error"
      compact
      action={
        <button type="button" className={smallButton} onClick={onRetry}>
          Tentar de novo
        </button>
      }
    />
  );
}

export function WeightLoading({ message }: { message: string }) {
  return <AdminSectionSkeleton title="A carregar" message={message} rows={2} compact />;
}

type FileTarget = Parameters<typeof weightFilePath>[0];

/**
 * Abre um ficheiro privado (fotografia ou comprovativo) por ligação temporária do backend. A ligação é pedida no
 * momento do clique, nunca guardada, e cada abertura fica registada no backend.
 */
type OpenedFile = { url: string; type: string };

/**
 * Abre um ficheiro privado dentro do painel (Fase 3.0). O backend envia os bytes através do BFF; o painel mostra-os a
 * partir de um endereço local (blob:) que só existe nesta página e é libertado ao fechar. Nunca há ligação para o
 * armazenamento, nem cache: cada abertura é autorizada e registada no backend.
 */
export function WeightFileButton({ target, label }: { target: FileTarget; label: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [opened, setOpened] = useState<OpenedFile | null>(null);

  useEffect(() => () => {
    if (opened) URL.revokeObjectURL(opened.url);
  }, [opened]);

  async function open() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const file = await adminFetchFile(weightFilePath(target));
      const type = weightFileType(file.contentType);
      if (!type || file.blob.size === 0) {
        setError("O ficheiro não pode ser mostrado.");
        return;
      }
      setOpened({ url: URL.createObjectURL(new Blob([file.blob], { type })), type });
    } catch (failure) {
      setError(isAccessDenied(failure) ? "Sem permissão para abrir este ficheiro." : getApiErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-col gap-1">
      <button type="button" className={smallButton} disabled={busy} onClick={open}>
        {busy ? "A abrir…" : label}
      </button>
      {error ? <ActionError message={error} /> : null}
      {opened ? <WeightFileViewer file={opened} title={label} onClose={() => setOpened(null)} /> : null}
    </span>
  );
}

function WeightFileViewer({ file, title, onClose }: { file: OpenedFile; title: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[rgba(15,23,42,0.72)] px-3 py-4 sm:px-6 sm:py-6"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-[22px] border border-[var(--color-border)] bg-[var(--color-background-secondary)] shadow-[0_24px_80px_rgba(15,23,42,0.32)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3">
          <h2 className="truncate text-sm font-semibold text-[var(--color-text-primary)]">{title}</h2>
          <button type="button" className={smallButton} onClick={onClose} autoFocus>
            Fechar
          </button>
        </div>
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[var(--color-background-tertiary)] p-2">
          {file.type === "application/pdf" ? (
            <iframe src={file.url} title={title} className="h-[75vh] w-full rounded-xl bg-white" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- ficheiro privado local (blob:), não otimizável
            <img src={file.url} alt={title} className="max-h-[75vh] w-auto max-w-full rounded-xl object-contain" />
          )}
        </div>
      </div>
    </div>
  );
}

/** Texto ou "--". */
export function text(value: string | number | null | undefined) {
  return value === null || value === undefined || value === "" ? "--" : String(value);
}
