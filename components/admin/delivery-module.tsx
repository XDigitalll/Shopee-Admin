"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";

import { AttentionDot } from "@/components/admin/attention-dot";
import { CourierCashReminder } from "@/components/admin/courier-cash-reminder";
import { WhatsAppLink, WhatsAppPhone } from "@/components/admin/whatsapp-link";
import {
  AdminBanner,
  AdminConfirmDialog,
  AdminFeedbackDock,
  AdminSectionSkeleton,
  AdminStateCard,
  AdminTableSkeleton,
} from "@/components/admin/feedback-state";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { useAdminLiveRefresh } from "@/hooks/use-admin-live-refresh";
import { adminApiFetch } from "@/lib/admin/api-client";
import { formatMoney, humanizeRole } from "@/lib/admin/format";
import { buildPhoneHref, buildWhatsAppUrl } from "@/lib/admin/whatsapp";
import { isDeliveryActionRequired } from "@/lib/admin/operational-queue";
import { canManageDelivery } from "@/lib/admin/permissions";
import { PAYSUITE_ENABLED } from "@/lib/admin/payment-config";
import type {
  DeliveryActiveOrder,
  DeliveryDriver,
  DeliveryDriversResponse,
  DeliveryHistoryItem,
  DeliveryHistoryResponse,
  DeliveryOrderItem,
  DeliveryPendingOrder,
  DeliveryStatsResponse,
} from "@/lib/admin/types";

const DELIVERY_TABS = [
  { href: "/admin/delivery", label: "Visao geral" },
  { href: "/admin/delivery/pending", label: "No escritorio" },
  { href: "/admin/delivery/active", label: "Em entrega" },
  { href: "/admin/delivery/history", label: "Historico" },
  { href: "/admin/delivery/cash", label: "Dinheiro em mao" },
];

const ISSUE_OPTIONS = [
  { value: "CLIENTE_AUSENTE", label: "Cliente ausente" },
  { value: "ENDERECO_INCORRECTO", label: "Endereco incorrecto" },
  { value: "PEDIDO_DANIFICADO", label: "Pedido danificado" },
  { value: "IMPOSSIVEL_ENTREGAR", label: "Impossivel entregar" },
];

const CLIENT_APP_URL = (process.env.NEXT_PUBLIC_CLIENT_URL || "http://localhost:3000").replace(/\/$/, "");
const READY_FOR_DELIVERY_STATUSES = new Set(["READY_FOR_DELIVERY", "DELIVERY_FAILED"]);
// O backend guarda o tempo estimado em HORAS INTEIRAS (Order.estimatedDeliveryTime, Integer).
// Fraccoes (30 min = 0.5) eram arredondadas para 0 pelo Spring, por isso so se escolhem horas.
const ESTIMATED_DELIVERY_HOUR_PRESETS = [1, 2, 3, 4, 6];
const MAX_ESTIMATED_DELIVERY_HOURS = 72;

type FeedbackState = {
  tone: "success" | "error" | "loading";
  message: string;
} | null;

type PendingFormState = {
  deliveryFee: string;
  estimatedDeliveryTime: string;
  notes: string;
  driverId: string;
};

type DeliveryCollectionModalState = {
  order: DeliveryActiveOrder;
  cashConfirmed: boolean;
  transferReference: string;
  transferPayerName: string;
  transferPayerBank: string;
  paymentUrl: string | null;
  cashExceptionOpen: boolean;
  cashReason: string;
};

// Conta da empresa para onde o cliente transfere na porta (fluxo normal da cobranca).
type DeliveryPayToAccount = {
  method: string;
  accountNumber: string;
  accountHolder: string | null;
  bankName: string | null;
  instructions: string | null;
};

const PAY_TO_METHOD_LABELS: Record<string, string> = {
  MPESA: "M-Pesa",
  EMOLA: "e-Mola",
  BANK_TRANSFER: "Banco",
};

type DeliveryCollectionResponse = {
  orderId: number;
  status: string;
  deliveryPaymentStatus: string | null;
  pendingDeliveryAmount: number | null;
  paymentUrl?: string | null;
  checkoutUrl?: string | null;
  message?: string | null;
};

function formatDateTime(value: string | null | undefined) {
  if (!value) {
    return "—";
  }

  return new Intl.DateTimeFormat("pt-PT", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function formatDuration(minutes: number | null | undefined) {
  if (minutes == null || !Number.isFinite(minutes)) {
    return "—";
  }

  if (minutes < 60) {
    return `${minutes} min`;
  }

  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  return remaining > 0 ? `${hours}h ${remaining}m` : `${hours}h`;
}

// Taxa de sucesso e uma percentagem absoluta (0-100), nao uma variacao: sem sinal "+".
function formatSuccessRate(value: number | null | undefined) {
  const rate = Number(value ?? 0);
  if (!Number.isFinite(rate)) return "0%";
  return `${Number.isInteger(rate) ? rate : rate.toFixed(1)}%`;
}

function formatSmartDate(value: string | null | undefined) {
  if (!value) {
    return "Pendente";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Data invalida";
  }

  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfDate) / 86400000);
  const time = new Intl.DateTimeFormat("pt-PT", { hour: "2-digit", minute: "2-digit" }).format(date);

  if (dayDiff === 0) return `Hoje · ${time}`;
  if (dayDiff === 1) return `Ontem · ${time}`;
  if (dayDiff > 1 && dayDiff < 7) return `ha ${dayDiff} dias`;
  return new Intl.DateTimeFormat("pt-PT", { day: "2-digit", month: "short" }).format(date);
}

function formatDateTooltip(value: string | null | undefined) {
  return value ? formatDateTime(value) : "Sem registo";
}

function getDurationTone(minutes: number | null | undefined) {
  if (minutes == null || !Number.isFinite(minutes)) {
    return "bg-[var(--color-background-tertiary)] text-[var(--color-text-secondary)]";
  }

  if (minutes <= 45) return "bg-[rgba(21,128,61,0.12)] text-[#86efac]";
  if (minutes <= 120) return "bg-[rgba(245,158,11,0.14)] text-[#facc15]";
  return "bg-[rgba(232,67,26,0.14)] text-[#fb923c]";
}

function resolveDeliveryChargeAmount(order: DeliveryActiveOrder) {
  const remainingProductAmount = Math.max(0, Number(order.remainingAmountOnDelivery ?? 0));
  const deliveryFee = Math.max(0, Number(order.deliveryFee ?? 0));
  return remainingProductAmount + deliveryFee;
}

function resolveDeliveryChargeBreakdown(order: DeliveryActiveOrder) {
  const remainingProductAmount = Math.max(0, Number(order.remainingAmountOnDelivery ?? 0));
  const deliveryFee = Math.max(0, Number(order.deliveryFee ?? 0));
  return {
    remainingProductAmount,
    deliveryFee,
    total: remainingProductAmount + deliveryFee,
  };
}

function isDeliveryPaymentResolved(order: DeliveryActiveOrder) {
  const paymentStatus = String(order.paymentStatus ?? "").toUpperCase();
  const deliveryPaymentStatus = String(order.deliveryPaymentStatus ?? "").toUpperCase();
  // Encomenda ja paga: o pagamento principal esta pago, mas a taxa de entrega so conta quando recebida.
  if (order.deliveryFeePrepaid) return ["RECEIVED", "WAIVED"].includes(deliveryPaymentStatus);
  return ["SUCCESS", "VALIDATED", "CONFIRMED", "APPROVED", "COD_COLLECTED", "RECEIVED", "PAID"].includes(paymentStatus)
    || ["RECEIVED", "WAIVED", "PAID", "CONFIRMED"].includes(deliveryPaymentStatus);
}

function hasPendingDeliveryCharge(order: DeliveryActiveOrder) {
  const status = String(order.status ?? "").toUpperCase();
  const paymentStatus = String(order.paymentStatus ?? "").toUpperCase();
  const deliveryPaymentStatus = String(order.deliveryPaymentStatus ?? "").toUpperCase();
  return (
    status === "AWAITING_DELIVERY_PAYMENT"
    || deliveryPaymentStatus === "PENDING"
    || paymentStatus === "COD_PENDING"
    || Number(order.remainingAmountOnDelivery ?? 0) > 0
  ) && !isDeliveryPaymentResolved(order);
}

// Cobrança enviada ao cliente pela página de pagamento. Internamente o backend marca-a como "PAYSUITE"
// (não contacta a PaySuite neste passo); com a PaySuite desligada o cliente paga por transferência e envia comprovativo.
const ACTIVE_CHARGE_MESSAGE = PAYSUITE_ENABLED
  ? "Ja existe uma cobranca PaySuite em curso para este pedido."
  : "Ja foi pedido o pagamento ao cliente. Aguarda o comprovativo antes de cobrar de outra forma.";
const CLIENT_PAYMENT_MODE = PAYSUITE_ENABLED ? "paysuite" : "manual";

function hasActiveCodPaySuiteCharge(order: DeliveryActiveOrder) {
  const paymentStatus = String(order.paymentStatus ?? "").toUpperCase();
  const method = String(order.codPaymentCollectionMethod ?? "").toUpperCase();
  return method === "PAYSUITE"
    && (paymentStatus === "COD_PAYMENT_REQUESTED" || paymentStatus === "PENDING");
}

function buildDeliveryAddressUrl(orderNumber: string, phone: string | null | undefined) {
  const url = new URL(`${CLIENT_APP_URL}/delivery-address/${encodeURIComponent(orderNumber)}`);
  if (phone) {
    url.searchParams.set("phone", phone);
  }
  return url.toString();
}

function buildWhatsappAddressRequestUrl(orderNumber: string, phone: string | null | undefined) {
  const addressUrl = buildDeliveryAddressUrl(orderNumber, phone);
  const text = `Ola! A tua encomenda ${orderNumber} ja chegou a Maputo. Para combinarmos a entrega, confirma a tua morada ou partilha a localizacao aqui: ${addressUrl}`;
  return buildWhatsAppUrl(phone, text);
}

function DriverContactBadge({
  name,
  phone,
}: {
  name: string | null | undefined;
  phone: string | null | undefined;
}) {
  const href = buildPhoneHref(phone);

  return (
    <span className="rounded-full bg-[#EAF3DE] px-3 py-1 text-xs font-semibold text-[#27500A]">
      Estafeta: {name || "Sem estafeta"}
      {phone ? (
        <>
          {" · "}
          {href ? (
            <a href={href} className="hover:underline">
              {phone}
            </a>
          ) : (
            phone
          )}
          <WhatsAppLink
            phone={phone}
            iconOnly
            className="ml-1 inline-flex align-middle text-[#128C7E]"
          />
        </>
      ) : null}
    </span>
  );
}

function buildWhatsappArrivalNoticeUrl(orderNumber: string, phone: string | null | undefined) {
  const text = `Ola! A tua encomenda ${orderNumber} ja chegou a Maputo. Vamos combinar a entrega contigo pelo telefone informado.`;
  return buildWhatsAppUrl(phone, text);
}

function buildCsv(rows: string[][]) {
  return rows
    .map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(","))
    .join("\n");
}

function parseEstimatedDeliveryHours(value: string | null | undefined) {
  const hours = Number(value ?? 0);
  if (!Number.isFinite(hours) || hours <= 0) {
    return 0;
  }
  // Valores antigos com fraccao (ex.: 0.75) arredondam para cima: nunca prometer menos do que 1 hora.
  return Math.min(MAX_ESTIMATED_DELIVERY_HOURS, Math.ceil(hours));
}

function isReadyForDeliveryStatus(status: string | null | undefined) {
  return READY_FOR_DELIVERY_STATUSES.has(String(status ?? "").toUpperCase());
}

