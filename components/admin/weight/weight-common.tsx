"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { StatusPill, smallButton } from "@/components/admin/billing/ui";
import { ActionError, AdminSectionSkeleton, AdminStateCard } from "@/components/admin/feedback-state";
import { ApiError, adminApiFetch, getApiErrorMessage } from "@/lib/admin/api-client";
import {
  weightFilePath,
  weightStatus,
  type WeightEvidenceLink,
  type WeightStatusGroup,
} from "@/lib/admin/weight-billing";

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
export function WeightFileButton({ target, label }: { target: FileTarget; label: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function open() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const link = await adminApiFetch<WeightEvidenceLink>(weightFilePath(target));
      if (link?.url) {
        window.open(link.url, "_blank", "noopener,noreferrer");
      } else {
        setError("O ficheiro não está disponível.");
      }
    } catch (failure) {
      setError(isAccessDenied(failure) ? "Sem permissão para abrir este ficheiro." : getApiErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-col gap-1">
      <button type="button" className={smallButton} disabled={busy} onClick={open} title="Abre uma ligação temporária (5 min)">
        {busy ? "A abrir…" : label}
      </button>
      {error ? <ActionError message={error} /> : null}
    </span>
  );
}

/** Texto ou "--". */
export function text(value: string | number | null | undefined) {
  return value === null || value === undefined || value === "" ? "--" : String(value);
}
