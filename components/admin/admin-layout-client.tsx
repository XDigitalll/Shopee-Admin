"use client";

import Link from "next/link";
import { useRef, useState } from "react";

import { AdminAuthProvider } from "@/components/admin/admin-auth-provider";
import { AdminShell } from "@/components/admin/admin-shell";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { useAdminLiveRefresh } from "@/hooks/use-admin-live-refresh";
import { adminApiFetch } from "@/lib/admin/api-client";
import { increasedNews, type NewsKey } from "@/lib/admin/news";
import { canPerform } from "@/lib/admin/permissions";
import { emitAdminDataChanged } from "@/lib/admin/realtime";
import type { TodayStatsResponse } from "@/lib/admin/types";
import { WEIGHT_OVERDUE_READERS, weightOpenOrdersPath, weightOrdersNeedingTeam, type WeightOpenOrderView } from "@/lib/admin/weight-billing";

const emptyCounters = {
  orders: 0,
  quotes: 0,
  payments: 0,
  delivery: 0,
  orphanOrders: 0,
  prepareProductCount: 0,
  internalOrdersNeedingAction: 0,
  internalCodPrepareCount: 0,
  weight: 0,
};

const NEWS_VISIBLE_MS = 15_000;

const NEWS: Record<NewsKey, { title: string; text: (count: number) => string; href: string; action: string }> = {
  payments: {
    title: "Novo pagamento manual",
    text: (count) => `${count} comprovativo(s) aguardam validação.`,
    href: "/admin/payments?queue=SUBMITTED",
    action: "Abrir validação",
  },
  weight: {
    title: "Encomenda por peso à espera",
    text: (count) => `${count} encomenda(s) por pesar ou com o cliente por avisar.`,
    href: "/admin/weight",
    action: "Abrir cobrança por peso",
  },
  quotes: {
    title: "Novo pedido por cotar",
    text: (count) => `${count} pedido(s) externo(s) aguardam cotação.`,
    href: "/admin/external-quotes",
    action: "Abrir cotações",
  },
  internalCodPrepareCount: {
    title: "Novo pedido COD interno para preparar",
    text: (count) => `${count} pedido(s) COD interno(s) aguardam preparação.`,
    href: "/admin/orders?status=EXECUTION&type=INTERNAL",
    action: "Abrir pedidos internos",
  },
  orders: {
    title: "Novo pedido para tratar",
    text: (count) => `${count} pedido(s) aguardam a equipa.`,
    href: "/admin/orders",
    action: "Abrir pedidos",
  },
};

function InnerLayout({ children }: { children: React.ReactNode }) {
  const { effectiveRole, profile } = useAdminAuth();
  const [counters, setCounters] = useState(emptyCounters);
  const [news, setNews] = useState<NewsKey[]>([]);
  const previousRef = useRef<typeof emptyCounters | null>(null);
  const timersRef = useRef(new Map<NewsKey, number>());
  const canSeeWeight = canPerform(profile, WEIGHT_OVERDUE_READERS);

  function closeNews(key: NewsKey) {
    window.clearTimeout(timersRef.current.get(key));
    timersRef.current.delete(key);
    setNews((current) => current.filter((item) => item !== key));
  }

  function openNews(key: NewsKey, count: number) {
    window.clearTimeout(timersRef.current.get(key));
    timersRef.current.set(key, window.setTimeout(() => closeNews(key), NEWS_VISIBLE_MS));
    setNews((current) => [key, ...current.filter((item) => item !== key)]);

    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      try {
        new Notification(NEWS[key].title, { body: NEWS[key].text(count), tag: `admin-news-${key}` });
      } catch {}
    }
  }

  // Uma falha não apaga os contadores: ficam os últimos conhecidos e o próximo ciclo tenta de novo.
  async function loadCounters() {
    const [stats, weightOrders] = await Promise.all([
      adminApiFetch<TodayStatsResponse>("/api/admin/stats/today?only=badges"),
      canSeeWeight ? adminApiFetch<WeightOpenOrderView[]>(weightOpenOrdersPath).catch(() => null) : null,
    ]);
    const previous = previousRef.current;
    const next = {
      ...emptyCounters,
      ...stats.badges,
      // NaN = ainda desconhecido (falhou logo a primeira leitura): não mostra número nem conta como subida.
      weight: weightOrders ? weightOrdersNeedingTeam(weightOrders) : previous?.weight ?? Number.NaN,
    };
    previousRef.current = next;
    setCounters(next);
    const increased = increasedNews(previous, next);
    for (const key of increased) openNews(key, next[key]);
    // As listas abertas (pedidos, cotações, peso) actualizam-se com o aviso, sem esperar pelo próximo ciclo delas.
    if (increased.length) emitAdminDataChanged();
  }

  // Só com o cargo conhecido: antes disso a primeira leitura saía sem as encomendas por peso e dava um aviso falso.
  useAdminLiveRefresh(loadCounters, { fast: true, enabled: Boolean(effectiveRole) });

  return (
    <>
      <AdminShell counters={counters}>{children}</AdminShell>
      {news.length ? (
        <div className="fixed right-5 top-5 z-[110] w-[min(360px,calc(100vw-2rem))] space-y-3" role="status">
          {news.map((key) => (
            <div
              key={key}
              className="rounded-[24px] border border-[#FDBA74] bg-[#FFF7ED] p-4 text-[#7C2D12] shadow-[0_18px_48px_rgba(15,23,42,0.18)]"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-[family-name:var(--font-sora)] text-sm font-semibold">{NEWS[key].title}</p>
                  <p className="mt-1 text-sm leading-5">{NEWS[key].text(counters[key])}</p>
                </div>
                <button
                  type="button"
                  onClick={() => closeNews(key)}
                  className="rounded-full px-2 text-lg font-semibold leading-6 hover:bg-[#FFEDD5]"
                  aria-label={`Fechar aviso: ${NEWS[key].title}`}
                >
                  ×
                </button>
              </div>
              <Link
                href={NEWS[key].href}
                onClick={() => closeNews(key)}
                className="mt-3 inline-flex rounded-2xl bg-[#C2410C] px-4 py-2 text-sm font-semibold text-white"
              >
                {NEWS[key].action}
              </Link>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}

export function AdminLayoutClient({ children }: { children: React.ReactNode }) {
  return (
    <AdminAuthProvider>
      <InnerLayout>{children}</InnerLayout>
    </AdminAuthProvider>
  );
}