function exportCsv(filename: string, rows: string[][]) {
  if (typeof window === "undefined") {
    return;
  }

  const blob = new Blob([buildCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function DeliveryPageFrame({
  eyebrow,
  title,
  description,
  children,
  actions,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const pathname = usePathname();
  const { effectiveRole, profile } = useAdminAuth();
  const deliveryTabs = effectiveRole === "DELIVERY_DRIVER"
    ? DELIVERY_TABS.filter((tab) => tab.href !== "/admin/delivery")
    : DELIVERY_TABS;
  const canManageDrivers = canManageDelivery(profile);

  const tabClass = (active: boolean) =>
    `inline-flex min-h-10 flex-auto items-center justify-center whitespace-nowrap rounded-full border px-3.5 py-2 text-center text-sm font-semibold transition sm:flex-none sm:px-4 ${
      active
        ? "border-[#E8431A] bg-[rgba(232,67,26,0.16)] text-[#FF8066] shadow-[0_10px_24px_rgba(232,67,26,0.12)]"
        : "border-[var(--color-border)] bg-[var(--color-background-secondary)] text-[var(--color-text-secondary)] hover:border-[rgba(232,67,26,0.28)] hover:text-[var(--color-danger)]"
    }`;

  return (
    <div className="space-y-4 sm:space-y-6">
      <section className="admin-card overflow-hidden">
        <div className="flex flex-col gap-4 border-b border-[var(--color-border)] px-4 py-4 sm:gap-5 sm:px-6 sm:py-6 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[var(--color-danger)]">{eyebrow}</p>
            <h1 className="mt-1.5 font-[family-name:var(--font-sora)] text-2xl font-semibold text-[var(--color-text-primary)] sm:mt-2 sm:text-3xl">
              {title}
            </h1>
            <p className="mt-1.5 max-w-3xl text-sm text-[var(--color-text-secondary)] sm:mt-2">{description}</p>
          </div>
          {actions ? (
            <div className="flex flex-wrap gap-2 sm:gap-3 [&>*]:min-h-11 [&>*]:flex-1 [&>*]:justify-center sm:[&>*]:flex-none">{actions}</div>
          ) : null}
        </div>
        {/* No telemovel os separadores passam para a linha seguinte (nada fica escondido) e enchem a largura. */}
        <nav aria-label="Seccoes de entregas" className="px-4 py-3 sm:px-6 sm:py-5">
          <div className="flex flex-wrap gap-2">
            {deliveryTabs.map((tab) => (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={pathname === tab.href ? "page" : undefined}
                className={tabClass(pathname === tab.href)}
              >
                {tab.label}
              </Link>
            ))}
            {canManageDrivers ? (
              <Link
                href="/admin/delivery/drivers"
                aria-current={pathname === "/admin/delivery/drivers" ? "page" : undefined}
                className={tabClass(pathname === "/admin/delivery/drivers")}
              >
                Estafetas
              </Link>
            ) : null}
          </div>
        </nav>
      </section>

      {children}
    </div>
  );
}

function StatCard({
  label,
  value,
  helper,
  accent,
}: {
  label: string;
  value: string;
  helper: string;
  accent: string;
}) {
  return (
    <div className="admin-card h-full p-4 sm:p-5">
      <p className="text-xs text-[var(--color-text-secondary)] sm:text-sm">{label}</p>
      <p className="mt-2 font-[family-name:var(--font-sora)] text-3xl font-semibold sm:mt-4 sm:text-4xl" style={{ color: accent }}>
        {value}
      </p>
      <p className="mt-3 hidden text-sm text-[var(--color-text-secondary)] sm:block">{helper}</p>
    </div>
  );
}

function DeliveryMap({ orders }: { orders: DeliveryActiveOrder[] }) {
  const positions = [
    { top: "18%", left: "16%" },
    { top: "34%", left: "54%" },
    { top: "60%", left: "32%" },
    { top: "44%", left: "78%" },
    { top: "70%", left: "68%" },
  ];

  return (
    <div className="admin-card h-full p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-danger)]">Mapa simples</p>
          <h2 className="mt-2 font-[family-name:var(--font-sora)] text-xl font-semibold">Entregas activas</h2>
        </div>
        <span className="rounded-full bg-[#EAF3DE] px-3 py-1 text-xs font-semibold text-[#27500A]">
          {orders.length} em rota
        </span>
      </div>
      <div className="relative mt-5 h-[320px] overflow-hidden rounded-[28px] border border-[var(--color-border)] bg-[radial-gradient(circle_at_top_left,rgba(232,67,26,0.16),transparent_34%),linear-gradient(180deg,#0f172a_0%,#111827_100%)]">
        <div className="absolute inset-[10%] rounded-[24px] border border-dashed border-white/10" />
        <div className="absolute left-[14%] top-[24%] h-[1px] w-[64%] bg-white/10" />
        <div className="absolute left-[24%] top-[56%] h-[1px] w-[48%] bg-white/10" />
        <div className="absolute left-[30%] top-[18%] h-[58%] w-[1px] bg-white/10" />
        <div className="absolute left-[64%] top-[12%] h-[62%] w-[1px] bg-white/10" />
        {orders.length === 0 ? (
          <div className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-white/70">
            Nao ha entregas activas neste momento.
          </div>
        ) : (
          orders.slice(0, positions.length).map((order, index) => {
            const point = positions[index];
            return (
              <div key={order.id} className="absolute -translate-x-1/2 -translate-y-1/2" style={point}>
                <div className="flex h-4 w-4 items-center justify-center rounded-full bg-[#E8431A] shadow-[0_0_0_6px_rgba(232,67,26,0.16)]">
                  <span className="h-2 w-2 rounded-full bg-white" />
                </div>
                <div className="mt-3 min-w-[160px] rounded-2xl border border-white/10 bg-[rgba(15,23,42,0.82)] px-3 py-2 text-xs text-white/80 shadow-[0_12px_30px_rgba(15,23,42,0.28)]">
                  <p className="font-semibold text-white">{order.driverName || "Estafeta em rota"}</p>
                  <p className="mt-1 truncate">{order.customerName}</p>
                  <p className="mt-1 text-white/55">{formatDuration(order.elapsedMinutes)}</p>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function ActiveDeliveriesList({ orders }: { orders: DeliveryActiveOrder[] }) {
  return (
    <div className="admin-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-danger)]">Rotas em curso</p>
          <h2 className="mt-2 font-[family-name:var(--font-sora)] text-xl font-semibold">Lista de entregas activas</h2>
        </div>
        <Link href="/admin/delivery/active" className="inline-flex min-h-10 shrink-0 items-center text-sm font-semibold text-[var(--color-danger)]">
          Ver tudo
        </Link>
      </div>

      <div className="mt-5 space-y-3">
        {orders.slice(0, 5).map((order) => (
          <article key={order.id} className="rounded-[20px] border border-[var(--color-border)] bg-[var(--color-background-secondary)] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-[family-name:var(--font-sora)] text-lg font-semibold text-[var(--color-text-primary)]">{order.number}</p>
                <p className="mt-1 text-sm font-medium text-[var(--color-text-primary)]">{order.customerName}</p>
                <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{order.driverName || "Sem estafeta"}</p>
              </div>
              <span className="rounded-full bg-[#EAF3DE] px-3 py-1 text-xs font-semibold text-[#27500A]">
                {formatDuration(order.elapsedMinutes)}
              </span>
            </div>
            <DeliveryAddressSummary address={order.address} />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm font-semibold text-[var(--color-text-primary)]">{formatMoney(order.deliveryFee ?? 0)}</span>
              <Link href="/admin/delivery/active" className="inline-flex min-h-10 items-center rounded-full border border-[var(--color-border)] px-4 text-xs font-semibold text-[var(--color-danger)]">
                Acompanhar
              </Link>
            </div>
          </article>
        ))}

        {orders.length === 0 ? (
          <AdminStateCard title="Sem entregas activas" message="Quando uma rota iniciar, ela aparece aqui com estafeta, contacto e morada." compact />
        ) : null}
      </div>
    </div>
  );
}

function createInitialPendingForms(orders: DeliveryPendingOrder[]) {
  return Object.fromEntries(
    orders.map((order) => [
      order.id,
      {
        deliveryFee: order.deliveryFee != null ? String(order.deliveryFee) : "",
        estimatedDeliveryTime:
          order.estimatedDeliveryHours != null ? String(order.estimatedDeliveryHours) : "",
        notes: order.notes ?? "",
        driverId: order.assignedDriverId ?? "",
      } satisfies PendingFormState,
    ]),
  ) as Record<number, PendingFormState>;
}

export function DeliveryDashboardView() {
  const router = useRouter();
  const { effectiveRole } = useAdminAuth();
  const [stats, setStats] = useState<DeliveryStatsResponse | null>(null);
  const [pending, setPending] = useState<DeliveryPendingOrder[]>([]);
  const [active, setActive] = useState<DeliveryActiveOrder[]>([]);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  const loadData = useCallback(async (background = false) => {
    if (effectiveRole === "DELIVERY_DRIVER") {
      return;
    }
    try {
      const [statsPayload, pendingPayload, activePayload] = await Promise.all([
        adminApiFetch<DeliveryStatsResponse>("/api/admin/delivery/stats"),
        adminApiFetch<DeliveryPendingOrder[]>("/api/admin/delivery/pending"),
        adminApiFetch<DeliveryActiveOrder[]>("/api/admin/delivery/active"),
      ]);
      setStats({
        ...statsPayload,
        awaitingAtOffice: pendingPayload.length,
        activeNow: activePayload.length,
      });
      setPending(pendingPayload);
      setActive(activePayload);
      setError("");
    } catch (loadError) {
      if (!background) {
        setError(loadError instanceof Error ? loadError.message : "Nao foi possivel abrir o modulo de entregas.");
      }
    } finally {
      if (!background) {
        setIsLoading(false);
      }
    }
  }, [effectiveRole]);

  useEffect(() => {
    if (effectiveRole === "DELIVERY_DRIVER") {
      router.replace("/admin/delivery/pending");
    }
  }, [effectiveRole, router]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void loadData(false);
    }, 0);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [loadData]);

  useAdminLiveRefresh(() => loadData(true), { intervalMs: 15_000, minIntervalMs: 5_000 });

  const pendingNeedingAction = useMemo(
    () => pending.filter(isDeliveryActionRequired).slice(0, 5),
    [pending]
  );

  if (isLoading) {
    return (
      <AdminSectionSkeleton
        title="A preparar o modulo de entregas"
        message="Estamos a ler o escritorio, as entregas activas e as metricas do dia para esta equipa."
        rows={4}
      />
    );
  }

  return (
    <DeliveryPageFrame
      eyebrow="Operacao local"
      title="Entregas"
      description="Controla o escritorio, define a taxa local, atribui estafetas e acompanha tudo ate a confirmacao no destino."
      actions={
        <>
          <button
            type="button"
            onClick={() =>
              exportCsv("delivery-dashboard.csv", [
                ["Indicador", "Valor"],
                ["No escritorio aguardando", String(stats?.awaitingAtOffice ?? 0)],
                ["Em entrega agora", String(stats?.activeNow ?? 0)],
                ["Entregues hoje", String(stats?.deliveredToday ?? 0)],
                ["Taxa de sucesso", `${stats?.successRate ?? 0}%`],
              ])
            }
            className="admin-button-muted"
          >
            Exportar
          </button>
          <Link href="/admin/delivery/pending" className="admin-button-danger">
            Atribuir entrega
          </Link>
        </>
      }
    >
      {error && !stats ? (
        <AdminStateCard
          tone="error"
          title="Nao foi possivel carregar as entregas"
          message={error}
          action={<button type="button" onClick={() => void loadData(false)} className="admin-button-danger min-h-11 justify-center">Tentar de novo</button>}
        />
      ) : null}
      {error && stats ? <AdminBanner message={error} tone="error" /> : null}

      {stats ? (
      <>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Link href="/admin/delivery/pending" className="block">
          <StatCard label="No escritorio aguardando" value={String(stats?.awaitingAtOffice ?? 0)} helper="Abrir lista para taxar e atribuir estafeta." accent="#E8431A" />
        </Link>
        <Link href="/admin/delivery/active" className="block">
          <StatCard label="Em entrega agora" value={String(stats?.activeNow ?? 0)} helper="Abrir lista de rotas activas." accent="#0F766E" />
        </Link>
        <StatCard label="Entregues hoje" value={String(stats?.deliveredToday ?? 0)} helper="Fechos confirmados desde a meia-noite." accent="#639922" />
        <StatCard label="Taxa de sucesso" value={formatSuccessRate(stats?.successRate)} helper="Entregas concluídas sem problema reportado." accent="#1D4ED8" />
      </div>

      <div className="grid gap-4 sm:gap-6 xl:grid-cols-2">
        <div className="admin-card p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-danger)]">Prioridade imediata</p>
              <h2 className="mt-2 font-[family-name:var(--font-sora)] text-xl font-semibold">Pendentes no escritorio</h2>
            </div>
            <Link href="/admin/delivery/pending" className="inline-flex min-h-10 shrink-0 items-center text-sm font-semibold text-[var(--color-danger)]">
              Ver tudo
            </Link>
          </div>
          <div className="mt-5 space-y-3">
            {(pendingNeedingAction.length > 0 ? pendingNeedingAction : pending.slice(0, 4)).map((order) => {
              const needsAttention = isDeliveryActionRequired(order);
              return (
              <div key={order.id} className={`relative rounded-[24px] border border-[var(--color-border)] bg-[var(--color-background-secondary)] p-4 ${needsAttention ? "ring-1 ring-[rgba(249,115,22,0.18)]" : ""}`}>
                {needsAttention ? <AttentionDot className="absolute right-4 top-4 max-lg:hidden" label="Entrega ainda precisa de acao" /> : null}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="inline-flex items-center gap-2 font-[family-name:var(--font-sora)] text-lg font-semibold text-[var(--color-text-primary)]">
                      {needsAttention ? <AttentionDot label="Entrega ainda precisa de acao" className="lg:hidden" /> : null}
                      {order.number}
                    </p>
                    <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{order.customerName}</p>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${order.deliveryFee ? "bg-[#EAF3DE] text-[#27500A]" : "bg-[#FAEEDA] text-[#633806]"}`}>
                    {order.deliveryFee ? "Preco definido" : "Falta taxar"}
                  </span>
                </div>
                <DeliveryAddressSummary address={order.address} />
                <div className="mt-3 flex flex-wrap gap-2">
                  {(order.items.length > 0 ? order.items.slice(0, 3).map((i) => i.productName) : order.itemsSummary.slice(0, 3)).map((name) => (
                    <span key={name} className="rounded-full bg-[var(--color-background-tertiary)] px-3 py-1 text-xs font-medium text-[var(--color-text-secondary)]">
                      {name}
                    </span>
                  ))}
                </div>
              </div>
              );
            })}
            {pending.length === 0 ? (
              <AdminStateCard title="Sem fila no escritorio" message="Todos os pedidos locais ja seguiram para a rota ou foram fechados." compact />
            ) : null}
          </div>
        </div>

        <ActiveDeliveriesList orders={active} />
      </div>

      <div className="hidden md:block">
        <DeliveryMap orders={active} />
      </div>
      </>
      ) : null}
    </DeliveryPageFrame>
  );
}

const ITEM_ORIGIN_LABELS: Record<string, string> = {
  LOCAL_STOCK: "Stock local",
  EXTERNAL_ORDER: "Compra externa",
};

function OrderItemsTable({ items }: { items: DeliveryOrderItem[] }) {
  return (
    <>
      {/* Telemovel: lista simples, sem colunas cortadas. */}
      <ul className="divide-y divide-[var(--color-border)] rounded-[20px] border border-[var(--color-border)] sm:hidden">
        {items.map((item, index) => (
          <li key={item.productCode ?? index} className="flex items-start justify-between gap-3 px-3 py-2.5">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--color-text-primary)]">
                <span className="text-[var(--color-text-secondary)]">{item.quantity}× </span>
                {item.productName}
              </p>
              <p className="mt-0.5 text-xs text-[var(--color-text-tertiary)]">
                {[item.productCode, ITEM_ORIGIN_LABELS[item.originType] ?? item.originType].filter(Boolean).join(" · ")}
              </p>
            </div>
            <span className="shrink-0 text-sm font-semibold text-[var(--color-text-primary)]">
              {item.subtotal != null ? formatMoney(item.subtotal) : "--"}
            </span>
          </li>
        ))}
      </ul>
    <div className="hidden overflow-hidden rounded-[20px] border border-[var(--color-border)] sm:block">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[var(--color-border)] bg-[var(--color-background-secondary)]">
            <th className="px-4 py-2 text-left text-xs font-semibold text-[var(--color-text-secondary)]">Produto</th>
            <th className="px-4 py-2 text-left text-xs font-semibold text-[var(--color-text-secondary)]">Origem</th>
            <th className="px-4 py-2 text-center text-xs font-semibold text-[var(--color-text-secondary)]">Qtd</th>
            <th className="px-4 py-2 text-right text-xs font-semibold text-[var(--color-text-secondary)]">Unitario</th>
            <th className="px-4 py-2 text-right text-xs font-semibold text-[var(--color-text-secondary)]">Subtotal</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => (
            <tr key={item.productCode ?? index} className="border-b border-[var(--color-border)] last:border-0">
              <td className="px-4 py-2">
                <p className="font-medium text-[var(--color-text-primary)]">{item.productName}</p>
                {item.productCode ? (
                  <p className="text-xs text-[var(--color-text-secondary)]">{item.productCode}</p>
                ) : null}
              </td>
              <td className="px-4 py-2 text-xs font-semibold text-[var(--color-text-secondary)]">{ITEM_ORIGIN_LABELS[item.originType] ?? item.originType}</td>
              <td className="px-4 py-2 text-center text-[var(--color-text-secondary)]">{item.quantity}</td>
              <td className="px-4 py-2 text-right text-[var(--color-text-secondary)]">
                {item.unitPrice != null ? formatMoney(item.unitPrice) : "--"}
              </td>
              <td className="px-4 py-2 text-right font-medium text-[var(--color-text-primary)]">
                {item.subtotal != null ? formatMoney(item.subtotal) : "--"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

function DeliveryAddressDetails({
  order,
  compact = false,
}: {
  order: Pick<
    DeliveryPendingOrder | DeliveryActiveOrder,
    | "customerPhone"
    | "recipientPhone"
    | "number"
    | "address"
    | "deliveryCity"
    | "deliveryNeighborhood"
    | "deliveryStreet"
    | "houseNumber"
    | "deliveryReference"
    | "googleMapsLink"
  >;
  compact?: boolean;
}) {
  const phone = order.recipientPhone || order.customerPhone;
  const whatsappAddressUrl = buildWhatsappAddressRequestUrl(order.number, phone);
  const whatsappArrivalUrl = buildWhatsappArrivalNoticeUrl(order.number, phone);
  const missingAddress =
    !order.deliveryCity ||
    !order.deliveryNeighborhood ||
    !order.deliveryStreet ||
    !order.deliveryReference;
  const rows = [
    ["Rua / Av.", order.deliveryStreet],
    ["Numero da casa", order.houseNumber],
    ["Bairro", order.deliveryNeighborhood],
    ["Cidade", order.deliveryCity],
    ["Referencia", order.deliveryReference],
  ].filter(([, value]) => Boolean(value));

  const actionClass =
    "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-secondary)] px-2 text-xs font-semibold text-[var(--color-text-primary)] transition hover:border-[rgba(232,67,26,0.35)]";

  return (
    <div className={`rounded-[20px] border border-[var(--color-border)] bg-[var(--color-background-tertiary)] ${compact ? "p-3" : "p-3 sm:p-4"}`}>
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--color-danger)]">Contacto e morada</p>
      <p className="mt-2 text-sm font-medium leading-6 text-[var(--color-text-primary)]">{order.address}</p>
      {phone ? (
        <p className="mt-1 text-sm font-semibold">
          <WhatsAppPhone phone={phone} className="text-[var(--color-danger)]" />
        </p>
      ) : (
        <p className="mt-1 text-xs text-[var(--color-text-tertiary)]">Sem telefone registado.</p>
      )}

      {missingAddress ? (
        <div className="mt-3 rounded-2xl border border-[rgba(248,113,113,0.35)] bg-[rgba(248,113,113,0.08)] p-3">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--color-danger)]">Morada pendente</p>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            O cliente ainda nao confirmou todos os dados. Quando a encomenda aparecer em Meus pedidos, ele tera o botao para preencher a morada.
          </p>
        </div>
      ) : null}

      {/* Accoes principais: tres botoes do tamanho de um dedo, lado a lado tambem no telemovel. */}
      <div className="mt-3 grid grid-cols-3 gap-2">
        {phone ? (
          <a href={`tel:${phone}`} className={`${actionClass} border-transparent bg-[var(--color-danger)] text-white`} aria-label="Ligar cliente">
            Ligar
          </a>
        ) : (
          <span className={`${actionClass} opacity-45`} aria-disabled="true">Ligar</span>
        )}
        {missingAddress && whatsappAddressUrl ? (
          <a href={whatsappAddressUrl} target="_blank" rel="noreferrer" className={actionClass} aria-label="Pedir endereco por WhatsApp">
            Pedir morada
          </a>
        ) : whatsappArrivalUrl ? (
          <a href={whatsappArrivalUrl} target="_blank" rel="noreferrer" className={actionClass} aria-label="Informar chegada por WhatsApp">
            WhatsApp
          </a>
        ) : (
          <span className={`${actionClass} opacity-45`} aria-disabled="true">WhatsApp</span>
        )}
        {order.googleMapsLink ? (
          <a href={order.googleMapsLink} target="_blank" rel="noreferrer" className={`${actionClass} text-[var(--color-danger)]`} aria-label="Abrir Google Maps">
            Mapa
          </a>
        ) : (
          <span className={`${actionClass} text-[var(--color-text-tertiary)]`} title="Google Maps nao informado">Sem mapa</span>
        )}
      </div>

      {!compact && rows.length > 0 ? (
        <details className="group mt-3">
          <summary className="cursor-pointer list-none text-xs font-semibold text-[var(--color-text-secondary)] underline-offset-2 hover:underline">
            <span className="group-open:hidden">Ver morada por campos</span>
            <span className="hidden group-open:inline">Esconder campos</span>
          </summary>
          <dl className="mt-2 grid grid-cols-2 gap-2">
            {rows.map(([label, value]) => (
              <div key={label} className={`rounded-2xl bg-[var(--color-background-secondary)] px-3 py-2 ${label === "Referencia" ? "col-span-2" : ""}`}>
                <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--color-text-secondary)]">{label}</dt>
                <dd className="mt-0.5 text-sm font-semibold text-[var(--color-text-primary)] [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
          </dl>
        </details>
      ) : null}
    </div>
  );
}

// Resumo de uma linha usado na visao geral: os detalhes e as accoes ficam nas paginas proprias.
function DeliveryAddressSummary({ address }: { address: string }) {
  return <p className="mt-2 line-clamp-2 text-sm text-[var(--color-text-secondary)]">{address}</p>;
}

export function DeliveryPendingView() {
  const { effectiveRole } = useAdminAuth();
  const [orders, setOrders] = useState<DeliveryPendingOrder[]>([]);
  const [drivers, setDrivers] = useState<DeliveryDriver[]>([]);
  const [forms, setForms] = useState<Record<number, PendingFormState>>({});
  const [feedback, setFeedback] = useState<FeedbackState>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [loadError, setLoadError] = useState("");
  const driverMode = effectiveRole === "DELIVERY_DRIVER";

  const loadData = useCallback(async (background = false) => {
    try {
      const ordersPayload = await adminApiFetch<DeliveryPendingOrder[]>("/api/admin/delivery/pending");
      const driversPayload = driverMode
        ? { content: [] }
        : await adminApiFetch<DeliveryDriversResponse>("/api/admin/delivery/drivers");
      setOrders([...ordersPayload].sort((left, right) => Number(isDeliveryActionRequired(right)) - Number(isDeliveryActionRequired(left))));
      setDrivers(driversPayload.content);
      setForms((current) => {
        const next = createInitialPendingForms(ordersPayload);
        return Object.keys(current).length > 0 ? { ...next, ...current } : next;
      });
      setLoadError("");
      if (!background) {
        setFeedback(null);
      }
    } catch (loadError) {
      if (!background) {
        setLoadError(loadError instanceof Error ? loadError.message : "Nao foi possivel carregar a fila do escritorio.");
      }
    } finally {
      if (!background) {
        setLoading(false);
      }
    }
  }, [driverMode]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void loadData(false);
    }, 0);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [loadData]);

  useAdminLiveRefresh(() => loadData(true), { intervalMs: 15_000, minIntervalMs: 5_000 });

  function updateForm(orderId: number, patch: Partial<PendingFormState>) {
    setForms((current) => ({
      ...current,
      [orderId]: {
        ...current[orderId],
        ...patch,
      },
    }));
  }

  function setEstimatedDeliveryHours(orderId: number, value: string) {
    const hours = parseEstimatedDeliveryHours(value);
    updateForm(orderId, { estimatedDeliveryTime: hours > 0 ? String(hours) : "" });
  }

  async function defineFee(order: DeliveryPendingOrder) {
    if (!isReadyForDeliveryStatus(order.status)) {
      setFeedback({
        tone: "error",
        message: `${order.number} ainda nao esta pronto para entrega. Aguarda que a equipa de pedidos o marque como pronto.`,
      });
      return;
    }

    const form = forms[order.id];
    const fee = Number(form?.deliveryFee ?? 0);
    const estimatedDeliveryHours = parseEstimatedDeliveryHours(form?.estimatedDeliveryTime);
    if (!Number.isFinite(fee) || fee <= 0) {
      setFeedback({ tone: "error", message: `Define um preco de entrega valido para ${order.number}.` });
      return;
    }

    setBusyId(order.id);
    setFeedback({ tone: "loading", message: `A guardar a taxa local de ${order.number} e a preparar a notificacao do cliente.` });
    try {
      await adminApiFetch(`/api/orders/${order.id}/delivery-fee`, {
        method: "PUT",
        body: JSON.stringify({
          deliveryFee: fee,
          estimatedDeliveryTime: estimatedDeliveryHours > 0 ? estimatedDeliveryHours : null,
          notes: form?.notes?.trim() || null,
        }),
      });
      await loadData(true);
      setFeedback({
        tone: "success",
        message: `Taxa definida para ${order.number}. O cliente ja pode ver o valor final e o tempo estimado.`,
      });
    } catch (saveError) {
      setFeedback({
        tone: "error",
        message: saveError instanceof Error ? saveError.message : "Nao foi possivel definir a taxa de entrega.",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function assignDriver(order: DeliveryPendingOrder) {
    if (!isReadyForDeliveryStatus(order.status)) {
      setFeedback({
        tone: "error",
        message: `${order.number} ainda nao esta pronto para atribuir estafeta.`,
      });
      return;
    }

    const driverId = forms[order.id]?.driverId?.trim();
    if (!driverId) {
      setFeedback({ tone: "error", message: `Seleciona um estafeta para ${order.number}.` });
      return;
    }

    setBusyId(order.id);
    setFeedback({ tone: "loading", message: `A atribuir ${order.number} ao estafeta escolhido.` });
    try {
      await adminApiFetch(`/api/orders/${order.id}/assign-driver`, {
        method: "PUT",
        body: JSON.stringify({ driverId }),
      });
      await loadData(true);
      setFeedback({ tone: "success", message: `Entrega ${order.number} atribuida com sucesso.` });
    } catch (saveError) {
      setFeedback({
        tone: "error",
        message: saveError instanceof Error ? saveError.message : "Nao foi possivel atribuir o estafeta.",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function claimDelivery(order: DeliveryPendingOrder) {
    if (!isReadyForDeliveryStatus(order.status)) {
      setFeedback({
        tone: "error",
        message: `${order.number} ainda nao esta pronto para ser pego no escritorio.`,
      });
      return;
    }

    setBusyId(order.id);
    setFeedback({ tone: "loading", message: `A pegar ${order.number} para a tua rota.` });
    try {
      await adminApiFetch(`/api/orders/${order.id}/delivery-claim`, {
        method: "POST",
      });
      await loadData(true);
      setFeedback({ tone: "success", message: `${order.number} ficou atribuido a ti. Define a taxa e inicia a viagem quando estiver pronto.` });
    } catch (saveError) {
      setFeedback({
        tone: "error",
        message: saveError instanceof Error ? saveError.message : "Nao foi possivel pegar esta encomenda.",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function startDelivery(order: DeliveryPendingOrder) {
    if (!isReadyForDeliveryStatus(order.status)) {
      setFeedback({
        tone: "error",
        message: `${order.number} ainda nao esta pronto para sair. Primeiro confirma que esta pronto para entrega.`,
      });
      return;
    }

    setBusyId(order.id);
    setFeedback({ tone: "loading", message: `A iniciar a entrega de ${order.number}.` });
    try {
      await adminApiFetch(`/api/orders/${order.id}/delivery-start`, {
        method: "POST",
      });
      await loadData(true);
      setFeedback({ tone: "success", message: `Entrega ${order.number} enviada para rota.` });
    } catch (saveError) {
      setFeedback({
        tone: "error",
        message: saveError instanceof Error ? saveError.message : "Nao foi possivel iniciar esta entrega.",
      });
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return (
      <AdminSectionSkeleton
        title="A montar pedidos no escritorio"
        message="Estamos a reunir taxa local, motoristas disponiveis e fila de saida para entrega."
        rows={4}
      />
    );
  }

  return (
    <DeliveryPageFrame
      eyebrow="No escritorio"
      title={driverMode ? "Encomendas para pegar" : "Pedidos prontos para sair"}
      description={driverMode
        ? "Ve as encomendas disponiveis no escritorio, pega uma para ti, define a taxa e inicia a viagem."
        : "Define o preco local, avisa o cliente, atribui o estafeta e so depois manda a encomenda para a rua."}
      actions={<Link href="/admin/delivery/active" className="admin-button-muted">Ver entregas activas</Link>}
    >
      <AdminFeedbackDock feedback={feedback} onClose={() => setFeedback(null)} />

      {loadError && orders.length === 0 ? (
        <AdminStateCard
          tone="error"
          title="Nao foi possivel carregar os pedidos"
          message={`${loadError} A lista pode nao estar vazia: tenta de novo.`}
          action={<button type="button" onClick={() => void loadData(false)} className="admin-button-danger min-h-11 justify-center">Tentar de novo</button>}
        />
      ) : orders.length === 0 ? (
        <AdminStateCard
          title={driverMode ? "Sem encomendas disponiveis" : "Sem pedidos no escritorio"}
          message={driverMode ? "Nao ha encomendas no escritorio para pegar neste momento." : "Nao ha encomendas prontas para entrega a aguardar taxa ou saida local."}
        />
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const form = forms[order.id] ?? {
              deliveryFee: "",
              estimatedDeliveryTime: "",
              notes: "",
              driverId: "",
            };
            const estimatedDeliveryHours = parseEstimatedDeliveryHours(form.estimatedDeliveryTime);
            const isRetry = (order.deliveryAttempt ?? 1) > 1;
            const isReadyForDelivery = isReadyForDeliveryStatus(order.status);
            const hasFee = Number(order.deliveryFee ?? Number(form.deliveryFee || 0)) > 0;
            const feeAlreadyNotified = Boolean(order.deliveryFeeSetAt) && !isRetry;
            const hasDriver = Boolean(order.assignedDriverId);
            const canStart = isReadyForDelivery && hasFee && hasDriver;
            const hasSelectedDriver = Boolean(form.driverId?.trim());
            const startBlockReason = !isReadyForDelivery
              ? "Este pedido ainda nao esta pronto para entrega local."
              : driverMode && !hasDriver
                ? "Pega a encomenda primeiro para ela ficar atribuida a ti."
              : !hasFee
                ? "Define e notifica a taxa de entrega antes de iniciar."
              : !feeAlreadyNotified
                ? "Guarda a taxa e notifica o cliente antes de iniciar."
                  : !driverMode && drivers.length === 0
                    ? "Ainda nao ha estafetas disponiveis para atribuir."
                    : !hasDriver && hasSelectedDriver
                      ? "Clica em \"Atribuir a estafeta\" para confirmar o estafeta escolhido."
                      : !hasDriver
                        ? "Seleciona e atribui um estafeta antes de iniciar a entrega."
                        : "";

            return (
              <section key={order.id} className={`admin-card relative p-4 sm:p-5 ${!canStart ? "ring-1 ring-[rgba(249,115,22,0.18)]" : ""}`}>
                <div className="flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
                  <div className="min-w-0 flex-1 space-y-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="rounded-full bg-[rgba(232,67,26,0.1)] px-3 py-1 text-xs font-semibold text-[var(--color-danger)]">
                        {!canStart ? <AttentionDot label="Falta concluir taxa ou estafeta" className="mr-2 h-2.5 w-2.5" /> : null}
                        {order.number}
                      </span>
                      <span className="rounded-full bg-[var(--color-background-tertiary)] px-3 py-1 text-xs font-semibold text-[var(--color-text-secondary)]">
                        {order.sourceStore}
                      </span>
                      {!isReadyForDelivery ? (
                        <span className="rounded-full bg-[#FAEEDA] px-3 py-1 text-xs font-semibold text-[#8A5A00]">
                          Ainda nao pronto
                        </span>
                      ) : null}
                      {order.assignedDriverName ? (
                        <DriverContactBadge name={order.assignedDriverName} phone={order.assignedDriverPhone} />
                      ) : null}
                      {isRetry ? (
                        <span className="rounded-full bg-[#FEF3C7] px-3 py-1 text-xs font-semibold text-[#92400E]">
                          {(order.deliveryAttempt ?? 2)}ª via
                        </span>
                      ) : null}
                    </div>
                    {isRetry && order.lastIssueType ? (
                      <div className="rounded-[18px] border border-[rgba(232,67,26,0.2)] bg-[#FFF0EC] px-4 py-3 text-sm text-[#C13210]">
                        Tentativa anterior falhou — motivo: <strong>{ISSUE_OPTIONS.find((o) => o.value === order.lastIssueType)?.label ?? order.lastIssueType}</strong>. Podes alterar o preco antes de reenviar.
                      </div>
                    ) : null}
                    <div>
                      <h2 className="font-[family-name:var(--font-sora)] text-xl font-semibold text-[var(--color-text-primary)]">
                        {order.customerName}
                      </h2>
                      <div className="mt-3">
                        <DeliveryAddressDetails order={order} />
                      </div>
                      <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
                        Chegada ao escritorio: {formatDateTime(order.officeArrivedAt)}
                      </p>
                    </div>
                    {order.items.length > 0 ? (
                      <OrderItemsTable items={order.items} />
                    ) : order.itemsSummary.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {order.itemsSummary.map((item) => (
                          <span key={item} className="rounded-full bg-[var(--color-background-secondary)] px-3 py-1 text-xs font-medium text-[var(--color-text-secondary)]">
                            {item}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    <div className="grid grid-cols-3 gap-2 rounded-[20px] border border-[var(--color-border)] bg-[var(--color-background-secondary)] p-3 text-sm sm:gap-3 sm:p-4">
                      <div>
                        <p className="text-[10px] uppercase tracking-[0.12em] text-[var(--color-text-tertiary)] sm:text-xs">Subtotal</p>
                        <p className="mt-1 font-semibold text-[var(--color-text-primary)]">{formatMoney(order.baseAmount ?? 0)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-[0.12em] text-[var(--color-text-tertiary)] sm:text-xs">Taxa entrega</p>
                        <p className="mt-1 font-semibold text-[var(--color-text-primary)]">{formatMoney(order.deliveryFee ?? 0)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-[0.12em] text-[var(--color-text-tertiary)] sm:text-xs">Total</p>
                        <p className="mt-1 font-semibold text-[var(--color-danger)]">{formatMoney(order.totalAmount ?? 0)}</p>
                      </div>
                      {order.deliveryFeeSetBy ? (
                        <p className="col-span-3 text-xs text-[var(--color-text-secondary)]">
                          Ultima acao: taxa definida/notificada por {order.deliveryFeeSetBy}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <div className="grid w-full gap-3 xl:w-[440px] xl:shrink-0">
                    <label className="block">
                      <span className="mb-2 block text-sm font-medium text-[var(--color-text-secondary)]">Preco de entrega (MZN)</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={form.deliveryFee}
                        onChange={(event) => updateForm(order.id, { deliveryFee: event.target.value })}
                        disabled={feeAlreadyNotified}
                        className="admin-input w-full"
                      />
                    </label>
                    <div className="block">
                      <span className="mb-2 block text-sm font-medium text-[var(--color-text-secondary)]">Tempo estimado (horas)</span>
                      <div className="relative">
                        <input
                          type="number"
                          inputMode="numeric"
                          min="0"
                          max={MAX_ESTIMATED_DELIVERY_HOURS}
                          step="1"
                          value={estimatedDeliveryHours > 0 ? String(estimatedDeliveryHours) : ""}
                          onChange={(event) => setEstimatedDeliveryHours(order.id, event.target.value)}
                          disabled={feeAlreadyNotified}
                          placeholder="Ex.: 2"
                          aria-label="Tempo estimado em horas"
                          className="admin-input w-full pr-12"
                        />
                        <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-[var(--color-text-secondary)]">
                          h
                        </span>
                      </div>
                      <div className="mt-2 grid grid-cols-5 gap-2">
                        {ESTIMATED_DELIVERY_HOUR_PRESETS.map((hours) => (
                          <button
                            key={hours}
                            type="button"
                            onClick={() => setEstimatedDeliveryHours(order.id, String(hours))}
                            disabled={feeAlreadyNotified}
                            aria-pressed={estimatedDeliveryHours === hours}
                            className={`min-h-10 rounded-full border text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                              estimatedDeliveryHours === hours
                                ? "border-[#E8431A] bg-[rgba(232,67,26,0.16)] text-[#FF8066]"
                                : "border-[var(--color-border)] bg-[var(--color-background-secondary)] text-[var(--color-text-secondary)] hover:border-[rgba(232,67,26,0.28)] hover:text-[var(--color-danger)]"
                            }`}
                          >
                            {hours}h
                          </button>
                        ))}
                      </div>
                    </div>
                    <label className="block">
                      <span className="mb-2 block text-sm font-medium text-[var(--color-text-secondary)]">Notas operacionais</span>
                      <textarea
                        value={form.notes}
                        onChange={(event) => updateForm(order.id, { notes: event.target.value })}
                        disabled={feeAlreadyNotified}
                        className="admin-input min-h-[72px] w-full resize-none"
                        placeholder="Observacoes para a equipa de entrega ou para o cliente."
                      />
                    </label>
                    <div className="grid gap-3 sm:flex sm:flex-wrap">
                      <button
                        type="button"
                        onClick={() => void defineFee(order)}
                        disabled={!isReadyForDelivery || (driverMode && !hasDriver) || feeAlreadyNotified || busyId === order.id}
                        className="admin-button-danger min-h-11 justify-center disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {feeAlreadyNotified ? "Cliente notificado" : busyId === order.id ? "A guardar..." : "Definir preco e notificar cliente"}
                      </button>

                      {driverMode ? (
                        <button
                          type="button"
                          onClick={() => void claimDelivery(order)}
                          disabled={!isReadyForDelivery || hasDriver || busyId === order.id}
                          className="admin-button-muted min-h-11 justify-center disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {hasDriver ? "Ja esta contigo" : busyId === order.id ? "A pegar..." : "Pegar encomenda"}
                        </button>
                      ) : (
                      <div className="grid gap-2 sm:flex sm:min-w-[260px] sm:flex-1 sm:gap-3">
                        <select
                          value={form.driverId}
                          onChange={(event) => updateForm(order.id, { driverId: event.target.value })}
                          aria-label="Estafeta"
                          className="admin-input min-h-11 w-full sm:flex-1"
                        >
                          <option value="">Seleciona o estafeta</option>
                          {drivers.map((driver) => (
                            <option key={driver.id} value={driver.id}>
                              {driver.name} · {humanizeRole("DELIVERY_DRIVER")}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => void assignDriver(order)}
                          disabled={!isReadyForDelivery || !hasFee || busyId === order.id}
                          className="admin-button-muted min-h-11 justify-center disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Atribuir a estafeta
                        </button>
                      </div>
                      )}

                      <button
                        type="button"
                        onClick={() => void startDelivery(order)}
                        disabled={!canStart || busyId === order.id}
                        title={!canStart ? startBlockReason : undefined}
                        className={`${canStart ? "admin-button-danger" : "admin-button-muted"} min-h-11 justify-center disabled:cursor-not-allowed disabled:opacity-50`}
                      >
                        Mandar para entrega
                      </button>
                    </div>
                    {!canStart && startBlockReason ? (
                      <div className="rounded-[20px] border border-[rgba(232,67,26,0.2)] bg-[#FFF0EC] px-4 py-3 text-sm font-medium text-[#C13210]">
                        Nao podes iniciar ainda: {startBlockReason}
                      </div>
                    ) : null}
                    {canStart && feeAlreadyNotified ? (
                      <div className="rounded-[20px] bg-[#EAF3DE] px-4 py-3 text-sm font-medium text-[#27500A]">
                        Cliente ja foi notificado sobre a taxa. Proxima accao: mandar para entrega.
                      </div>
                    ) : null}
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </DeliveryPageFrame>
  );
}

export function DeliveryActiveView() {
  const router = useRouter();
  const { effectiveRole } = useAdminAuth();
  const [orders, setOrders] = useState<DeliveryActiveOrder[]>([]);
  const [feedback, setFeedback] = useState<FeedbackState>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [problemModal, setProblemModal] = useState<{
    order: DeliveryActiveOrder;
    type: string;
    note: string;
  } | null>(null);
  const [confirmOrder, setConfirmOrder] = useState<DeliveryActiveOrder | null>(null);
  const [collectionModal, setCollectionModal] = useState<DeliveryCollectionModalState | null>(null);
  const [payToAccounts, setPayToAccounts] = useState<DeliveryPayToAccount[] | null>(null);
  const [payToAccountsFailed, setPayToAccountsFailed] = useState(false);
  const [markNotCollectedModal, setMarkNotCollectedModal] = useState<{ order: DeliveryActiveOrder; reason: string } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [isPending, startTransition] = useTransition();

  const loadData = useCallback(async (background = false) => {
    try {
      const payload = await adminApiFetch<DeliveryActiveOrder[]>("/api/admin/delivery/active");
      setOrders([...payload].sort((left, right) => Number(isDeliveryActionRequired(right)) - Number(isDeliveryActionRequired(left))));
      setLoadError("");
      if (!background) {
        setFeedback(null);
      }
    } catch (loadError) {
      if (!background) {
        setLoadError(loadError instanceof Error ? loadError.message : "Nao foi possivel carregar as entregas activas.");
      }
    } finally {
      if (!background) {
        setLoading(false);
      }
    }
  }, []);

  async function revalidateActiveOrderForCollection(order: DeliveryActiveOrder) {
    const payload = await adminApiFetch<DeliveryActiveOrder[]>("/api/admin/delivery/active");
    const sorted = [...payload].sort((left, right) => Number(isDeliveryActionRequired(right)) - Number(isDeliveryActionRequired(left)));
    setOrders(sorted);
    return sorted.find((item) => item.id === order.id) ?? null;
  }

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void loadData(false);
    }, 0);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [loadData]);

  useAdminLiveRefresh(() => loadData(true), { intervalMs: 15_000, minIntervalMs: 5_000 });

  const visibleOrders = useMemo(() => orders, [orders]);

  async function confirmDelivery(order: DeliveryActiveOrder, deliveryNote: string) {
    if (order.status !== "OUT_FOR_DELIVERY" && order.status !== "AWAITING_DELIVERY_PAYMENT") {
      setFeedback({
        tone: "error",
        message: `${order.number} ainda nao saiu do escritorio. Inicia a entrega antes de confirmar.`,
      });
      setConfirmOrder(null);
      return;
    }

    if (hasPendingDeliveryCharge(order)) {
      setFeedback({
        tone: "error",
        message: "Ainda existe valor pendente. Faca a cobranca antes de concluir a entrega.",
      });
      setConfirmOrder(null);
      return;
    }

    setBusyId(order.id);
    setFeedback({ tone: "loading", message: `A confirmar a entrega de ${order.number}.` });
    try {
      await adminApiFetch(`/api/orders/${order.id}/delivery-complete`, {
        method: "POST",
        body: JSON.stringify({ deliveryNote }),
      });
      await loadData(true);
      setFeedback({ tone: "success", message: `Entrega ${order.number} confirmada com sucesso.` });
      setConfirmOrder(null);
      router.refresh();
    } catch (saveError) {
      setFeedback({
        tone: "error",
        message: saveError instanceof Error ? saveError.message : "Nao foi possivel confirmar a entrega.",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function reportProblem() {
    if (!problemModal) {
      return;
    }

    const note = problemModal.note.trim();
    if (!note) {
      setFeedback({ tone: "error", message: "Regista uma nota curta antes de reportar o problema." });
      return;
    }

    setBusyId(problemModal.order.id);
    setFeedback({ tone: "loading", message: `A registar o problema da entrega ${problemModal.order.number}.` });
    try {
      await adminApiFetch(`/api/orders/${problemModal.order.id}/delivery-issue`, {
        method: "POST",
        body: JSON.stringify({
          type: problemModal.type,
          note,
        }),
      });
      await loadData(true);
      setFeedback({ tone: "success", message: `Problema registado para ${problemModal.order.number}. O pedido voltou ao escritorio para nova tentativa.` });
      setProblemModal(null);
    } catch (saveError) {
      setFeedback({
        tone: "error",
        message: saveError instanceof Error ? saveError.message : "Nao foi possivel reportar o problema.",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function startAssignedTrip(order: DeliveryActiveOrder) {
    if (!isReadyForDeliveryStatus(order.status)) {
      setFeedback({
        tone: "error",
        message: `${order.number} ainda nao esta pronto para iniciar viagem.`,
      });
      return;
    }

    setBusyId(order.id);
    setFeedback({ tone: "loading", message: `A iniciar a viagem de ${order.number}.` });
    try {
      await adminApiFetch(`/api/orders/${order.id}/delivery-start`, {
        method: "POST",
      });
      await loadData(true);
      setFeedback({ tone: "success", message: `Viagem ${order.number} iniciada. Boa rota.` });
      router.refresh();
    } catch (saveError) {
      setFeedback({
        tone: "error",
        message: saveError instanceof Error ? saveError.message : "Nao foi possivel iniciar a viagem.",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function markNotCollected() {
    if (!markNotCollectedModal) return;
    const reason = markNotCollectedModal.reason.trim();
    if (!reason) {
      setFeedback({ tone: "error", message: "Informe o motivo pelo qual nao foi possivel cobrar." });
      return;
    }
    setBusyId(markNotCollectedModal.order.id);
    setFeedback({ tone: "loading", message: `A registar cobranca nao realizada para ${markNotCollectedModal.order.number}.` });
    try {
      await adminApiFetch(`/api/admin/orders/${markNotCollectedModal.order.id}/cod/mark-not-collected`, {
        method: "PATCH",
        body: JSON.stringify({ reason }),
      });
      await loadData(true);
      setFeedback({ tone: "success", message: `Cobranca nao realizada registada para ${markNotCollectedModal.order.number}. Pedido voltou ao escritorio.` });
      setMarkNotCollectedModal(null);
      router.refresh();
    } catch (saveError) {
      setFeedback({
        tone: "error",
        message: saveError instanceof Error ? saveError.message : "Nao foi possivel registar cobranca nao realizada.",
      });
    } finally {
      setBusyId(null);
    }
  }

  const collectionModalOpen = Boolean(collectionModal);
  useEffect(() => {
    if (!collectionModalOpen || (payToAccounts !== null && !payToAccountsFailed)) return;
    let active = true;
    adminApiFetch<DeliveryPayToAccount[]>("/api/admin/delivery/pay-to-accounts")
      .then((accounts) => {
        if (!active) return;
        setPayToAccounts(Array.isArray(accounts) ? accounts : []);
        setPayToAccountsFailed(false);
      })
      .catch(() => {
        if (!active) return;
        // Volta a tentar na proxima vez que o modal abrir.
        setPayToAccounts([]);
        setPayToAccountsFailed(true);
      });
    return () => {
      active = false;
    };
    // payToAccountsFailed fica fora: so se tenta de novo quando o modal volta a abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collectionModalOpen]);

  async function sendPaySuiteDeliveryCharge(order: DeliveryActiveOrder) {
    if (collectionModal?.order.id !== order.id) {
      setFeedback({ tone: "error", message: "Estado do modal incoerente. Fecha e abre de novo." });
      return;
    }
    let freshOrder: DeliveryActiveOrder | null = null;
    try {
      freshOrder = await revalidateActiveOrderForCollection(order);
    } catch {
      setFeedback({ tone: "error", message: "Nao foi possivel revalidar o estado do pedido antes de gerar a cobranca." });
      return;
    }
    if (!freshOrder) {
      setFeedback({ tone: "error", message: "Este pedido ja nao esta disponivel para cobranca. Actualiza a fila." });
      setCollectionModal(null);
      return;
    }
    if (isDeliveryPaymentResolved(freshOrder)) {
      setFeedback({ tone: "error", message: "Este pagamento ja foi confirmado. Nao e possivel reenviar a cobranca." });
      setCollectionModal(null);
      return;
    }
    if (hasActiveCodPaySuiteCharge(freshOrder)) {
      setFeedback({ tone: "error", message: ACTIVE_CHARGE_MESSAGE });
      setCollectionModal((current) => current && current.order.id === order.id ? { ...current, order: freshOrder } : current);
      return;
    }
    const chargeAmount = resolveDeliveryChargeAmount(freshOrder);
    if (chargeAmount <= 0) {
      setFeedback({ tone: "error", message: `Nao foi possivel determinar o valor a cobrar para ${order.number}. Verifica o pedido.` });
      return;
    }
    setBusyId(freshOrder.id);
    setCollectionModal((current) => current && current.order.id === order.id ? { ...current, order: freshOrder } : current);
    setFeedback({ tone: "loading", message: PAYSUITE_ENABLED ? `A preparar link PaySuite para ${freshOrder.number}.` : `A pedir o pagamento ao cliente de ${freshOrder.number}.` });
    try {
      const result = await adminApiFetch<DeliveryCollectionResponse>(`/api/admin/delivery/orders/${freshOrder.id}/collection`, {
        method: "POST",
        body: JSON.stringify({
          method: "PAYSUITE",
          amount: chargeAmount,
          paySuiteMethod: "MPESA",
          returnUrl: `${CLIENT_APP_URL}/orders/${freshOrder.id}/payment?mode=${CLIENT_PAYMENT_MODE}&purpose=delivery`,
        }),
      });
      await loadData(true);
      const paymentUrl = result.paymentUrl ?? result.checkoutUrl ?? null;
      if (paymentUrl && typeof navigator !== "undefined") {
        await navigator.clipboard?.writeText(paymentUrl).catch(() => undefined);
      }
      setCollectionModal((current) =>
        current && current.order.id === freshOrder.id ? { ...current, paymentUrl } : current,
      );
      setFeedback({ tone: "success", message: PAYSUITE_ENABLED ? "Link de pagamento enviado ao cliente." : "Pagamento pedido ao cliente. Link copiado: envia-o ao cliente para pagar e enviar o comprovativo." });
      router.refresh();
    } catch (saveError) {
      setFeedback({
        tone: "error",
        message: saveError instanceof Error ? saveError.message : (PAYSUITE_ENABLED ? "Nao foi possivel criar a cobranca PaySuite da entrega." : "Nao foi possivel pedir o pagamento ao cliente."),
      });
    } finally {
      setBusyId(null);
    }
  }
  async function registerManualTransfer(order: DeliveryActiveOrder) {
    const transferReference = collectionModal?.transferReference.trim() ?? "";
    if (!transferReference) {
      setFeedback({ tone: "error", message: "Regista a referencia da transferencia antes de enviar para o financeiro." });
      return;
    }
    if (isDeliveryPaymentResolved(order)) {
      setFeedback({ tone: "error", message: "Este pagamento ja foi confirmado. Nao e possivel reenviar a cobranca." });
      return;
    }
    if (hasActiveCodPaySuiteCharge(order)) {
      setFeedback({ tone: "error", message: ACTIVE_CHARGE_MESSAGE });
      return;
    }
    const chargeAmount = resolveDeliveryChargeAmount(order);
    if (!Number.isFinite(chargeAmount) || chargeAmount <= 0) {
      setFeedback({ tone: "error", message: "Nao foi possivel determinar o valor a cobrar para transferencia." });
      return;
    }

    setBusyId(order.id);
    setFeedback({ tone: "loading", message: `A abrir cobranca manual para ${order.number}.` });
    try {
      await adminApiFetch<DeliveryCollectionResponse>(`/api/admin/delivery/orders/${order.id}/collection`, {
        method: "POST",
        body: JSON.stringify({
          method: "MANUAL_TRANSFER",
          amount: chargeAmount,
          transactionReference: transferReference,
          payerName: collectionModal?.transferPayerName.trim() || order.customerName,
          payerBank: collectionModal?.transferPayerBank.trim() || "Transferencia bancaria",
        }),
      });
      await loadData(true);
      setCollectionModal(null);
      setFeedback({ tone: "success", message: `Transferencia registada para ${order.number}. Ficou na fila de pagamentos manuais.` });
      router.push(`/admin/payments?orderId=${order.id}&queue=AWAITING`);
      router.refresh();
    } catch (saveError) {
      setFeedback({
        tone: "error",
        message: saveError instanceof Error ? saveError.message : "Nao foi possivel abrir o fluxo de transferencia.",
      });
    } finally {
      setBusyId(null);
    }
  }
  async function confirmCodCash(order: DeliveryActiveOrder) {
    const amountCollected = resolveDeliveryChargeAmount(order);
    if (!collectionModal?.cashConfirmed || collectionModal.order.id !== order.id) {
      setFeedback({ tone: "error", message: "Confirmo que recebi o dinheiro em maos deve estar assinalado." });
      return;
    }
    // Dinheiro vivo e excepcao: o normal e o cliente transferir para o numero da empresa.
    const cashReason = collectionModal.cashReason.trim();
    if (cashReason.length < 3) {
      setFeedback({ tone: "error", message: "Indica o motivo para receber em dinheiro vivo em vez de transferencia." });
      return;
    }
    if (isDeliveryPaymentResolved(order)) {
      setFeedback({ tone: "error", message: "Este pagamento ja foi confirmado. Nao e possivel confirmar novamente." });
      return;
    }
    if (hasActiveCodPaySuiteCharge(order)) {
      setFeedback({ tone: "error", message: ACTIVE_CHARGE_MESSAGE });
      return;
    }

    if (!Number.isFinite(amountCollected) || amountCollected <= 0) {
      setFeedback({ tone: "error", message: "Nao foi possivel determinar o valor recebido em dinheiro." });
      return;
    }

    setBusyId(order.id);
    setFeedback({ tone: "loading", message: `A confirmar recebimento de dinheiro para ${order.number}.` });
    try {
      await adminApiFetch<DeliveryCollectionResponse>(`/api/admin/delivery/orders/${order.id}/collection`, {
        method: "POST",
        body: JSON.stringify({
          method: "CASH",
          amountCollected,
          amount: amountCollected,
          cashReason,
        }),
      });
      setOrders(prev => prev.map(o =>
        o.id === order.id
          ? { ...o, deliveryPaymentStatus: "RECEIVED", remainingAmountOnDelivery: 0, paymentStatus: "COD_COLLECTED" }
          : o
      ));
      setCollectionModal(null);
      // Auto-complete delivery after cash received — consistent with PaySuite flow.
      // deliveryPaymentStatus is now RECEIVED so the BFF pre-check passes.
      try {
        await adminApiFetch(`/api/orders/${order.id}/delivery-complete`, {
          method: "POST",
          body: JSON.stringify({ deliveryNote: "Dinheiro recebido em maos. Entrega concluida." }),
        });
        setFeedback({ tone: "success", message: `Entrega ${order.number} concluida. Dinheiro em maos: transfere-o para o numero da empresa.` });
      } catch {
        setFeedback({ tone: "success", message: `Dinheiro recebido para ${order.number}. Ja podes confirmar a entrega.` });
      }
      await loadData(true);
      router.refresh();
    } catch (saveError) {
      setFeedback({
        tone: "error",
        message: saveError instanceof Error ? saveError.message : "Nao foi possivel confirmar o pagamento COD.",
      });
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return (
      <AdminSectionSkeleton
        title="A abrir entregas activas"
        message="Estamos a seguir as rotas em curso, os estafetas e o tempo desde a saida do escritorio."
        rows={4}
      />
    );
  }

  return (
    <DeliveryPageFrame
      eyebrow="Rotas activas"
      title="Em entrega agora"
      description={effectiveRole === "DELIVERY_DRIVER"
        ? "Aqui entram as viagens atribuidas a ti. Inicia a viagem quando saires e depois fecha ou reporta incidente."
        : "Aqui entram entregas em rota, prontas para acompanhamento, fecho ou reporte de incidente."}
      actions={<Link href="/admin/delivery/history" className="admin-button-muted">Ver historico</Link>}
    >
      <AdminFeedbackDock feedback={feedback} onClose={() => setFeedback(null)} />

      <CourierCashReminder />

      {loadError && visibleOrders.length === 0 ? (
        <AdminStateCard
          tone="error"
          title="Nao foi possivel carregar as entregas"
          message={`${loadError} A lista pode nao estar vazia: tenta de novo.`}
          action={<button type="button" onClick={() => void loadData(false)} className="admin-button-danger min-h-11 justify-center">Tentar de novo</button>}
        />
      ) : visibleOrders.length === 0 ? (
        <AdminStateCard
          title="Sem entregas activas"
          message={effectiveRole === "DELIVERY_DRIVER" ? "Nao tens rotas activas neste momento." : "Nao ha entregas em curso agora."}
        />
      ) : (
        <div className="grid gap-4">
          {visibleOrders.map((order) => {
            const isAwaitingPayment = order.status === "AWAITING_DELIVERY_PAYMENT";
            const isOnRoute = order.status === "OUT_FOR_DELIVERY" || isAwaitingPayment;
            const isCod = order.paymentMethod === "CASH_ON_DELIVERY";
            const chargeAmount = resolveDeliveryChargeAmount(order);
            const deliveryChargePending = hasPendingDeliveryCharge(order);
            const activeCodPaySuite = hasActiveCodPaySuiteCharge(order);
            const needsAttention = isDeliveryActionRequired(order);

            return (
            <section key={order.id} className={`admin-card relative p-4 sm:p-5 ${needsAttention ? "ring-1 ring-[rgba(249,115,22,0.18)]" : ""}`}>
              <div className="flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
                <div className="min-w-0 flex-1 space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="rounded-full bg-[rgba(232,67,26,0.1)] px-3 py-1 text-xs font-semibold text-[var(--color-danger)]">
                      {needsAttention ? <AttentionDot label="Entrega ainda precisa de acao" className="mr-2 h-2.5 w-2.5" /> : null}
                      {order.number}
                    </span>
                    <DriverContactBadge name={order.driverName} phone={order.driverPhone} />
                    {!isOnRoute ? (
                      <span className="rounded-full bg-[#FAEEDA] px-3 py-1 text-xs font-semibold text-[#8A5A00]">
                        Viagem por iniciar
                      </span>
                    ) : isAwaitingPayment ? (
                      <span className="rounded-full bg-[#EEF2FF] px-3 py-1 text-xs font-semibold text-[#4338CA]">
                        Aguardando pagamento da entrega
                      </span>
                    ) : null}
                    {isCod ? (
                      <span className="rounded-full bg-[#FEF3C7] px-3 py-1 text-xs font-semibold text-[#92400E]">
                        COD
                      </span>
                    ) : null}
                    <span className="rounded-full bg-[var(--color-background-tertiary)] px-3 py-1 text-xs font-semibold text-[var(--color-text-secondary)]">
                      {order.sourceStore}
                    </span>
                    {(order.deliveryAttempt ?? 1) > 1 ? (
                      <span className="rounded-full bg-[#FEF3C7] px-3 py-1 text-xs font-semibold text-[#92400E]">
                        {order.deliveryAttempt}ª via
                      </span>
                    ) : null}
                  </div>
                  <div>
                    <h2 className="font-[family-name:var(--font-sora)] text-xl font-semibold text-[var(--color-text-primary)]">
                      {order.customerName}
                    </h2>
                    <div className="mt-3">
                      <DeliveryAddressDetails order={order} compact />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 sm:gap-3">
                    <div className="rounded-[18px] bg-[var(--color-background-secondary)] px-3 py-2.5 sm:px-4 sm:py-3">
                      <p className="text-[10px] uppercase tracking-[0.12em] text-[var(--color-text-tertiary)] sm:text-xs">Saiu</p>
                      <p className="mt-1 text-sm font-semibold text-[var(--color-text-primary)]" title={formatDateTime(order.leftOfficeAt)}>
                        {isOnRoute ? formatSmartDate(order.leftOfficeAt) : "No escritorio"}
                      </p>
                    </div>
                    <div className="rounded-[18px] bg-[var(--color-background-secondary)] px-3 py-2.5 sm:px-4 sm:py-3">
                      <p className="text-[10px] uppercase tracking-[0.12em] text-[var(--color-text-tertiary)] sm:text-xs">Em rota ha</p>
                      <p className="mt-1 text-sm font-semibold text-[var(--color-text-primary)]">{formatDuration(order.elapsedMinutes)}</p>
                    </div>
                    <div className="rounded-[18px] bg-[var(--color-background-secondary)] px-3 py-2.5 sm:px-4 sm:py-3">
                      <p className="text-[10px] uppercase tracking-[0.12em] text-[var(--color-text-tertiary)] sm:text-xs">Taxa</p>
                      <p className="mt-1 text-sm font-semibold text-[var(--color-text-primary)]">{formatMoney(order.deliveryFee ?? 0)}</p>
                    </div>
                  </div>
                </div>
                <div className="flex w-full flex-col gap-3 xl:w-auto xl:min-w-[280px] [&>a]:min-h-11 [&>button]:min-h-11">
                  {!isOnRoute ? (
                    <button
                      type="button"
                      onClick={() => void startAssignedTrip(order)}
                      disabled={busyId === order.id}
                      className="admin-button-danger justify-center disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busyId === order.id ? "A iniciar..." : "Iniciar viagem"}
                    </button>
                  ) : null}

                  {isOnRoute ? (
                    <>
                      {activeCodPaySuite ? (
                        <>
                          <div className="rounded-[18px] bg-[#EEF2FF] px-4 py-3 text-sm font-medium text-[#4338CA]">
                            <p className="font-semibold">{PAYSUITE_ENABLED ? "Pagamento em curso (PaySuite)" : "Aguardando comprovativo do cliente"}</p>
                            <p className="mt-1 text-xs">{PAYSUITE_ENABLED ? "Aguarda a confirmacao do cliente antes de cobrar novamente." : "O cliente paga por transferencia e envia o comprovativo. A equipa financeira confirma."}</p>
                          </div>
                          <a
                            href={`${CLIENT_APP_URL}/orders/${order.id}/payment?mode=${CLIENT_PAYMENT_MODE}&purpose=delivery`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="admin-button-muted justify-center text-center"
                          >
                            Reenviar link
                          </a>
                        </>
                      ) : (isCod || deliveryChargePending) ? (
                        <button
                          type="button"
                          onClick={() => setCollectionModal({
                            order,
                            cashConfirmed: false,
                            transferReference: "",
                            transferPayerName: "",
                            transferPayerBank: "",
                            paymentUrl: null,
                            cashExceptionOpen: false,
                            cashReason: "",
                          })}
                          disabled={busyId === order.id}
                          className="admin-button-danger justify-center disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {busyId === order.id ? "A registar..." : "Cobrar cliente"}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setConfirmOrder(order)}
                        disabled={busyId === order.id || deliveryChargePending}
                        className="admin-button-muted justify-center disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Confirmar entrega
                      </button>
                      {deliveryChargePending && !activeCodPaySuite ? (
                        <p className="rounded-[18px] bg-[#EEF2FF] px-4 py-3 text-sm font-medium text-[#4338CA]">
                          Valor pendente: {formatMoney(chargeAmount)}. Resolve a cobranca antes de concluir a entrega.
                        </p>
                      ) : null}
                    </>
                  ) : null}

                  {isOnRoute && !isAwaitingPayment ? (
                    <button
                      type="button"
                      onClick={() => setProblemModal({ order, type: ISSUE_OPTIONS[0].value, note: "" })}
                      className="admin-button-muted justify-center"
                    >
                      Reportar problema
                    </button>
                  ) : null}

                  {isAwaitingPayment ? (
                    <button
                      type="button"
                      onClick={() => setMarkNotCollectedModal({ order, reason: "" })}
                      disabled={busyId === order.id}
                      className="admin-button-muted justify-center disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Nao consegui cobrar
                    </button>
                  ) : null}

                  {!isOnRoute ? (
                    <p className="rounded-[18px] bg-[#FAEEDA] px-4 py-3 text-sm font-medium text-[#8A5A00]">
                      Ja te foi atribuido. Clica em iniciar viagem quando saires do escritorio.
                    </p>
                  ) : null}
                </div>
              </div>
            </section>
            );
          })}
        </div>
      )}

      {collectionModal ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-[rgba(15,23,42,0.58)] px-3 py-4 sm:px-4 sm:py-6 backdrop-blur-sm" onClick={() => setCollectionModal(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Cobranca pendente do pedido"
            className="admin-modal-panel flex w-full max-w-xl flex-col rounded-[22px] border border-[var(--color-border)] bg-[var(--color-background-secondary)] shadow-[0_24px_80px_rgba(15,23,42,0.22)] sm:rounded-[30px]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="admin-modal-body p-4 sm:p-6">
              <div className="hidden h-12 w-12 items-center justify-center rounded-full bg-[rgba(232,67,26,0.12)] text-[var(--color-danger)] sm:flex">
                MT
              </div>
              <h2 className="font-[family-name:var(--font-sora)] text-lg font-semibold text-[var(--color-text-primary)] sm:mt-4 sm:text-xl">
                Cobranca pendente do pedido
              </h2>
              {collectionModal.order.deliveryFeePrepaid ? (
                // Encomenda ja paga: falta so a taxa de entrega (quem quer entrega paga sempre a taxa).
                <p className="mt-2 rounded-[16px] bg-[#EFF6FF] px-3 py-2 text-sm text-[#1D4ED8]">
                  Encomenda ja paga. O cliente paga so a taxa de entrega.
                </p>
              ) : (
                <p className="mt-2 hidden text-sm leading-6 text-[var(--color-text-secondary)] sm:block">
                  Escolhe como o cliente vai pagar o saldo pendente do produto junto com a taxa de entrega.
                </p>
              )}
              <div className="mt-3 rounded-[20px] border border-[var(--color-border)] bg-[var(--color-background-tertiary)] px-4 py-3 sm:mt-4 sm:py-4">
                <p className="text-xs uppercase tracking-[0.16em] text-[var(--color-text-tertiary)]">O cliente vai pagar</p>
                <p className="mt-1 font-[family-name:var(--font-sora)] text-2xl font-semibold text-[var(--color-danger)] sm:text-3xl">
                  {formatMoney(resolveDeliveryChargeBreakdown(collectionModal.order).total)}
                </p>
                <div className="mt-3 space-y-1.5 border-t border-[var(--color-border)] pt-2.5 sm:mt-4 sm:space-y-2 sm:pt-3">
                  <div className={`${collectionModal.order.deliveryFeePrepaid ? "hidden" : "flex"} justify-between gap-4 text-sm text-[var(--color-text-secondary)]`}>
                    <span>Produto pendente</span>
                    <span className="font-semibold text-[var(--color-text-primary)]">
                      {formatMoney(resolveDeliveryChargeBreakdown(collectionModal.order).remainingProductAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4 text-sm text-[var(--color-text-secondary)]">
                    <span>Taxa de entrega</span>
                    <span className="font-semibold text-[var(--color-text-primary)]">
                      {formatMoney(resolveDeliveryChargeBreakdown(collectionModal.order).deliveryFee)}
                    </span>
                  </div>
                  <div className="hidden justify-between gap-4 rounded-2xl bg-[var(--color-background-secondary)] px-3 py-2 text-sm sm:flex">
                    <span className="font-black text-[var(--color-text-primary)]">TOTAL</span>
                    <span className="font-[family-name:var(--font-sora)] font-semibold text-[var(--color-danger)]">
                      {formatMoney(resolveDeliveryChargeBreakdown(collectionModal.order).total)}
                    </span>
                  </div>
                </div>
              </div>
              <div className="mt-4 grid gap-3 sm:mt-5">
                {/* 1. Normal: o cliente transfere para o numero da empresa e o estafeta regista a referencia. */}
                <div className="rounded-[18px] border-2 border-[var(--color-danger)] bg-[var(--color-background-secondary)] p-4">
                  <p className="text-sm font-black text-[var(--color-text-primary)]">Cliente transfere para o numero da empresa</p>
                  <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                    Forma normal de cobrar. O dinheiro entra directamente na conta da empresa.
                  </p>
                  <div className="mt-3 grid gap-2">
                    {payToAccounts === null ? (
                      <p className="text-xs text-[var(--color-text-tertiary)]">A carregar o numero da empresa...</p>
                    ) : payToAccountsFailed ? (
                      <p className="rounded-xl bg-[#FEE2E2] px-3 py-2 text-xs text-[#991B1B]">
                        Nao foi possivel carregar o numero da empresa. Fecha e abre de novo; se continuar, confirma o numero com as Financas.
                      </p>
                    ) : payToAccounts.length === 0 ? (
                      <p className="rounded-xl bg-[#FEF3C7] px-3 py-2 text-xs text-[#92400E]">
                        Nenhuma conta da empresa configurada. Pede as Financas para configurar em Financas &gt; Definicoes de pagamento.
                      </p>
                    ) : (
                      payToAccounts.map((account) => (
                        <div
                          key={`${account.method}-${account.accountNumber}`}
                          className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background-tertiary)] px-3 py-2 text-sm"
                        >
                          <p className="font-black text-[var(--color-text-primary)] [overflow-wrap:anywhere]">
                            {PAY_TO_METHOD_LABELS[account.method] ?? account.method}
                            {account.bankName ? ` · ${account.bankName}` : ""}: {account.accountNumber}
                          </p>
                          {account.accountHolder ? (
                            <p className="text-xs text-[var(--color-text-secondary)]">Titular: {account.accountHolder}</p>
                          ) : null}
                        </div>
                      ))
                    )}
                  </div>
                  <div className="mt-3 grid gap-3">
                    <input
                      value={collectionModal.transferReference}
                      onChange={(event) =>
                        setCollectionModal((current) =>
                          current ? { ...current, transferReference: event.target.value } : current,
                        )
                      }
                      className="admin-input w-full"
                      placeholder="Referencia da transferencia"
                    />
                    <input
                      value={collectionModal.transferPayerName}
                      onChange={(event) =>
                        setCollectionModal((current) =>
                          current ? { ...current, transferPayerName: event.target.value } : current,
                        )
                      }
                      className="admin-input w-full"
                      placeholder="Nome do pagador"
                    />
                    <input
                      value={collectionModal.transferPayerBank}
                      onChange={(event) =>
                        setCollectionModal((current) =>
                          current ? { ...current, transferPayerBank: event.target.value } : current,
                        )
                      }
                      className="admin-input w-full"
                      placeholder="Banco / carteira (M-Pesa, e-Mola...)"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void registerManualTransfer(collectionModal.order)}
                    disabled={
                      busyId === collectionModal.order.id
                      || !collectionModal.transferReference.trim()
                      || resolveDeliveryChargeAmount(collectionModal.order) <= 0
                      || isDeliveryPaymentResolved(collectionModal.order)
                      || hasActiveCodPaySuiteCharge(collectionModal.order)
                    }
                    className="admin-button-danger mt-3 w-full justify-center disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Registar transferencia
                  </button>
                </div>

                {/* 2. Alternativa: o cliente paga depois pela pagina de pagamento (nao em encomendas ja pagas). */}
                {collectionModal.order.deliveryFeePrepaid ? null : (
                <button
                  type="button"
                  onClick={() => void sendPaySuiteDeliveryCharge(collectionModal.order)}
                  disabled={
                    busyId === collectionModal.order.id
                    || resolveDeliveryChargeAmount(collectionModal.order) <= 0
                    || isDeliveryPaymentResolved(collectionModal.order)
                    || hasActiveCodPaySuiteCharge(collectionModal.order)
                  }
                  className="admin-button-muted justify-center disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {PAYSUITE_ENABLED ? "Enviar link PaySuite ao cliente" : "Pedir ao cliente: transferencia + comprovativo"}
                </button>
                )}
                {collectionModal.paymentUrl ? (
                  <div className="rounded-[18px] border border-[#BFDBFE] bg-[#EFF6FF] p-3 text-sm text-[#1D4ED8]">
                    <p className="font-semibold">Link de pagamento gerado e copiado.</p>
                    <p className="mt-1 text-xs" style={{ color: "#3B82F6" }}>{PAYSUITE_ENABLED ? "Envia este link ao cliente para ele escolher o método de pagamento." : "Envia este link ao cliente: ele vê os dados para M-Pesa, e-Mola ou banco e envia o comprovativo."}</p>
                    <p className="mt-1 break-all text-xs">{collectionModal.paymentUrl}</p>
                    <a
                      href={collectionModal.paymentUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-2 inline-flex text-xs font-black underline"
                    >
                      Abrir página de pagamento
                    </a>
                  </div>
                ) : null}

                {/* 3. Excepcao: dinheiro vivo, com motivo. O estafeta transfere depois para a empresa. */}
                {collectionModal.cashExceptionOpen ? (
                  <div className="rounded-[18px] border border-[#FCD34D] bg-[#FFFBEB] p-4">
                    <p className="text-sm font-black text-[#92400E]">Excepcao: cliente paga em dinheiro vivo</p>
                    <p className="mt-1 text-xs text-[#92400E]">
                      O dinheiro fica contigo e tens de o transferir para o numero da empresa em &quot;Dinheiro em mao&quot;. As Financas confirmam a recepcao.
                    </p>
                    <textarea
                      value={collectionModal.cashReason}
                      onChange={(event) =>
                        setCollectionModal((current) =>
                          current ? { ...current, cashReason: event.target.value } : current,
                        )
                      }
                      className="admin-input mt-3 min-h-[72px] w-full"
                      maxLength={300}
                      aria-label="Motivo do dinheiro vivo"
                      placeholder="Motivo (ex.: cliente sem saldo, sem rede)"
                    />
                    <label className="mt-3 flex items-start gap-3 text-sm font-semibold text-[var(--color-text-primary)]">
                      <input
                        type="checkbox"
                        checked={collectionModal.cashConfirmed}
                        onChange={(event) =>
                          setCollectionModal((current) =>
                            current ? { ...current, cashConfirmed: event.target.checked } : current,
                          )
                        }
                        className="mt-1 h-4 w-4"
                      />
                      <span>Confirmo que recebi o dinheiro em maos</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => void confirmCodCash(collectionModal.order)}
                      disabled={
                        busyId === collectionModal.order.id
                        || !collectionModal.cashConfirmed
                        || collectionModal.cashReason.trim().length < 3
                        || resolveDeliveryChargeAmount(collectionModal.order) <= 0
                        || isDeliveryPaymentResolved(collectionModal.order)
                        || hasActiveCodPaySuiteCharge(collectionModal.order)
                      }
                      className="admin-button-muted mt-3 w-full justify-center disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Receber em dinheiro
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      setCollectionModal((current) => (current ? { ...current, cashExceptionOpen: true } : current))
                    }
                    className="text-center text-xs font-semibold text-[var(--color-text-tertiary)] underline"
                  >
                    Cliente so tem dinheiro vivo? (excepcao)
                  </button>
                )}
              </div>
            </div>
            <div className="admin-modal-footer border-t border-[var(--color-border)] p-4 sm:p-6">
              <button
                type="button"
                onClick={() => setCollectionModal(null)}
                disabled={busyId === collectionModal.order.id}
                className="admin-button-muted w-full justify-center disabled:opacity-60"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <AdminConfirmDialog
        open={Boolean(confirmOrder)}
        title="Confirmar entrega ao cliente?"
        message="Esta acao vai marcar o pedido como entregue e fechar a rota deste estafeta."
        confirmLabel="Confirmar entrega"
        danger
        pending={isPending}
        onCancel={() => setConfirmOrder(null)}
        onConfirm={() => {
          if (!confirmOrder) {
            return;
          }
          startTransition(() => void confirmDelivery(confirmOrder, "Entrega confirmada no modulo de delivery."));
        }}
      />

      <AdminConfirmDialog
        open={Boolean(markNotCollectedModal)}
        title="Marcar cobranca como nao realizada?"
        message="O pedido volta para o escritorio como entrega falhada e sai da lista de entregas activas. Indica o motivo."
        confirmLabel="Confirmar"
        danger
        pending={busyId === markNotCollectedModal?.order.id}
        onCancel={() => setMarkNotCollectedModal(null)}
        onConfirm={() => void markNotCollected()}
      >
        {markNotCollectedModal ? (
          <textarea
            value={markNotCollectedModal.reason}
            onChange={(event) =>
              setMarkNotCollectedModal((current) =>
                current ? { ...current, reason: event.target.value } : current,
              )
            }
            className="admin-input min-h-[80px] w-full resize-none"
            placeholder="Motivo: cliente ausente, recusou pagar, telefone desligado..."
          />
        ) : null}
      </AdminConfirmDialog>

      <AdminConfirmDialog
        open={Boolean(problemModal)}
        title="Reportar problema na entrega?"
        message="Escolhe o tipo de incidente e regista uma nota curta para a equipa acompanhar."
        confirmLabel="Registar problema"
        pending={busyId === problemModal?.order.id}
        onCancel={() => setProblemModal(null)}
        onConfirm={() => {
          void reportProblem();
        }}
      >
        {problemModal ? (
          <div className="space-y-3">
            <select
              value={problemModal.type}
              onChange={(event) =>
                setProblemModal((current) =>
                  current ? { ...current, type: event.target.value } : current,
                )
              }
              className="admin-input w-full"
            >
              {ISSUE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <textarea
              value={problemModal.note}
              onChange={(event) =>
                setProblemModal((current) =>
                  current ? { ...current, note: event.target.value } : current,
                )
              }
              className="admin-input min-h-[90px] w-full resize-none"
              placeholder="O que aconteceu no local?"
            />
          </div>
        ) : null}
      </AdminConfirmDialog>
    </DeliveryPageFrame>
  );
}

function DeliveryHistoryKpiCard({
  label,
  value,
  detail,
  tone = "neutral",
}: {
  label: string;
  value: string;
  detail: string;
  tone?: "green" | "amber" | "orange" | "blue" | "neutral";
}) {
  const toneClass = {
    green: "from-[rgba(21,128,61,0.18)] to-[rgba(15,23,42,0.24)] text-[#86efac]",
    amber: "from-[rgba(245,158,11,0.18)] to-[rgba(15,23,42,0.24)] text-[#facc15]",
    orange: "from-[rgba(232,67,26,0.22)] to-[rgba(15,23,42,0.24)] text-[#fb923c]",
    blue: "from-[rgba(56,189,248,0.18)] to-[rgba(15,23,42,0.24)] text-[#7dd3fc]",
    neutral: "from-[rgba(148,163,184,0.14)] to-[rgba(15,23,42,0.24)] text-[var(--color-text-primary)]",
  }[tone];

  return (
    <article className={`group min-w-0 rounded-[18px] border border-[rgba(148,163,184,0.16)] bg-gradient-to-br ${toneClass} p-3 shadow sm:min-h-[132px] sm:p-4 sm:shadow-[0_18px_42px_rgba(2,6,23,0.24)] transition duration-200 hover:-translate-y-0.5 hover:border-[rgba(232,67,26,0.32)]`}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--color-text-secondary)]">{label}</p>
        <span className="h-2 w-2 rounded-full bg-current shadow-[0_0_18px_currentColor]" aria-hidden="true" />
      </div>
      <p className="mt-2 font-[family-name:var(--font-sora)] text-lg font-semibold tracking-normal text-[var(--color-text-primary)] sm:mt-4 sm:text-2xl" title={value}>
        <span className="block truncate">{value}</span>
      </p>
      <p className="mt-2 hidden text-xs leading-5 text-[var(--color-text-secondary)] sm:block">{detail}</p>
    </article>
  );
}

function DeliveryHistoryStatusBadge({ item }: { item: DeliveryHistoryItem }) {
  const isDelivered = item.status === "DELIVERED";
  const label = isDelivered ? "Entregue" : "Incidente";
  const classes = isDelivered
    ? "border-[rgba(21,128,61,0.28)] bg-[rgba(21,128,61,0.12)] text-[#86efac]"
    : "border-[rgba(245,158,11,0.3)] bg-[rgba(245,158,11,0.14)] text-[#fbbf24]";

  return (
    <span className={`inline-flex items-center justify-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${classes}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current shadow-[0_0_12px_currentColor]" aria-hidden="true" />
      {label}
    </span>
  );
}

function DeliveryMiniTimeline({ item }: { item: DeliveryHistoryItem }) {
  const hasIssue = item.status === "PROBLEM";
  const steps = [
    { label: "Saiu", active: Boolean(item.leftOfficeAt), tone: "bg-[#38bdf8]" },
    { label: hasIssue ? "Incidente" : "Em rota", active: true, tone: hasIssue ? "bg-[#f59e0b]" : "bg-[#f59e0b]" },
    { label: hasIssue ? "Fechado" : "Entregue", active: Boolean(item.deliveredAt) || hasIssue, tone: hasIssue ? "bg-[#fb923c]" : "bg-[#22c55e]" },
  ];

  return (
    <div className="grid grid-cols-3 items-start gap-2">
      {steps.map((step, index) => (
        <div key={step.label} className="relative">
          {index < steps.length - 1 ? (
            <span className="absolute left-[18px] top-[9px] h-px w-[calc(100%+0.5rem)] bg-[var(--color-border-strong)]" aria-hidden="true" />
          ) : null}
          <div className="relative z-10 flex flex-col gap-2">
            <span className={`h-5 w-5 rounded-full border-4 border-[var(--color-background-secondary)] ${step.active ? step.tone : "bg-[var(--color-border-strong)]"} shadow-[0_0_18px_rgba(255,255,255,0.08)]`} />
            <span className="text-[11px] font-semibold text-[var(--color-text-secondary)]">{step.label}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function DeliveryHistoryRow({
  item,
  expanded,
  onToggle,
}: {
  item: DeliveryHistoryItem;
  expanded: boolean;
  onToggle: () => void;
}) {
  const issueLabel = item.issueType ? ISSUE_OPTIONS.find((option) => option.value === item.issueType)?.label ?? item.issueType : "Sem incidente";

  return (
    <article className="group rounded-[20px] border border-[var(--color-border)] bg-[linear-gradient(135deg,rgba(15,23,42,0.96),rgba(19,31,52,0.88))] p-3.5 shadow-[0_18px_48px_rgba(2,6,23,0.26)] transition duration-200 hover:-translate-y-0.5 hover:border-[rgba(232,67,26,0.3)]">
      <div className="grid gap-4 xl:grid-cols-[1.2fr_1.1fr_0.8fr_auto] xl:items-center">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-[rgba(232,67,26,0.24)] bg-[rgba(232,67,26,0.1)] px-3 py-1 text-xs font-semibold text-[#fb923c]">
              {item.number}
            </span>
            <DeliveryHistoryStatusBadge item={item} />
          </div>
          <p className="mt-2 truncate font-[family-name:var(--font-sora)] text-lg font-semibold text-[var(--color-text-primary)] sm:mt-3">{item.customerName}</p>
          <div className="mt-2 flex flex-wrap gap-2 text-xs text-[var(--color-text-secondary)]">
            <span>{item.sourceStore || "Shopee X Digital"}</span>
            <span className="text-[var(--color-border-strong)]">/</span>
            <span>Maputo operacional</span>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 rounded-[14px] bg-[rgba(148,163,184,0.08)] px-3 py-2">
            <span className="text-xs text-[var(--color-text-secondary)]">Estafeta</span>
            <span className="truncate text-sm font-semibold text-[var(--color-text-primary)]">{item.driverName || "Nao atribuido"}</span>
          </div>
          <div className="hidden sm:block">
            <DeliveryMiniTimeline item={item} />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:gap-3 xl:grid-cols-1">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-tertiary)]">Saida</p>
            <p className="mt-1 text-sm font-semibold text-[var(--color-text-primary)]" title={formatDateTooltip(item.leftOfficeAt)}>{formatSmartDate(item.leftOfficeAt)}</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-tertiary)]">Entrega</p>
            <p className="mt-1 text-sm font-semibold text-[var(--color-text-primary)]" title={formatDateTooltip(item.deliveredAt)}>{formatSmartDate(item.deliveredAt)}</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-tertiary)]">Duracao</p>
            <span className={`mt-1 inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${getDurationTone(item.durationMinutes)}`}>
              {formatDuration(item.durationMinutes)}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 xl:flex-col xl:items-end">
          <div className="text-left xl:text-right">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-tertiary)]">Taxa</p>
            <p className="mt-1 font-[family-name:var(--font-sora)] text-lg font-semibold text-[var(--color-text-primary)]">{formatMoney(item.deliveryFee ?? 0)}</p>
          </div>
          <button type="button" onClick={onToggle} aria-expanded={expanded} className="min-h-10 rounded-full border border-[var(--color-border-strong)] px-4 py-2 text-xs font-semibold text-[var(--color-text-primary)] transition hover:border-[rgba(232,67,26,0.42)] hover:bg-[rgba(232,67,26,0.08)]">
            {expanded ? "Fechar" : "Detalhes"}
          </button>
        </div>
      </div>

      {expanded ? (
        <div className="mt-4 grid grid-cols-2 gap-2 border-t border-[var(--color-border)] pt-4 md:grid-cols-4 md:gap-3">
          <div className="rounded-[14px] bg-[rgba(148,163,184,0.08)] p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-tertiary)]">Registro</p>
            <p className="mt-2 text-sm font-semibold text-[var(--color-text-primary)]">{item.number}</p>
            <p className="mt-1 text-xs text-[var(--color-text-secondary)]">ID interno #{item.id}</p>
          </div>
          <div className="rounded-[14px] bg-[rgba(148,163,184,0.08)] p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-tertiary)]">Incidente</p>
            <p className="mt-2 text-sm font-semibold text-[var(--color-text-primary)]">{issueLabel}</p>
            <p className="mt-1 text-xs text-[var(--color-text-secondary)]">{item.status === "DELIVERED" ? "Fecho concluido sem problema registado." : "Requer leitura operacional."}</p>
          </div>
          <div className="rounded-[14px] bg-[rgba(148,163,184,0.08)] p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-tertiary)]">Prova</p>
            <p className="mt-2 text-sm font-semibold text-[var(--color-text-primary)]">Associada ao fluxo</p>
            <p className="mt-1 text-xs text-[var(--color-text-secondary)]">Sem anexo adicional neste resumo.</p>
          </div>
          <div className="rounded-[14px] bg-[rgba(148,163,184,0.08)] p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-text-tertiary)]">SLA</p>
            <p className="mt-2 text-sm font-semibold text-[var(--color-text-primary)]">{formatDuration(item.durationMinutes)}</p>
            <p className="mt-1 text-xs text-[var(--color-text-secondary)]">Calculado entre saida e fecho.</p>
          </div>
        </div>
      ) : null}
    </article>
  );
}

export function DeliveryHistoryView() {
  const { effectiveRole } = useAdminAuth();
  const [history, setHistory] = useState<DeliveryHistoryResponse | null>(null);
  const [drivers, setDrivers] = useState<DeliveryDriver[]>([]);
  const [filters, setFilters] = useState({
    driverId: "",
    status: "",
    sourceStore: "",
    period: "",
    page: 0,
    size: 10,
  });
  const [quickSearch, setQuickSearch] = useState("");
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadData = useCallback(async (background = false) => {
    try {
      const params = new URLSearchParams({
        driverName: filters.driverId,
        status: filters.status,
        sourceStore: filters.sourceStore,
        period: filters.period,
        page: String(filters.page),
        size: String(filters.size),
      });
      const historyPayload = await adminApiFetch<DeliveryHistoryResponse>(`/api/admin/delivery/history?${params.toString()}`);
      const driversPayload = effectiveRole === "DELIVERY_DRIVER"
        ? { content: [] }
        : await adminApiFetch<DeliveryDriversResponse>("/api/admin/delivery/drivers");
      setHistory({
        ...historyPayload,
        content: Array.isArray(historyPayload.content) ? historyPayload.content : [],
        page: Number(historyPayload.page ?? 0),
        size: Number(historyPayload.size ?? filters.size),
        totalElements: Number(historyPayload.totalElements ?? historyPayload.content?.length ?? 0),
        totalPages: Math.max(1, Number(historyPayload.totalPages ?? 1)),
      });
      setDrivers(Array.isArray(driversPayload.content) ? driversPayload.content : []);
      setError("");
    } catch (loadError) {
      if (!background) {
        setError(loadError instanceof Error ? loadError.message : "Nao foi possivel carregar o historico de entregas.");
      }
    } finally {
      if (!background) {
        setLoading(false);
      }
    }
  }, [effectiveRole, filters.driverId, filters.page, filters.period, filters.size, filters.sourceStore, filters.status]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void loadData(false);
    }, 0);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [loadData]);

  if (loading) {
    return (
      <AdminSectionSkeleton
        title="A carregar historico"
        message="Estamos a compor o registo de entregas concluidas e ocorrencias desta operacao."
        rows={3}
      />
    );
  }

  const historyItems = Array.isArray(history?.content) ? history.content : [];
  const historyPage = Number(history?.page ?? 0);
  const historyTotalPages = Math.max(1, Number(history?.totalPages ?? 1));
  const filteredHistoryItems = historyItems.filter((item) => {
    const term = quickSearch.trim().toLowerCase();
    if (!term) return true;
    return [
      item.number,
      item.customerName,
      item.driverName ?? "",
      item.sourceStore,
      item.issueType ?? "",
      item.status,
    ].join(" ").toLowerCase().includes(term);
  });
  const deliveredCount = historyItems.filter((item) => item.status === "DELIVERED").length;
  const incidentCount = historyItems.filter((item) => item.status === "PROBLEM").length;
  const averageFee = historyItems.length
    ? historyItems.reduce((total, item) => total + Number(item.deliveryFee ?? 0), 0) / historyItems.length
    : 0;
  const durationSamples = historyItems
    .map((item) => item.durationMinutes)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  const averageDuration = durationSamples.length
    ? Math.round(durationSamples.reduce((total, value) => total + value, 0) / durationSamples.length)
    : null;
  const todayKey = new Date().toDateString();
  const deliveredToday = historyItems.filter((item) => item.deliveredAt && new Date(item.deliveredAt).toDateString() === todayKey).length;
  const driverWins = historyItems.reduce<Record<string, number>>((acc, item) => {
    const name = item.driverName || "Nao atribuido";
    acc[name] = (acc[name] ?? 0) + 1;
    return acc;
  }, {});
  const bestDriver = Object.entries(driverWins).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Sem dados";
  const hasActiveFilters = Boolean(filters.driverId || filters.status || filters.sourceStore || filters.period || quickSearch);

  return (
    <DeliveryPageFrame
      eyebrow="Historico logistico"
      title="Historico de entregas"
      description="Consulta de entregas concluidas, incidentes e desempenho operacional."
      actions={
        <button
          type="button"
          onClick={() =>
            exportCsv(
              "delivery-history.csv",
              [
                ["Pedido", "Cliente", "Estafeta", "Taxa", "Saiu", "Entregue", "Duracao", "Estado"],
                ...filteredHistoryItems.map((item) => [
                  item.number,
                  item.customerName,
                  item.driverName ?? "",
                  String(item.deliveryFee ?? 0),
                  item.leftOfficeAt ?? "",
                  item.deliveredAt ?? "",
                  formatDuration(item.durationMinutes),
                  item.status,
                ]),
              ],
            )
          }
          className="admin-button-muted"
        >
          Exportar
        </button>
      }
    >
      {error && !history ? (
        <AdminStateCard
          tone="error"
          title="Nao foi possivel carregar o historico"
          message={error}
          action={<button type="button" onClick={() => void loadData(false)} className="admin-button-danger min-h-11 justify-center">Tentar de novo</button>}
        />
      ) : null}
      {error && history ? <AdminBanner message={error} tone="error" /> : null}

      {history ? (
      <>
      <section className="overflow-hidden rounded-[24px] border border-[rgba(148,163,184,0.16)] bg-[radial-gradient(circle_at_top_left,rgba(232,67,26,0.14),transparent_34%),linear-gradient(135deg,rgba(15,23,42,0.96),rgba(9,17,31,0.9))] p-4 shadow-[0_24px_70px_rgba(2,6,23,0.3)] sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#fb923c]">Resumo</p>
          <div className="rounded-full border border-[rgba(148,163,184,0.18)] bg-[rgba(15,23,42,0.52)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text-secondary)] sm:text-sm">
            {filteredHistoryItems.length} nesta pagina · {history?.totalElements ?? 0} no historico
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
          <DeliveryHistoryKpiCard label="Concluidas" value={String(deliveredCount)} detail="Nesta pagina" tone="green" />
          <DeliveryHistoryKpiCard label="Taxa media entrega" value={formatMoney(averageFee)} detail="Media da pagina carregada" tone="orange" />
          <DeliveryHistoryKpiCard label="Tempo medio" value={formatDuration(averageDuration)} detail="Entre saida e fecho" tone="blue" />
          <DeliveryHistoryKpiCard label="Entregas hoje" value={String(deliveredToday)} detail="Fechadas nesta data" tone="green" />
          <DeliveryHistoryKpiCard label="Incidentes" value={String(incidentCount)} detail="Ocorrencias visiveis" tone="amber" />
          <DeliveryHistoryKpiCard label="Melhor estafeta" value={bestDriver} detail="Maior volume nesta vista" tone="neutral" />
        </div>
      </section>

      <section className="rounded-[22px] border border-[var(--color-border)] bg-[rgba(15,23,42,0.58)] p-3 shadow-[0_18px_42px_rgba(2,6,23,0.2)] sm:p-4">
        <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-3 lg:items-center">
          {effectiveRole === "DELIVERY_DRIVER" ? null : (
            <select
              value={filters.driverId}
              onChange={(event) => setFilters((current) => ({ ...current, driverId: event.target.value, page: 0 }))}
              className="admin-input min-h-12"
            >
              <option value="">Todos os estafetas</option>
              {drivers.map((driver) => (
                <option key={driver.id} value={driver.name}>
                  {driver.name}
                </option>
              ))}
            </select>
          )}
          <select
            value={filters.status}
            onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value, page: 0 }))}
            className="admin-input min-h-12"
          >
            <option value="">Todos os estados</option>
            <option value="DELIVERED">Entregue</option>
            <option value="PROBLEM">Com problema</option>
          </select>
          <input
            type="date"
            aria-label="Dia"
            value={filters.period}
            onChange={(event) => setFilters((current) => ({ ...current, period: event.target.value, page: 0 }))}
            className="admin-input min-h-12"
          />
          <input
            type="text"
            value={filters.sourceStore}
            onChange={(event) => setFilters((current) => ({ ...current, sourceStore: event.target.value, page: 0 }))}
            className="admin-input min-h-12"
            placeholder="Loja origem"
          />
          <input
            type="search"
            value={quickSearch}
            onChange={(event) => setQuickSearch(event.target.value)}
            className="admin-input col-span-2 min-h-12 lg:col-span-1"
            placeholder="Procurar pedido, cliente, estafeta"
          />
          <button
            type="button"
            disabled={!hasActiveFilters}
            onClick={() => {
              setFilters({ driverId: "", status: "", sourceStore: "", period: "", page: 0, size: filters.size });
              setQuickSearch("");
            }}
            className="admin-button-muted col-span-2 min-h-12 justify-center px-4 text-sm disabled:cursor-not-allowed disabled:opacity-45 lg:col-span-1"
          >
            Limpar filtros
          </button>
        </div>
      </section>

      <section className="space-y-3">
        {!history ? (
          <AdminTableSkeleton columns={4} rows={4} />
        ) : historyItems.length === 0 ? (
          <AdminStateCard title="Sem historico nesta combinacao" message="Ajusta os filtros para ver entregas fechadas ou problemas registados." compact />
        ) : filteredHistoryItems.length === 0 ? (
          <AdminStateCard title="Sem resultado na busca rapida" message="Remove a busca local ou altera os filtros para encontrar outros registos." compact />
        ) : (
          filteredHistoryItems.map((item) => (
            <DeliveryHistoryRow
              key={`${item.id}-${item.status}`}
              item={item}
              expanded={expandedId === item.id}
              onToggle={() => setExpandedId((current) => (current === item.id ? null : item.id))}
            />
          ))
        )}
      </section>

      {history ? (
        <div className="flex flex-col gap-3 rounded-[20px] border border-[var(--color-border)] bg-[rgba(15,23,42,0.54)] px-5 py-4 text-sm text-[var(--color-text-secondary)] md:flex-row md:items-center md:justify-between">
          <span>
            Pagina {historyPage + 1} de {historyTotalPages} · {history?.totalElements ?? 0} registos
          </span>
          <div className="grid grid-cols-2 gap-2 md:flex">
            <button
              type="button"
              disabled={historyPage === 0}
              onClick={() => setFilters((current) => ({ ...current, page: Math.max(current.page - 1, 0) }))}
              className="admin-button-muted justify-center disabled:opacity-50"
            >
              Anterior
            </button>
            <button
              type="button"
              disabled={historyPage + 1 >= historyTotalPages}
              onClick={() => setFilters((current) => ({ ...current, page: current.page + 1 }))}
              className="admin-button-muted justify-center disabled:opacity-50"
            >
              Seguinte
            </button>
          </div>
        </div>
      ) : null}
      </>
      ) : null}
    </DeliveryPageFrame>
  );
}

function generateTempPassword() {
  return `DX-${Math.random().toString(36).slice(2, 6)}-${Date.now().toString().slice(-4)}`;
}

export function DeliveryDriversView() {
  const { effectiveRole, profile } = useAdminAuth();
  const [drivers, setDrivers] = useState<DeliveryDriver[]>([]);
  const [feedback, setFeedback] = useState<FeedbackState>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
  });

  // Ver a lista: quem gere entregas (o backend autoriza /admin/delivery/drivers com CAN_MANAGE_DELIVERY).
  // Criar contas: so SUPER_ADMIN (o backend so autoriza /super-admin/** a esse papel).
  const allowed = canManageDelivery(profile);
  const canCreateDrivers = effectiveRole === "SUPER_ADMIN";

  const loadDrivers = useCallback(async (background = false) => {
    try {
      const payload = await adminApiFetch<DeliveryDriversResponse>("/api/admin/delivery/drivers");
      setDrivers(payload.content);
      setLoadError("");
      if (!background) {
        setFeedback(null);
      }
    } catch (loadError) {
      if (!background) {
        setLoadError(loadError instanceof Error ? loadError.message : "Nao foi possivel carregar os estafetas.");
      }
    } finally {
      if (!background) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      if (!allowed) {
        setLoading(false);
        return;
      }
      void loadDrivers(false);
    }, 0);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [allowed, loadDrivers]);

  if (!allowed) {
    return <AdminStateCard title="Acesso restrito" message="So gestores de entregas, admins e super admins podem ver os estafetas." />;
  }

  async function createDriver() {
    const firstName = form.firstName.trim();
    const lastName = form.lastName.trim();
    const email = form.email.trim();
    if (!firstName || !lastName || !email) {
      setFeedback({ tone: "error", message: "Preenche nome, apelido e email do novo estafeta." });
      return;
    }

    setSaving(true);
    setFeedback({ tone: "loading", message: "A criar o novo estafeta no painel administrativo." });
    try {
      await adminApiFetch("/api/super-admin/admins", {
        method: "POST",
        body: JSON.stringify({
          firstName,
          lastName,
          email,
          phone: form.phone.trim(),
          role: "DELIVERY_DRIVER",
          password: generateTempPassword(),
        }),
      });
      setForm({ firstName: "", lastName: "", email: "", phone: "" });
      await loadDrivers(true);
      setFeedback({ tone: "success", message: "Estafeta criado com sucesso." });
    } catch (saveError) {
      setFeedback({
        tone: "error",
        message: saveError instanceof Error ? saveError.message : "Nao foi possivel criar o estafeta.",
      });
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <AdminSectionSkeleton
        title="A preparar a equipa de delivery"
        message="Estamos a carregar disponibilidade, volume do dia e taxa de sucesso dos estafetas."
        rows={3}
      />
    );
  }

  return (
    <DeliveryPageFrame
      eyebrow="Equipa"
      title="Gerir estafetas"
      description={canCreateDrivers
        ? "Acompanha o volume de cada estafeta e cria contas novas de estafeta."
        : "Acompanha o volume de cada estafeta. Contas novas sao criadas pelo super admin."}
    >
      <AdminFeedbackDock feedback={feedback} onClose={() => setFeedback(null)} />

      <div className={`grid gap-4 sm:gap-6 ${canCreateDrivers ? "xl:grid-cols-[minmax(0,1fr)_360px]" : ""}`}>
        <div className="space-y-4">
          {loadError && drivers.length === 0 ? (
            <AdminStateCard
              tone="error"
              title="Nao foi possivel carregar os estafetas"
              message={loadError}
              action={<button type="button" onClick={() => void loadDrivers(false)} className="admin-button-danger min-h-11 justify-center">Tentar de novo</button>}
            />
          ) : drivers.length === 0 ? (
            <AdminStateCard title="Sem estafetas registados" message={canCreateDrivers ? "Cria o primeiro estafeta para comecar a atribuir entregas." : "Pede ao super admin para criar a conta do primeiro estafeta."} />
          ) : (
            drivers.map((driver) => (
              <section key={driver.id} className="admin-card p-4 sm:p-5">
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                    <div className="flex h-12 w-12 shrink-0 items-center sm:h-14 sm:w-14 justify-center rounded-full bg-[rgba(232,67,26,0.12)] font-[family-name:var(--font-sora)] text-lg font-semibold text-[var(--color-danger)]">
                      {driver.name
                        .split(" ")
                        .filter(Boolean)
                        .slice(0, 2)
                        .map((part) => part[0]?.toUpperCase())
                        .join("")}
                    </div>
                    <div className="min-w-0">
                      <h2 className="font-[family-name:var(--font-sora)] text-lg font-semibold text-[var(--color-text-primary)] sm:text-xl">{driver.name}</h2>
                      <p className="mt-1 text-sm text-[var(--color-text-secondary)] [overflow-wrap:anywhere]">{driver.email}</p>
                    </div>
                  </div>
                  {driver.availability ? (
                  <span className={`self-start rounded-full px-3 py-1 text-xs font-semibold md:self-auto ${driver.availability === "AVAILABLE" ? "bg-[#EAF3DE] text-[#27500A]" : driver.availability === "ON_DELIVERY" ? "bg-[#E6F4FF] text-[#0C4A6E]" : "bg-[#F3F4F6] text-[#475569]"}`}>
                    {driver.availability === "AVAILABLE" ? "Disponivel" : driver.availability === "ON_DELIVERY" ? "Em rota" : "Offline"}
                  </span>
                  ) : null}
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4">
                  <div className="rounded-[18px] bg-[var(--color-background-secondary)] px-3 py-2.5 sm:px-4 sm:py-3">
                    <p className="text-xs uppercase tracking-[0.16em] text-[var(--color-text-tertiary)]">Hoje</p>
                    <p className="mt-2 font-[family-name:var(--font-sora)] text-2xl font-semibold text-[var(--color-text-primary)]">{driver.deliveriesToday}</p>
                  </div>
                  <div className="rounded-[18px] bg-[var(--color-background-secondary)] px-3 py-2.5 sm:px-4 sm:py-3">
                    <p className="text-xs uppercase tracking-[0.16em] text-[var(--color-text-tertiary)]">Total</p>
                    <p className="mt-2 font-[family-name:var(--font-sora)] text-2xl font-semibold text-[var(--color-text-primary)]">{driver.deliveriesTotal}</p>
                  </div>
                  <div className="rounded-[18px] bg-[var(--color-background-secondary)] px-3 py-2.5 sm:px-4 sm:py-3">
                    <p className="text-xs uppercase tracking-[0.16em] text-[var(--color-text-tertiary)]">Sucesso</p>
                    <p className="mt-2 font-[family-name:var(--font-sora)] text-2xl font-semibold text-[#639922]">{formatSuccessRate(driver.successRate)}</p>
                  </div>
                  <div className="rounded-[18px] bg-[var(--color-background-secondary)] px-3 py-2.5 sm:px-4 sm:py-3">
                    <p className="text-xs uppercase tracking-[0.16em] text-[var(--color-text-tertiary)]">Telefone</p>
                    {driver.phone ? (
                      <WhatsAppPhone phone={driver.phone} className="mt-2 text-sm font-semibold text-[var(--color-danger)]" />
                    ) : (
                      <p className="mt-2 text-sm font-semibold text-[var(--color-text-primary)]">Sem telefone</p>
                    )}
                  </div>
                </div>
              </section>
            ))
          )}
        </div>

        {canCreateDrivers ? (
        <aside className="admin-card p-4 sm:p-5">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-danger)]">Novo estafeta</p>
          <h2 className="mt-2 font-[family-name:var(--font-sora)] text-xl font-semibold text-[var(--color-text-primary)]">Criar conta de estafeta</h2>
          <div className="mt-4 space-y-3">
            <input value={form.firstName} onChange={(event) => setForm((current) => ({ ...current, firstName: event.target.value }))} className="admin-input w-full" placeholder="Primeiro nome" autoComplete="off" />
            <input value={form.lastName} onChange={(event) => setForm((current) => ({ ...current, lastName: event.target.value }))} className="admin-input w-full" placeholder="Apelido" autoComplete="off" />
            <input type="email" inputMode="email" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} className="admin-input w-full" placeholder="Email" autoComplete="off" />
            <input type="tel" inputMode="tel" value={form.phone} onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} className="admin-input w-full" placeholder="Telefone" autoComplete="off" />
            <div className="rounded-[22px] bg-[#FFF0EC] px-4 py-3 text-sm text-[#C13210]">
              A conta e criada com o papel de <strong>estafeta</strong>.
            </div>
            <button type="button" onClick={() => void createDriver()} disabled={saving} className="admin-button-danger min-h-11 w-full justify-center">
              {saving ? "A criar..." : "Criar estafeta"}
            </button>
          </div>
        </aside>
        ) : null}
      </div>
    </DeliveryPageFrame>
  );
}
