"use client";

import { useEffect, useState } from "react";

import { ActionError } from "@/components/admin/feedback-state";
import { adminFetchFile, getApiErrorMessage } from "@/lib/admin/api-client";
import type { PaymentSubmission } from "@/lib/admin/types";
import { weightFileType } from "@/lib/admin/weight-proxy";

type Proof = { url: string; type: string };

export function hasPaymentProof(submission: PaymentSubmission) {
  return Boolean(submission.proofAvailable ?? submission.proofUrl);
}

/** Comprovativos antigos: ligação pública; o tipo vem do registo ou, na falta dele, da extensão. */
function legacyProof(submission: PaymentSubmission): Proof | null {
  if (!submission.proofUrl) return null;
  const type = submission.proofType?.toLowerCase() || "";
  const url = submission.proofUrl.toLowerCase();
  if (type.includes("pdf") || url.endsWith(".pdf")) return { url: submission.proofUrl, type: "application/pdf" };
  if (type.startsWith("image/") || /\.(png|jpe?g|webp)$/.test(url)) return { url: submission.proofUrl, type: "image/*" };
  return { url: submission.proofUrl, type: "" };
}

/**
 * Comprovativo de pagamento. Os novos são privados: o backend confirma o cargo, regista a abertura e envia os bytes,
 * mostrados a partir de um endereço local (blob:) que só existe nesta página. Usar com key={submission.id}.
 */
export function PaymentProof({ submission }: { submission: PaymentSubmission }) {
  const legacy = legacyProof(submission);
  const available = hasPaymentProof(submission);
  const isPrivate = available && !legacy;
  const [opened, setOpened] = useState<Proof | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isPrivate) return;
    let active = true;
    let url = "";
    adminFetchFile(`/api/admin/payment-submissions/${submission.id}/proof`)
      .then((file) => {
        if (!active) return;
        const type = weightFileType(file.contentType);
        if (!type || file.blob.size === 0) {
          setError("O comprovativo não pode ser mostrado.");
          return;
        }
        url = URL.createObjectURL(new Blob([file.blob], { type }));
        setOpened({ url, type });
      })
      .catch((failure) => {
        if (active) setError(getApiErrorMessage(failure));
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [isPrivate, submission.id, attempt]);

  function retry() {
    setError("");
    setOpened(null);
    setAttempt((value) => value + 1);
  }

  const proof = legacy ?? opened;
  const extension = proof?.type === "application/pdf" ? "pdf" : (proof?.type.split("/")[1] ?? "").replace("jpeg", "jpg");

  return (
    <section className="rounded-[24px] border border-[var(--color-border)] p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-[family-name:var(--font-sora)] text-lg font-semibold">Comprovativo</h3>
        {proof ? (
          <a
            href={proof.url}
            target="_blank"
            rel="noreferrer"
            download={legacy ? true : `comprovativo-${submission.id}.${extension}`}
            className="admin-button-muted"
          >
            {legacy ? "Abrir / download" : "Descarregar"}
          </a>
        ) : null}
      </div>
      <div className="mt-4 overflow-hidden rounded-[20px] border border-[var(--color-border)] bg-[var(--color-background-tertiary)]">
        {proof?.type.startsWith("image/") ? (
          // eslint-disable-next-line @next/next/no-img-element -- ficheiro privado local (blob:) ou ligação antiga
          <img src={proof.url} alt="Comprovativo de pagamento" className="max-h-[520px] w-full object-contain" />
        ) : proof?.type === "application/pdf" ? (
          <iframe src={proof.url} title="Comprovativo PDF" className="h-[520px] w-full" />
        ) : proof ? (
          <div className="p-6 text-sm text-[var(--color-text-secondary)]">Ficheiro disponivel para abertura externa.</div>
        ) : error ? (
          <div className="grid justify-items-start gap-3 p-6">
            <ActionError message={error} />
            <button type="button" className="admin-button-muted" onClick={retry}>
              Tentar de novo
            </button>
          </div>
        ) : (
          <div className="p-6 text-sm text-[var(--color-text-secondary)]" role="status">
            {available ? "A abrir o comprovativo…" : "Nenhum comprovativo anexado."}
          </div>
        )}
      </div>
    </section>
  );
}
