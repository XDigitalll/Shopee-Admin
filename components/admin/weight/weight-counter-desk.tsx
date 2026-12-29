"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { ActionDialog, Fact, Section, billingWrite, money, primaryButton, smallButton, type ActionRequest } from "@/components/admin/billing/ui";
import { ActionError, AdminBanner } from "@/components/admin/feedback-state";
import { WeightLoadError, WeightLoading, useWeightResource } from "@/components/admin/weight/weight-common";
import { pickupDialog } from "@/components/admin/weight/weight-order-view";
import {
  WEIGHT_API,
  counterStatus,
  formatKg,
  normalizePickupCode,
  weightOrderLookupPath,
  weightOrderPagePath,
  weightTotals,
  weightWriteErrorMessage,
  type WeightOrderLookup,
  type WeightOrderView,
} from "@/lib/admin/weight-billing";

type Found = { orderId: number; code: string; name: string };

/**
 * Balcão. Com o código que o cliente mostra, a encomenda aparece aqui, pronta a entregar; com o número, abre a página da
 * encomenda. O código fica só em memória (nunca no endereço) e o backend volta a conferi-lo na entrega.
 */
export function CounterDesk({ canHandOver }: { canHandOver: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Found | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const query = normalizePickupCode(value);
    if (!query) {
      setError(canHandOver ? "Escreva o código do cliente ou o número da encomenda." : "Escreva o número da encomenda.");
      return;
    }
    setBusy(true);
    setError("");
    setFound(null);
    try {
      const result = await billingWrite<WeightOrderLookup>(weightOrderLookupPath, "POST", { query });
      if (result.byPickupCode) setFound({ orderId: result.orderId, code: query, name: result.customerName ?? "" });
      else router.push(weightOrderPagePath(result.orderId));
    } catch (failure) {
      setError(weightWriteErrorMessage(failure, "Não foi possível procurar a encomenda."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      title={canHandOver ? "Entregar ao cliente" : "Abrir uma encomenda"}
      description={
        canHandOver
          ? "O cliente veio à sede? Peça-lhe o código de levantamento: está no extrato da encomenda, na conta dele."
          : "Escreva o número da encomenda para ver pacotes, cobranças e pagamentos."
      }
    >
      <form onSubmit={submit} className="max-w-xl text-sm">
        <label htmlFor="weight-counter-query" className="font-semibold text-[var(--color-text-primary)]">
          {canHandOver ? "Código do cliente ou número da encomenda" : "Número da encomenda"}
        </label>
        {/* Campo e botão na mesma linha (mesma altura); a ajuda fica por baixo, para não desalinhar o botão. */}
        <div className="mt-1.5 flex items-stretch gap-3">
          <input
            id="weight-counter-query"
            className="admin-input min-w-0 flex-1"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={40}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder={canHandOver ? "Ex.: 63RN57BK" : "Ex.: SMZ-ORD-2026-000067"}
            aria-invalid={Boolean(error)}
            aria-describedby="weight-counter-hint"
          />
          <button type="submit" disabled={busy} aria-busy={busy} className={`${primaryButton} shrink-0`}>
            {busy ? "A procurar…" : canHandOver ? "Procurar" : "Abrir"}
          </button>
        </div>
        <p id="weight-counter-hint" className="mt-1 text-xs text-[var(--color-text-secondary)]">
          {canHandOver ? "Com o número (SMZ-ORD-2026-000067 ou só 67) abre a página da encomenda." : "Completo ou só o fim: 67."}
        </p>
      </form>
      {error ? (
        <div className="mt-3">
          <ActionError message={error} />
        </div>
      ) : null}
      {found ? (
        <CounterOrder
          key={`${found.orderId}:${found.code}`}
          found={found}
          onClose={() => {
            setFound(null);
            setValue("");
          }}
        />
      ) : null}
    </Section>
  );
}

/** A encomenda do cliente que está ao balcão: o que leva, se está pago, e um só botão para entregar. */
function CounterOrder({ found, onClose }: { found: Found; onClose: () => void }) {
  const { data: view, error, loading, reload } = useWeightResource<WeightOrderView>(`${WEIGHT_API}/orders/${found.orderId}`);
  const [dialog, setDialog] = useState<ActionRequest | null>(null);
  const [delivered, setDelivered] = useState("");
  if (!view) {
    return (
      <div className="mt-4">
        {loading ? <WeightLoading message="A abrir a encomenda do cliente." /> : null}
        {error ? <WeightLoadError error={error} onRetry={reload} deniedMessage="O seu cargo não consulta esta encomenda." /> : null}
      </div>
    );
  }
  const { ready, problem } = counterStatus(view);
  const totals = weightTotals(view);
  return (
    <div className="mt-4 rounded-2xl border-2 border-[var(--color-danger)] p-4" data-counter-order>
      <p className="break-words font-[family-name:var(--font-sora)] text-lg font-semibold text-[var(--color-text-primary)]">
        {[view.orderCode ?? `Encomenda ${view.orderId}`, found.name].filter(Boolean).join(" · ")}
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <Fact label="Pacotes">{totals.count}</Fact>
        <Fact label="Peso">{formatKg(totals.weightKg)}</Fact>
        <Fact label="Valor do peso">{money(totals.totalMzn)}</Fact>
      </div>
      <div className="mt-3 space-y-3">
        {delivered ? <AdminBanner message={delivered} tone="success" /> : null}
        {!delivered && ready.length > 0 && !problem ? <AdminBanner message="Peso pago: pode entregar." tone="success" /> : null}
        {problem && !(delivered && ready.length === 0) ? <ActionError message={problem} /> : null}
        {ready.length > 0 && view.handover?.choice === "DELIVERY" ? (
          <AdminBanner message="O cliente tinha escolhido entrega em casa. Confirme com ele que leva agora." />
        ) : null}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {ready.length > 0 ? (
          <button
            type="button"
            className={primaryButton}
            onClick={() =>
              setDialog(
                pickupDialog(
                  view,
                  (result) => setDelivered(`${result.packageCount === 1 ? "1 pacote entregue" : `${result.packageCount} pacotes entregues`} ao cliente.`),
                  found,
                ),
              )
            }
          >
            {ready.length === 1 ? "Entregar 1 pacote" : `Entregar ${ready.length} pacotes`}
          </button>
        ) : null}
        <Link href={weightOrderPagePath(view.orderId)} className={`${smallButton} inline-flex min-h-11 items-center px-4`}>
          Abrir encomenda
        </Link>
        <button type="button" className={`${smallButton} min-h-11 px-4`} onClick={onClose}>
          {delivered ? "Próximo cliente" : "Fechar"}
        </button>
      </div>
      <ActionDialog
        request={dialog}
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          reload();
        }}
      />
    </div>
  );
}
