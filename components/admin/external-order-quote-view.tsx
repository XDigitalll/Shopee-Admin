"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { CancelReasonField, validateCancelReason } from "@/components/admin/cancel-reason-field";
import { AdminConfirmDialog, AdminSectionSkeleton } from "@/components/admin/feedback-state";
import { WhatsAppPhone } from "@/components/admin/whatsapp-link";
import { useAdminLiveRefresh } from "@/hooks/use-admin-live-refresh";
import { useAdminAuth } from "@/hooks/useAdminAuth";
import { adminApiFetch } from "@/lib/admin/api-client";
import { formatDate, formatMoney, humanizeOrderStatus } from "@/lib/admin/format";
import { buildOrderWhatsAppMessage } from "@/lib/admin/whatsapp";
import { describeRequestPhotos } from "@/lib/admin/order-request-photos";
import type { OrderLine } from "@/lib/admin/billing";
import {
  activeQuoteLines,
  firstLineWithoutPrice,
  initialLinePrices,
  lineStoreLabel,
  linesBaseAmount,
  quotesPerProduct,
  toQuoteLinePrices,
  type LinePrices,
} from "@/lib/admin/quote-lines";
import {
  firstGroupWithoutRate,
  groupLinesByRoute,
  initialLineRoutes,
  previewRouteGroup,
  sumRouteGroups,
  toRouteGroupAdjustments,
  toRoutedLinePrices,
  type RouteGroupPreview,
} from "@/lib/admin/quote-routes";
import { isWeightBilled, quoteShippingLabel, withoutSiteFee } from "@/lib/admin/quote-weight";
import { canManageFinance, canManageOrders } from "@/lib/admin/permissions";
import type {
  ExchangeRate,
  ClarificationField,
  ExternalOrderDetail,
  ExternalOrderDraft,
  OrderHistoryEntry,
  QuoteSendOptions,
  QuoteSendResponse,
  QuoteDefaultsResponse,
  QuoteOptionsResponse,
  QuoteSubmissionPayload,
  ShippingRouteOption,
} from "@/lib/admin/types";

type QuoteCurrency = string;

const QUOTE_STORAGE_KEYS = {
  currency: "xdigital_quote_currency",
  commissionPercentage: "xdigital_quote_commissionPercentage",
  returnRiskPercentage: "xdigital_quote_returnRiskPercentage",
  operationalCostPercentage: "xdigital_quote_operationalCostPercentage",
} as const;

type QuoteSummary = {
  productValue: number;
  shippingValue: number;
  subtotalConverted: number;
  returnRiskValue: number;
  operationalCostValue: number;
  siteBaseValue: number;
  siteFeeValue: number;
  totalFinal: number;
  margin: number;
  lowMargin: boolean;
};

function customsDisplay(type?: string | null, value?: number | null) {
  if ((type || "PERCENT") === "FIXED") {
    return `${Number(value || 0).toLocaleString("pt-MZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MZN fixos`;
  }
  return `${Number(value || 0).toLocaleString("pt-MZ", { maximumFractionDigits: 2 })}%`;
}

function getErrorStatus(error: unknown) {
  return error && typeof error === "object" && "status" in error
    ? Number((error as { status?: unknown }).status)
    : null;
}

function getStatusTheme(status: string) {
  return status === "EXTERNAL"
    ? "bg-[#FFF0E6] text-[#AA4E1C]"
    : "bg-[#E8F6EB] text-[#185C2E]";
}

function readStoredNumber(key: string, fallback: number) {
  if (typeof window === "undefined") {
    return fallback;
  }

  const raw = window.localStorage.getItem(key);
  if (raw == null || raw === "") {
    return fallback;
  }

  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function formatInputNumber(value: number) {
  return value === 0 ? "" : String(value);
}

function formatRate(value: number) {
  return value.toLocaleString("pt-MZ", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
}

function isQuoteCurrency(value: string): value is QuoteCurrency {
  return Boolean(value) && value !== "MZN";
}

function routeLabel(route: ShippingRouteOption | null | undefined) {
  if (!route) return "Africa do Sul -> Maputo";
  return `${route.origin?.label || route.origin?.city || "Origem"} -> ${route.destination?.label || route.destination?.city || "Destino"}`;
}

// px-3! / py-2!: o .admin-input (globals.css) tem padding de 0.9rem que ganhava a px/py normais e,
// com altura fixa, cortava o texto ao meio. O "!" faz estas classes ganharem.
const compactNumberInputClass =
  "admin-input h-11 max-w-[220px] rounded-2xl px-3! py-2! text-sm";

const CLARIFICATION_FIELDS: Array<{ value: ClarificationField; label: string }> = [
  { value: "SIZE", label: "Tamanho" },
  { value: "COLOR", label: "Cor" },
  { value: "MODEL", label: "Modelo" },
  { value: "STORAGE", label: "Memória/capacidade" },
  { value: "LINK", label: "Link correto" },
  { value: "PHOTO", label: "Fotos ou capturas de ecrã" },
  { value: "OTHER", label: "Outro detalhe" },
];

const CLARIFICATION_LABELS: Record<string, string> = {
  SIZE: "Tamanho",
  COLOR: "Cor",
  MODEL: "Modelo",
  QUANTITY: "Quantidade",
  STORAGE: "Memória/capacidade",
  LINK: "Link correto",
  PHOTO: "Fotos ou capturas de ecrã",
  OTHER: "Outro detalhe",
};

function buildAutomaticValidityDate() {
  return new Date().toISOString().slice(0, 10);
}

function persistQuoteDefaults(draft: ExternalOrderDraft) {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(QUOTE_STORAGE_KEYS.currency, draft.currency || "ZAR");
  window.localStorage.setItem(
    QUOTE_STORAGE_KEYS.commissionPercentage,
    String(draft.commissionPercentage)
  );
  window.localStorage.setItem(
    QUOTE_STORAGE_KEYS.returnRiskPercentage,
    String(draft.returnRiskPercentage)
  );
  window.localStorage.setItem(
    QUOTE_STORAGE_KEYS.operationalCostPercentage,
    String(draft.operationalCostPercentage)
  );
}

function buildSummary(draft: ExternalOrderDraft): QuoteSummary {
  const productValue = Number(draft.baseAmount || 0) * Number(draft.exchangeRate || 0);
  const shippingValue = Number(draft.shippingFee || 0) * Number(draft.exchangeRate || 0);
  const subtotalConverted = productValue + shippingValue;
  const returnRiskValue = productValue * (Number(draft.returnRiskPercentage || 0) / 100);
  const customsType = draft.customsType || "PERCENT";
  const customsValue = Number(draft.customsValue ?? draft.operationalCostPercentage ?? 0);
  const operationalCostValue = customsType === "FIXED"
    ? customsValue
    : productValue * (customsValue / 100);
  const siteBaseValue = productValue; // commission base: product MZN only (not customs/risk)
  const siteFeeValue = siteBaseValue * (Number(draft.commissionPercentage || 0) / 100);
  const totalFinal = productValue + shippingValue + returnRiskValue + operationalCostValue + siteFeeValue;
  const margin = totalFinal > 0 ? (siteFeeValue / totalFinal) * 100 : 0;

  return {
    productValue,
    shippingValue,
    subtotalConverted,
    returnRiskValue,
    operationalCostValue,
    siteBaseValue,
    siteFeeValue,
    totalFinal,
    margin,
    lowMargin: margin < 5,
  };
}

function withComputedTotals(draft: ExternalOrderDraft) {
  const summary = buildSummary(draft);

  return {
    ...draft,
    totalFinal: Number(summary.totalFinal.toFixed(2)),
  };
}

function buildQuoteSharePreview(orderNumber: string, total: number, quoteUrl = "https://shopeemz.xdigitalmz.com/quote/...") {
  return `Ola 👋 A tua cotacao da ShopeeMz ja esta pronta.

Pedido: ${orderNumber}
Total: ${formatMoney(total)}
Validade: ate 24h

Ve e confirma aqui:
${quoteUrl}`;
}

function buildDraft(
  detail: ExternalOrderDetail,
  defaults: QuoteDefaultsResponse
): ExternalOrderDraft {
  const fallbackBaseAmount =
    Number(detail.suggestedBaseAmount || 0) ||
    detail.externalItems.reduce(
      (sum, item) => sum + Number(item.originalPriceUsd || 0) * Number(item.quantity || 1),
      0
    );

  return withComputedTotals({
    exchangeRate: 0,
    baseAmount: Number(fallbackBaseAmount || 0),
    routeId: null,
    shippingFee: 0,
    currency: (typeof window !== "undefined" ? window.localStorage.getItem(QUOTE_STORAGE_KEYS.currency) : null) || "ZAR",
    commissionPercentage: readStoredNumber(
      QUOTE_STORAGE_KEYS.commissionPercentage,
      Number(defaults.commissionPercentage || 10)
    ),
    returnRiskPercentage: readStoredNumber(
      QUOTE_STORAGE_KEYS.returnRiskPercentage,
      Number(defaults.returnRiskPercentage || 5)
    ),
    customsType: "PERCENT",
    customsValue: readStoredNumber(
      QUOTE_STORAGE_KEYS.operationalCostPercentage,
      Number(defaults.operationalCostPercentage || 0)
    ),
    operationalCostPercentage: readStoredNumber(
      QUOTE_STORAGE_KEYS.operationalCostPercentage,
      Number(defaults.operationalCostPercentage || 0)
    ),
    urgentPercentage: 0,
    urgentAmount: 0,
    totalFinal: 0,
    notes: "",
    validityDate: "",
  });
}

// Produtos (linhas) do pedido. Se o pedido falhar, a cotacao continua com o valor unico (como antes).
async function fetchActiveQuoteLines(orderId: string): Promise<OrderLine[]> {
  try {
    return activeQuoteLines(await adminApiFetch<OrderLine[]>(`/api/admin/billing/orders/${orderId}/external-lines`));
  } catch {
    return [];
  }
}

// Com varios produtos, o valor dos produtos e a soma dos precos de cada um (o mesmo calculo do backend).
function withLinePrices(draft: ExternalOrderDraft, lines: OrderLine[]): ExternalOrderDraft {
  if (!quotesPerProduct(lines)) return draft;
  const linePrices = initialLinePrices(lines, draft.linePrices);
  const lineRoutes = initialLineRoutes(lines, draft.lineRoutes);
  return withComputedTotals({ ...draft, linePrices, lineRoutes, baseAmount: linesBaseAmount(lines, linePrices) });
}

type GroupRate = { rate: number | null; error: string };

// Moedas das rotas quando os produtos tem rotas diferentes ("" = uma so rota), para carregar o cambio de cada uma.
function multiRouteCurrencies(draft: ExternalOrderDraft | null, lines: OrderLine[], routes: ShippingRouteOption[]) {
  if (!draft || !quotesPerProduct(lines)) return "";
  const groups = groupLinesByRoute(lines, draft.lineRoutes, draft.routeId);
  if (groups.length < 2) return "";
  const currencies = groups
    .map((group) => routes.find((route) => route.id === group.routeId)?.currencyCode)
    .filter((code): code is string => Boolean(code));
  return Array.from(new Set(currencies)).sort().join(",");
}

function normalizeDraft(
  rawDraft: ExternalOrderDraft | null,
  detail: ExternalOrderDetail,
  defaults: QuoteDefaultsResponse
) {
  const baseDraft = buildDraft(detail, defaults);
  if (!rawDraft) {
    return baseDraft;
  }

  return withComputedTotals({
    ...baseDraft,
    ...rawDraft,
    exchangeRate: Number(rawDraft.exchangeRate || baseDraft.exchangeRate),
    commissionPercentage: Number(
      rawDraft.commissionPercentage ||
        readStoredNumber(QUOTE_STORAGE_KEYS.commissionPercentage, baseDraft.commissionPercentage)
    ),
    returnRiskPercentage: Number(
      rawDraft.returnRiskPercentage ||
        readStoredNumber(QUOTE_STORAGE_KEYS.returnRiskPercentage, baseDraft.returnRiskPercentage)
    ),
    operationalCostPercentage: Number(
      rawDraft.operationalCostPercentage ||
        readStoredNumber(QUOTE_STORAGE_KEYS.operationalCostPercentage, baseDraft.operationalCostPercentage)
    ),
    customsType: rawDraft.customsType || baseDraft.customsType || "PERCENT",
    customsValue: Number(rawDraft.customsValue ?? rawDraft.operationalCostPercentage ?? baseDraft.customsValue ?? 0),
    urgentPercentage: 0,
    urgentAmount: 0,
    currency: rawDraft.currency || (typeof window !== "undefined" ? window.localStorage.getItem(QUOTE_STORAGE_KEYS.currency) : null) || baseDraft.currency,
  });
}

export function ExternalOrderQuoteView({ orderId }: { orderId: string }) {
  const router = useRouter();
  const { profile } = useAdminAuth();
  const [detail, setDetail] = useState<ExternalOrderDetail | null>(null);
  const [history, setHistory] = useState<OrderHistoryEntry[]>([]);
  const [draft, setDraft] = useState<ExternalOrderDraft | null>(null);
  // Produtos (linhas) do pedido. Com mais de um, a cotacao e feita por produto.
  const [quoteLines, setQuoteLines] = useState<OrderLine[]>([]);
  const [quoteOptions, setQuoteOptions] = useState<QuoteOptionsResponse | null>(null);
  const [activeRate, setActiveRate] = useState<ExchangeRate | null>(null);
  // Cotacao com varias rotas: cambio activo de cada moeda (por codigo).
  const [groupRates, setGroupRates] = useState<Record<string, GroupRate>>({});
  const [activeRateError, setActiveRateError] = useState("");
  const [isRateLoading, setIsRateLoading] = useState(false);
  const [useManualExchangeRate, setUseManualExchangeRate] = useState(false);
  const [error, setError] = useState("");
  const [quoteSendOpen, setQuoteSendOpen] = useState(false);
  const [quoteSendError, setQuoteSendError] = useState("");
  const [isPublishingQuote, setIsPublishingQuote] = useState(false);
  const [quoteSendOptions, setQuoteSendOptions] = useState<QuoteSendOptions>({
    sendWhatsapp: true,
    sendEmail: true,
    copyOnly: false,
    validHours: 24,
  });
  const [regExtraChannels, setRegExtraChannels] = useState({ sendWhatsapp: false, sendEmail: false });
  const [quoteSendResult, setQuoteSendResult] = useState<QuoteSendResponse | null>(null);
  const [quoteLinkCopied, setQuoteLinkCopied] = useState(false);
  const [refuseDialogOpen, setRefuseDialogOpen] = useState(false);
  const [isRefusing, setIsRefusing] = useState(false);
  // Motivo obrigatorio: o backend (PUT /admin/orders/{id}/cancel) exige-o e o cliente ve-o na mensagem.
  const [refuseReason, setRefuseReason] = useState("");
  const [refuseReasonError, setRefuseReasonError] = useState<string | null>(null);
  const [clarificationOpen, setClarificationOpen] = useState(false);
  const [clarificationFields, setClarificationFields] = useState<ClarificationField[]>(["SIZE"]);
  const [clarificationMessage, setClarificationMessage] = useState(
    "Precisamos confirmar alguns detalhes antes de preparar a tua cotação."
  );
  const [clarificationValidationError, setClarificationValidationError] = useState("");
  const [clarificationToast, setClarificationToast] = useState("");
  const [isRequestingClarification, setIsRequestingClarification] = useState(false);
  const [isPending, startTransition] = useTransition();
  const canSubmitQuote = canManageOrders(profile);
  const canUseManualExchangeRate = canManageFinance(profile);

  async function refreshQuoteData() {
    const [detailPayload, historyPayload, defaultsPayload, optionsPayload, linesPayload] = await Promise.all([
      adminApiFetch<ExternalOrderDetail>(`/api/admin/orders/${orderId}`),
      adminApiFetch<OrderHistoryEntry[]>(`/api/admin/orders/${orderId}/history`),
      adminApiFetch<QuoteDefaultsResponse>("/api/admin/orders/quote-defaults"),
      adminApiFetch<QuoteOptionsResponse>("/api/admin/quotes/options"),
      fetchActiveQuoteLines(orderId),
    ]);

    setDetail(detailPayload);
    setHistory(historyPayload);
    setQuoteOptions(optionsPayload);
    setQuoteLines(linesPayload);
    setDraft((currentDraft) =>
      withLinePrices(
        currentDraft
          ? withComputedTotals({
              ...normalizeDraft(detailPayload.quoteDraft, detailPayload, defaultsPayload),
              ...currentDraft,
            })
          : normalizeDraft(detailPayload.quoteDraft, detailPayload, defaultsPayload),
        linesPayload
      )
    );
    setError("");
  }

  useAdminLiveRefresh(refreshQuoteData, { intervalMs: 8_000 });

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const [detailPayload, historyPayload, defaultsPayload, optionsPayload, linesPayload] = await Promise.all([
          adminApiFetch<ExternalOrderDetail>(`/api/admin/orders/${orderId}`),
          adminApiFetch<OrderHistoryEntry[]>(`/api/admin/orders/${orderId}/history`),
          adminApiFetch<QuoteDefaultsResponse>("/api/admin/orders/quote-defaults"),
          adminApiFetch<QuoteOptionsResponse>("/api/admin/quotes/options"),
          fetchActiveQuoteLines(orderId),
        ]);

        if (!cancelled) {
          setDetail(detailPayload);
          setHistory(historyPayload);
          setQuoteOptions(optionsPayload);
          setQuoteLines(linesPayload);
          setDraft(withLinePrices(normalizeDraft(detailPayload.quoteDraft, detailPayload, defaultsPayload), linesPayload));
          setError("");
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Nao foi possivel carregar este pedido."
          );
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [orderId]);

  useEffect(() => {
    if (!draft?.currency || !isQuoteCurrency(draft.currency)) {
      setActiveRate(null);
      setActiveRateError("Moeda de cotacao invalida.");
      return;
    }

    let cancelled = false;
    const currency = draft.currency;

    async function loadActiveRate() {
      setIsRateLoading(true);
      setActiveRateError("");

      try {
        const rate = await adminApiFetch<ExchangeRate>(
          `/api/admin/exchange-rates/active?baseCurrency=${currency}&targetCurrency=MZN`
        );

        if (cancelled) return;
        setActiveRate(rate);
        setDraft((current) => {
          if (!current || useManualExchangeRate || current.currency !== currency) {
            return current;
          }
          return withComputedTotals({ ...current, exchangeRate: Number(rate.rate || 0) });
        });
      } catch (rateError) {
        if (cancelled) return;
        setActiveRate(null);
        setActiveRateError(getErrorStatus(rateError) === 403
          ? "Sem permissao para consultar taxa de cambio."
          : `Configure a taxa ${currency} → MZN em Finanças antes de enviar esta cotação.`);
        if (!useManualExchangeRate) {
          setDraft((current) =>
            current && current.currency === currency
              ? withComputedTotals({ ...current, exchangeRate: 0 })
              : current
          );
        }
      } finally {
        if (!cancelled) {
          setIsRateLoading(false);
        }
      }
    }

    void loadActiveRate();
    return () => {
      cancelled = true;
    };
  }, [draft?.currency, useManualExchangeRate]);

  useEffect(() => {
    if (canUseManualExchangeRate) return;
    setUseManualExchangeRate(false);
  }, [canUseManualExchangeRate]);

  const groupCurrencies = useMemo(
    () => multiRouteCurrencies(draft, quoteLines, quoteOptions?.routes ?? []),
    [draft, quoteLines, quoteOptions],
  );

  useEffect(() => {
    if (!groupCurrencies) return;
    let cancelled = false;
    // Cambio activo de cada moeda das rotas (o mesmo que o backend usa quando nao ha cambio manual).
    void Promise.all(groupCurrencies.split(",").map(async (currency) => {
      try {
        const rate = await adminApiFetch<ExchangeRate>(`/api/admin/exchange-rates/active?baseCurrency=${currency}&targetCurrency=MZN`);
        return [currency, { rate: Number(rate.rate || 0) || null, error: "" }] as const;
      } catch (rateError) {
        return [currency, {
          rate: null,
          error: getErrorStatus(rateError) === 403
            ? "Sem permissao para consultar taxa de cambio."
            : `Configure a taxa ${currency} -> MZN em Financas.`,
        }] as const;
      }
    })).then((entries) => {
      if (!cancelled) setGroupRates((current) => ({ ...current, ...Object.fromEntries(entries) }));
    });
    return () => {
      cancelled = true;
    };
  }, [groupCurrencies]);

  useEffect(() => {
    if (!clarificationToast) return;

    const timer = window.setTimeout(() => setClarificationToast(""), 3500);
    return () => window.clearTimeout(timer);
  }, [clarificationToast]);

  function updateLinePrice(lineId: number, value: number) {
    setDraft((current) => {
      if (!current) return current;
      const linePrices: LinePrices = { ...(current.linePrices ?? {}), [String(lineId)]: value };
      return withComputedTotals({ ...current, linePrices, baseAmount: linesBaseAmount(quoteLines, linePrices) });
    });
  }

  function updateLineRoute(lineId: number, routeId: number | null) {
    setDraft((current) => {
      if (!current) return current;
      const lineRoutes = { ...(current.lineRoutes ?? {}) };
      if (routeId == null) delete lineRoutes[String(lineId)];
      else lineRoutes[String(lineId)] = routeId;
      return withComputedTotals({ ...current, lineRoutes });
    });
  }

  function updateRouteAdjustment(routeId: number, patch: { exchangeRate?: number | null; shippingFee?: number | null }) {
    setDraft((current) => {
      if (!current) return current;
      const previous = current.routeAdjustments?.[String(routeId)] ?? {};
      return withComputedTotals({
        ...current,
        routeAdjustments: { ...(current.routeAdjustments ?? {}), [String(routeId)]: { ...previous, ...patch } },
      });
    });
  }

  function updateDraft(next: Partial<ExternalOrderDraft>) {
    setDraft((current) => {
      if (!current) {
        return current;
      }

      return withComputedTotals({ ...current, ...next });
    });
  }

  // Fase 3.12: nas encomendas por peso não há comissão (o backend grava-a a zero); o rascunho guarda o valor habitual.
  const weightBilled = isWeightBilled(detail);
  const singleRouteSummary = useMemo(() => {
    if (!draft) {
      return buildSummary(
        withComputedTotals({
          exchangeRate: 0,
          baseAmount: 0,
          routeId: null,
          shippingFee: 0,
          currency: "ZAR",
          commissionPercentage: 0,
          returnRiskPercentage: 0,
          customsType: "PERCENT",
          customsValue: 0,
          operationalCostPercentage: 0,
          urgentPercentage: 0,
          urgentAmount: 0,
          totalFinal: 0,
          notes: "",
          validityDate: "",
        })
      );
    }

    return buildSummary(withoutSiteFee(draft, "commissionPercentage", weightBilled));
  }, [draft, weightBilled]);

  async function saveDraft() {
    if (!draft) return;

    try {
      persistQuoteDefaults(draft);
      await adminApiFetch(`/api/admin/orders/${orderId}/quote/draft`, {
        method: "PUT",
        body: JSON.stringify(draft),
      });
      setError("");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Nao foi possivel guardar o rascunho.");
    }
  }

  function applyRoute(routeId: number | null) {
    if (!routeId) {
      updateDraft({ routeId: null });
      return;
    }
    const route = quoteOptions?.routes.find((item) => item.id === routeId);
    if (!route) {
      updateDraft({ routeId });
      return;
    }
    // When currency stays the same, keep the rate already loaded — loadActiveRate won't
    // re-fire (its dep didn't change) so resetting to 0 would blank the preview.
    // When currency changes, reset to 0 so loadActiveRate re-fetches the new rate.
    const currencyUnchanged = route.currencyCode === draft?.currency;
    updateDraft({
      routeId,
      currency: route.currencyCode,
      shippingFee: Number(route.shippingFee || 0),
      returnRiskPercentage: Number(route.riskPercent || 0),
      customsType: route.customsType || "PERCENT",
      customsValue: Number(route.customsValue ?? route.customsPercent ?? 0),
      operationalCostPercentage: route.customsType === "FIXED" ? 0 : Number(route.customsValue ?? route.customsPercent ?? 0),
      commissionPercentage: Number(route.sitePercent || 0),
      exchangeRate: useManualExchangeRate
        ? (draft?.exchangeRate ?? 0)
        : currencyUnchanged
          ? Number(activeRate?.rate || draft?.exchangeRate || 0)
          : 0,
    });
  }

  function toggleClarificationField(field: ClarificationField) {
    setClarificationValidationError("");
    setClarificationFields((current) =>
      current.includes(field)
        ? current.filter((item) => item !== field)
        : [...current, field]
    );
  }

  async function requestClarification() {
    if (!detail) return;

    if (clarificationFields.length === 0) {
      setClarificationValidationError("Seleciona pelo menos uma informação para pedir ao cliente.");
      return;
    }

    setIsRequestingClarification(true);
    try {
      await adminApiFetch(`/api/admin/orders/${orderId}/clarification-request`, {
        method: "POST",
        body: JSON.stringify({
          message: clarificationMessage,
          fields: clarificationFields,
        }),
      });
      await refreshQuoteData();
      setClarificationOpen(false);
      setClarificationValidationError("");
      setClarificationToast("Pedido de detalhes enviado ao cliente.");
      setError("");
    } catch (clarificationError) {
      setError(
        clarificationError instanceof Error
          ? clarificationError.message
          : "Nao foi possivel pedir detalhes ao cliente."
      );
    } finally {
      setIsRequestingClarification(false);
    }
  }

  async function sendQuote(options: QuoteSendOptions) {
    if (!detail || !draft) return;

    setQuoteSendError("");

    if (detail.needsClarification || detail.activeClarificationRequest?.status === "PENDING") {
      setError("Aguarde a resposta do cliente antes de enviar a cotacao.");
      setQuoteSendError("Aguarde a resposta do cliente antes de enviar a cotacao.");
      return;
    }

    const blockReason = getQuotePublishBlockReason();
    if (blockReason) {
      setError(blockReason);
      setQuoteSendError(blockReason);
      return;
    }

    const isUpdate = Boolean(detail.latestQuoteSentAt);
    const currency = isQuoteCurrency(draft.currency) ? draft.currency : "ZAR";
    const exchangeRateToUse = useManualExchangeRate
      ? Number(draft.exchangeRate || 0)
      : Number(activeRate?.rate || 0);
    // Varias rotas: o cambio e de cada grupo (ja validado em getQuotePublishBlockReason).
    const sendingGroups = quotesPerProduct(quoteLines) ? groupLinesByRoute(quoteLines, draft.lineRoutes, draft.routeId) : [];
    const sendingMultiRoute = sendingGroups.length >= 2;

    if (!sendingMultiRoute) {
      if (!useManualExchangeRate && !activeRate) {
        setError(`Configure a taxa ${currency} → MZN em Finanças antes de enviar esta cotação.`);
        return;
      }

      if (useManualExchangeRate && exchangeRateToUse <= 0) {
        setError("Informe um câmbio manual maior que zero antes de enviar a cotação.");
        return;
      }

      if (Number(draft.baseAmount || 0) > 0 && exchangeRateToUse <= 0) {
        setError("A taxa de câmbio não pode ser zero. Aguarda o carregamento da taxa ou usa uma taxa manual.");
        return;
      }
    }

    setIsPublishingQuote(true);
    try {
      persistQuoteDefaults(draft);

      const payload: QuoteSubmissionPayload = {
        baseAmount: Number(draft.baseAmount || 0),
        routeId: draft.routeId ?? null,
        shippingFee: Number(draft.shippingFee || 0),
        currency,
        commissionPercentage: weightBilled ? 0 : Number(draft.commissionPercentage || 0),
        returnRiskPercentage: Number(draft.returnRiskPercentage || 0),
        customsType: draft.customsType || "PERCENT",
        customsValue: Number(draft.customsValue ?? draft.operationalCostPercentage ?? 0),
        operationalCostPercentage: Number(draft.operationalCostPercentage || 0),
        urgentPercentage: 0,
        urgentAmount: 0,
        notes: draft.notes,
        validityDate: buildAutomaticValidityDate(),
      };

      if (perProduct) {
        payload.lines = sendingMultiRoute
          ? toRoutedLinePrices(quoteLines, draft.linePrices ?? {}, draft.lineRoutes ?? {}, draft.routeId)
          : toQuoteLinePrices(quoteLines, draft.linePrices ?? {});
        payload.baseAmount = linesBaseAmount(quoteLines, draft.linePrices ?? {});
      }

      if (sendingMultiRoute) {
        payload.routeGroups = toRouteGroupAdjustments(sendingGroups, draft.routeAdjustments);
      } else if (useManualExchangeRate) {
        payload.exchangeRate = exchangeRateToUse;
      }

      await adminApiFetch(`/api/admin/orders/${orderId}/quote`, {
        method: "POST",
        body: JSON.stringify(payload),
      });

      // For registered users without extra channels, portal notification was already sent — skip public link generation
      if (detail.customerId && !options.sendWhatsapp && !options.sendEmail) {
        setQuoteSendResult({
          quoteUrl: "",
          whatsappUrl: null,
          emailSent: false,
          quoteSentAt: new Date().toISOString(),
          quoteTokenExpiresAt: null,
          channels: ["PORTAL"],
        });
        setQuoteLinkCopied(false);
        await refreshQuoteData();
        if (typeof window !== "undefined") {
          window.sessionStorage.setItem(
            "admin_quotes_notice",
            isUpdate ? "Cotacao actualizada com sucesso." : "Cotacao publicada no portal do cliente."
          );
        }
        router.refresh();
        setTimeout(() => setQuoteSendOpen(false), 1600);
        return;
      }

      const result = await adminApiFetch<QuoteSendResponse>(`/api/admin/orders/${orderId}/quote/send`, {
        method: "POST",
        body: JSON.stringify(options),
      });

      setQuoteSendResult(result);
      setQuoteLinkCopied(false);
      await refreshQuoteData();

      if (typeof window !== "undefined") {
        window.sessionStorage.setItem(
          "admin_quotes_notice",
          isUpdate
            ? "Cotacao actualizada com sucesso."
            : "Cotacao enviada ao cliente com sucesso."
        );
        if (options.sendWhatsapp && result.whatsappUrl) {
          window.open(result.whatsappUrl, "_blank", "noopener,noreferrer");
        }
      }
      setTimeout(() => setQuoteSendOpen(false), 1600);

      router.refresh();
    } catch (sendError) {
      setQuoteSendError(sendError instanceof Error ? sendError.message : "Nao foi possivel enviar a cotacao.");
      setError(
        sendError instanceof Error
          ? sendError.message
          : isUpdate
            ? "Nao foi possivel actualizar a cotacao."
            : "Nao foi possivel enviar a cotacao."
      );
    } finally {
      setIsPublishingQuote(false);
    }
  }

  function openRefuseDialog() {
    setRefuseReason("");
    setRefuseReasonError(null);
    setRefuseDialogOpen(true);
  }

  // Recusar = cancelar o pedido com motivo. A rota /status recusa CANCELLED (501); o caminho certo e /cancel,
  // o mesmo da lista de cotacoes externas e do detalhe do pedido.
  async function refuseOrder() {
    const reasonError = validateCancelReason(refuseReason);
    if (reasonError) {
      setRefuseReasonError(reasonError);
      return;
    }
    setIsRefusing(true);
    setRefuseReasonError(null);
    try {
      await adminApiFetch(`/api/admin/orders/${orderId}/cancel`, {
        method: "PUT",
        body: JSON.stringify({ reason: refuseReason.trim() }),
      });
      setError("");
      setRefuseDialogOpen(false);
      router.push("/admin/external-quotes");
      router.refresh();
    } catch (refuseError) {
      // O erro aparece dentro da janela, junto ao motivo, e nao escondido no topo da pagina.
      setRefuseReasonError(
        refuseError instanceof Error ? refuseError.message : "Nao foi possivel recusar este pedido."
      );
    } finally {
      setIsRefusing(false);
    }
  }

  if (!detail || !draft) {
    return (
      <AdminSectionSkeleton
        title={error ? "Nao foi possivel abrir este pedido externo" : "A carregar pedido externo"}
        message={error || "Estamos a preparar os dados do cliente, o rascunho da cotacao e o historico desta analise."}
        rows={3}
      />
    );
  }

  const selectedCurrency = isQuoteCurrency(draft.currency) ? draft.currency : "ZAR";
  const selectedRoute = quoteOptions?.routes.find((route) => route.id === draft.routeId) ?? null;
  const selectedRouteLabel = routeLabel(selectedRoute);
  const activeRateValue = Number(activeRate?.rate || 0);
  const manualRateValue = Number(draft.exchangeRate || 0);
  const screenshotUrls = detail.requestScreenshotUrls.length
    ? detail.requestScreenshotUrls
    : detail.requestScreenshotUrl
      ? [detail.requestScreenshotUrl]
      : [];
  // A que produto pertence cada foto, lido do texto do pedido (ver lib/admin/order-request-photos.ts).
  const screenshotLabels = describeRequestPhotos(detail.originalRawMessage, screenshotUrls.length);
  const perProduct = quotesPerProduct(quoteLines);
  const routeOptions = quoteOptions?.routes ?? [];
  const routeGroupLines = perProduct ? groupLinesByRoute(quoteLines, draft.lineRoutes, draft.routeId) : [];
  // Produtos de rotas diferentes: um grupo por rota (moeda, cambio, transporte e taxas da rota), um so total.
  const multiRoute = routeGroupLines.length >= 2;
  const routeGroupPreviews: RouteGroupPreview[] = multiRoute
    ? routeGroupLines.map((group) => {
        const found = routeOptions.find((item) => item.id === group.routeId) ?? null;
        const route = found ? withoutSiteFee(found, "sitePercent", weightBilled) : null;
        const adjustment = draft.routeAdjustments?.[String(group.routeId)];
        const manualRate = Number(adjustment?.exchangeRate || 0);
        const rate = manualRate > 0 ? manualRate : Number(groupRates[String(route?.currencyCode)]?.rate || 0);
        return previewRouteGroup(group, route, draft.linePrices ?? {}, rate, adjustment);
      })
    : [];
  const multiTotals = sumRouteGroups(routeGroupPreviews);
  const summary: QuoteSummary = multiRoute
    ? {
        productValue: multiTotals.productMzn,
        shippingValue: multiTotals.shippingMzn,
        subtotalConverted: multiTotals.productMzn + multiTotals.shippingMzn,
        returnRiskValue: multiTotals.riskMzn,
        operationalCostValue: multiTotals.customsMzn,
        siteBaseValue: multiTotals.productMzn,
        siteFeeValue: multiTotals.siteMzn,
        totalFinal: multiTotals.totalMzn,
        margin: multiTotals.totalMzn > 0 ? (multiTotals.siteMzn / multiTotals.totalMzn) * 100 : 0,
        lowMargin: multiTotals.totalMzn > 0 && (multiTotals.siteMzn / multiTotals.totalMzn) * 100 < 5,
      }
    : singleRouteSummary;
  const shippingRowLabel = multiRoute
    ? `${quoteShippingLabel(weightBilled, "Envio")} (${routeGroupPreviews.length} rotas)`
    : quoteShippingLabel(weightBilled, `Envio ${selectedRouteLabel}`);
  const pendingClarification =
    Boolean(detail.needsClarification) || detail.activeClarificationRequest?.status === "PENDING";
  const answeredClarification =
    detail.latestClarificationRequest?.status === "ANSWERED" ? detail.latestClarificationRequest : null;
  const canSendQuote =
    !isPending &&
    !isPublishingQuote &&
    !isRateLoading &&
    !pendingClarification &&
    !getQuotePublishBlockReason();
  const quotePublishBlockReason = getQuotePublishBlockReason();
  const quotePublishPending = isPending || isPublishingQuote;
  const orderWhatsAppMessage = buildOrderWhatsAppMessage(detail.number);
  const quotePreviewMessage = buildQuoteSharePreview(detail.number, summary.totalFinal, quoteSendResult?.quoteUrl);
  const displayedQuoteSentAt = quoteSendResult?.quoteSentAt || detail.quoteSentAt || detail.latestQuoteSentAt || null;
  const displayedQuoteExpiresAt = quoteSendResult?.quoteTokenExpiresAt || detail.quoteTokenExpiresAt || null;

  async function copyQuoteLink() {
    if (!quoteSendResult?.quoteUrl || typeof navigator === "undefined") return;
    await navigator.clipboard.writeText(quoteSendResult.quoteUrl);
    setQuoteLinkCopied(true);
  }

  function getQuotePublishBlockReason(): string | null {
    if (!draft) {
      return "Carrega o rascunho da cotacao antes de publicar.";
    }

    if (multiRoute) {
      const missingPrice = firstLineWithoutPrice(quoteLines, draft.linePrices ?? {});
      if (missingPrice) {
        return `Indica o preco do produto ${missingPrice.lineNo}.`;
      }
      const unknownRoute = routeGroupPreviews.find((group) => !group.route);
      if (unknownRoute) {
        return "Uma das rotas escolhidas ja nao esta activa. Escolhe outra rota para esses produtos.";
      }
      const withoutRate = firstGroupWithoutRate(routeGroupPreviews);
      if (withoutRate) {
        return `Configure a taxa ${withoutRate.currency} -> MZN em Financas (rota ${withoutRate.route?.name}) antes de publicar a cotacao.`;
      }
      return null;
    }

    if (!selectedCurrency) {
      return "Seleciona a moeda base.";
    }

    const exchangeRateToUse = useManualExchangeRate ? manualRateValue : activeRateValue;
    if (!exchangeRateToUse || exchangeRateToUse <= 0) {
      return useManualExchangeRate
        ? "Informe um cambio manual maior que zero antes de publicar a cotacao."
        : `Configure a taxa ${selectedCurrency} -> MZN em Financas antes de publicar a cotacao.`;
    }

    if (!selectedRoute) {
      return "Seleciona uma rota de transporte.";
    }

    if (perProduct) {
      const missing = firstLineWithoutPrice(quoteLines, draft.linePrices ?? {});
      if (missing) {
        return `Indica o preco do produto ${missing.lineNo}.`;
      }
    }

    if (!Number(draft.baseAmount || 0) || Number(draft.baseAmount || 0) <= 0) {
      return "Indica o valor do produto.";
    }

    return null;
  }

  return (
    <div className="space-y-6">
      {clarificationToast ? (
        <div
          className="fixed bottom-6 right-6 z-[60] rounded-2xl px-5 py-3 text-sm font-semibold shadow-xl"
          style={{ background: "#D1FAE5", color: "#065F46" }}
          role="status"
          aria-live="polite"
        >
          {clarificationToast}
        </div>
      ) : null}

      <section className="sticky top-[88px] z-10 rounded-[28px] border border-[var(--color-border)] bg-[color:var(--color-surface-overlay)]/95 px-6 py-5 backdrop-blur-xl">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm text-[var(--color-text-secondary)]">
              <Link href="/admin/external-quotes" className="text-[var(--color-danger)]">
                &larr; Cotações externas
              </Link>
              <span>/</span>
              <span>Analisar pedido externo</span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <h1 className="font-[family-name:var(--font-sora)] text-3xl font-semibold">
                Analise e cotacao de pedido externo
              </h1>
              <span className="font-[family-name:var(--font-sora)] text-xl font-semibold text-[var(--color-danger)]">
                {detail.number}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            {detail.customerId ? (
              <Link href={`/admin/customers/${detail.customerId}`} className="admin-button-muted">
                Ver cliente
              </Link>
            ) : (
              <button type="button" disabled className="admin-button-muted opacity-60">
                Ver cliente
              </button>
            )}
            {canSubmitQuote ? (
              <button
                type="button"
                onClick={() => setClarificationOpen(true)}
                className="admin-button-muted"
              >
                Pedir detalhes ao cliente
              </button>
            ) : null}
            {canSubmitQuote ? (
              <button
                type="button"
                onClick={openRefuseDialog}
                className="rounded-full px-4 py-3 text-sm font-semibold text-[var(--color-danger)]"
              >
                Recusar pedido
              </button>
            ) : null}
          </div>
        </div>
      </section>

      {error ? (
        <div className="rounded-[24px] border border-[rgba(232,67,26,0.18)] bg-[rgba(232,67,26,0.08)] px-5 py-4 text-sm text-[var(--color-danger)]">
          {error}
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-6">
          <section className="admin-card p-6">
            <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
              <div className="flex items-start gap-4">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[rgba(232,67,26,0.1)] font-[family-name:var(--font-sora)] text-lg font-semibold text-[var(--color-danger)]">
                  {detail.customerName
                    .split(" ")
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((item) => item[0]?.toUpperCase())
                    .join("")}
                </div>
                <div>
                  <h2 className="font-[family-name:var(--font-sora)] text-2xl font-semibold">
                    {detail.customerName}
                  </h2>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[var(--color-text-secondary)]">
                    <span>{detail.customerEmail}</span>
                    <span aria-hidden="true">·</span>
                    <WhatsAppPhone phone={detail.customerPhone} message={orderWhatsAppMessage} />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${getStatusTheme(detail.type)}`}
                    >
                      EXTERNO
                    </span>
                    <span className="inline-flex rounded-full bg-[#fef3c7] px-2.5 py-1 text-xs font-semibold text-[#92400e]">
                      {detail.customerVerified ? "Contacto verificado" : "Verificacao pendente"}
                    </span>
                    {pendingClarification ? (
                      <span className="inline-flex rounded-full bg-[#FFE4E6] px-2.5 py-1 text-xs font-semibold text-[#9F1239]">
                        Aguardando resposta do cliente
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 rounded-[24px] border border-[var(--color-border)] bg-[var(--color-background-tertiary)] p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-danger)]">
                Pedido enviado pelo cliente
              </p>
              {perProduct ? (
                <QuoteProductCards lines={quoteLines} />
              ) : (
              <>
              <div className="mt-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_160px]">
                <div className="rounded-2xl bg-[var(--color-background-secondary)] px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--color-text-secondary)]">Detalhes</p>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-[var(--color-text-primary)]">
                    {detail.cleanDescription || detail.productDetails || "Sem detalhes escritos; valida pelo link ou screenshot."}
                  </p>
                </div>
                <div className="rounded-2xl bg-[var(--color-background-secondary)] px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--color-text-secondary)]">Quantidade</p>
                  <p className="mt-2 text-2xl font-semibold text-[var(--color-text-primary)]">{detail.requestedQuantity || 1}</p>
                </div>
              </div>
              {screenshotUrls.length ? (
                <div className="mt-3">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--color-text-secondary)]">
                    Fotos do pedido
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {screenshotUrls.map((url, index) => (
                      <a
                        key={`${url}-${index}`}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="block overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-background-secondary)]"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={url}
                          alt={`${screenshotLabels[index]?.label ?? `Foto ${index + 1}`} enviada pelo cliente`}
                          className="h-52 w-full object-contain"
                        />
                        <span className="block border-t border-[var(--color-border)] px-3 py-2 text-xs font-semibold text-[var(--color-text-primary)]">
                          {screenshotLabels[index]?.label ?? `Foto ${index + 1}`}
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="mt-3 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <code className="block truncate rounded-2xl bg-[var(--color-background-secondary)] px-4 py-3 text-sm text-[var(--color-text-secondary)]">
                  {detail.externalCartUrl || "Sem link disponivel"}
                </code>
                <a
                  href={detail.externalCartUrl || "#"}
                  target="_blank"
                  rel="noreferrer"
                  className={`admin-button-muted whitespace-nowrap ${detail.externalCartUrl ? "" : "pointer-events-none opacity-50"}`}
                >
                  Abrir link
                </a>
              </div>
              </>
              )}
              {detail.detectedLinks?.length ? (
                <div className="mt-3 rounded-2xl bg-[var(--color-background-secondary)] px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--color-text-secondary)]">
                    Links detectados
                  </p>
                  <div className="mt-2 space-y-1">
                    {detail.detectedLinks.map((link) => (
                      <a key={link} href={link} target="_blank" rel="noreferrer" className="block truncate text-sm font-semibold text-[var(--color-danger)]">
                        {link}
                      </a>
                    ))}
                  </div>
                </div>
              ) : null}
              {detail.originalRawMessage ? (
                <details className="mt-3 rounded-2xl bg-[var(--color-background-secondary)] px-4 py-3">
                  <summary className="cursor-pointer text-xs font-semibold uppercase tracking-[0.16em] text-[var(--color-text-secondary)]">
                    Ver mensagem original
                  </summary>
                  <p className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap text-sm text-[var(--color-text-secondary)]">
                    {detail.originalRawMessage}
                  </p>
                </details>
              ) : null}
              <div className="mt-4 rounded-2xl bg-[#EAF4FF] px-4 py-3 text-sm text-[#113A64]">
                Usa o link, os detalhes e o screenshot como a mesma fonte do pedido antes de fechar a cotacao.
              </div>
            </div>
          </section>

          {detail.activeClarificationRequest?.status === "ANSWERED" && !detail.activeClarificationRequest.adminSeenAt ? (
            <section className="admin-card border-[rgba(232,67,26,0.35)] bg-[rgba(232,67,26,0.06)] p-5">
              <div className="flex items-center gap-3">
                <span className="flex h-2.5 w-2.5 shrink-0 relative">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#E8431A] opacity-75" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#E8431A]" />
                </span>
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--color-danger)]">Resposta recebida</p>
                  <p className="mt-0.5 text-sm font-semibold text-[var(--color-text-primary)]">
                    Cliente respondeu aos detalhes solicitados — ver resposta mais recente abaixo.
                  </p>
                </div>
              </div>
            </section>
          ) : null}

          {pendingClarification ? (
            <section className="admin-card border-[#FBCFE8] bg-[#FFF1F2] p-6">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#9F1239]">
                Aguardando cliente
              </p>
              <h2 className="mt-2 font-[family-name:var(--font-sora)] text-xl font-semibold text-[#881337]">
                A cotacao esta bloqueada ate o cliente responder
              </h2>
              <p className="mt-2 text-sm text-[#9F1239]">
                {detail.activeClarificationRequest?.message ||
                  "Foi enviado um pedido de detalhes ao cliente."}
              </p>
              {detail.activeClarificationRequest?.requestedFields?.length ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {detail.activeClarificationRequest.requestedFields.map((field) => (
                    <span
                      key={field}
                      className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#9F1239]"
                    >
                      {CLARIFICATION_LABELS[field] || field}
                    </span>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}

          {(detail.clarificationHistory?.length ?? 0) > 0 ? (
            <section className="admin-card p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-danger)]">
                    Respostas do cliente
                  </p>
                  <h2 className="mt-2 font-[family-name:var(--font-sora)] text-xl font-semibold">
                    Histórico de esclarecimentos
                  </h2>
                </div>
                <span className="mt-1 shrink-0 rounded-full border border-[var(--color-border)] bg-[var(--color-background-tertiary)] px-3 py-1 text-xs font-semibold text-[var(--color-text-secondary)]">
                  {detail.clarificationHistory!.length}{" "}
                  {detail.clarificationHistory!.length === 1 ? "resposta" : "respostas"}
                </span>
              </div>

              <div className="mt-5 space-y-4">
                {detail.clarificationHistory!.map((item, index) => {
                  const isLatest = index === detail.clarificationHistory!.length - 1;
                  return (
                    <div key={item.id} className="relative">
                      {index < detail.clarificationHistory!.length - 1 && (
                        <div
                          className="absolute left-[13px] top-14 w-px bg-[var(--color-border)]"
                          style={{ height: "calc(100% - 2rem)" }}
                        />
                      )}
                      <div
                        className={`rounded-2xl border p-4 transition-colors ${
                          isLatest
                            ? "border-[var(--color-danger)]/25 bg-[var(--color-danger)]/[0.04]"
                            : "border-[var(--color-border)] bg-[var(--color-background-tertiary)]"
                        }`}
                      >
                        {/* Card header */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <div
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                                isLatest
                                  ? "bg-[var(--color-danger)] text-white"
                                  : "border border-[var(--color-border)] bg-[var(--color-background-secondary)] text-[var(--color-text-secondary)]"
                              }`}
                            >
                              {index + 1}
                            </div>
                            <div>
                              <p className="text-sm font-semibold leading-none">
                                {index === 0 ? "Primeira resposta" : `Atualização ${index}`}
                              </p>
                              {item.answeredAt && (
                                <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
                                  {formatDate(item.answeredAt)}
                                </p>
                              )}
                            </div>
                          </div>
                          {isLatest && (
                            <span className="rounded-full bg-[var(--color-danger)] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                              Última
                            </span>
                          )}
                        </div>

                        {/* Admin question */}
                        {item.message && (
                          <div className="mt-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-secondary)] px-3 py-2">
                            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--color-text-secondary)]">
                              Pergunta do admin
                            </p>
                            <p className="mt-1 text-xs text-[var(--color-text-secondary)]">{item.message}</p>
                          </div>
                        )}

                        {/* Field answers */}
                        {item.requestedFields.filter((f) => f !== "PHOTO").length > 0 && (
                          <div className="mt-3 grid gap-2 sm:grid-cols-2">
                            {item.requestedFields
                              .filter((f) => f !== "PHOTO")
                              .map((field) => (
                                <div
                                  key={field}
                                  className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background-secondary)] px-3 py-2.5"
                                >
                                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--color-text-secondary)]">
                                    {CLARIFICATION_LABELS[field] || field}
                                  </p>
                                  <p className="mt-1 whitespace-pre-wrap text-sm font-semibold text-[var(--color-text-primary)]">
                                    {item.answers?.[field] || (
                                      <span className="font-normal italic text-[var(--color-text-secondary)]">
                                        Sem resposta
                                      </span>
                                    )}
                                  </p>
                                </div>
                              ))}
                          </div>
                        )}

                        {/* Photos */}
                        {item.photoUrls?.length ? (
                          <div className="mt-3">
                            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--color-text-secondary)]">
                              Fotos enviadas ({item.photoUrls.length})
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {item.photoUrls.map((url, i) => (
                                <a key={i} href={url} target="_blank" rel="noreferrer">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={url}
                                    alt={`Foto ${i + 1}`}
                                    className="h-16 w-16 rounded-xl border border-[var(--color-border)] object-cover transition-opacity hover:opacity-80"
                                  />
                                </a>
                              ))}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : answeredClarification ? (
            <section className="admin-card p-6">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-danger)]">
                Respostas do cliente
              </p>
              <h2 className="mt-2 font-[family-name:var(--font-sora)] text-xl font-semibold">
                Detalhes enviados para cotacao
              </h2>
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {answeredClarification.requestedFields
                  .filter((field) => field !== "PHOTO")
                  .map((field) => (
                    <div
                      key={field}
                      className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-background-tertiary)] px-4 py-3"
                    >
                      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--color-text-secondary)]">
                        {CLARIFICATION_LABELS[field] || field}
                      </p>
                      <p className="mt-2 whitespace-pre-wrap text-sm font-semibold text-[var(--color-text-primary)]">
                        {answeredClarification.answers?.[field] || "Sem resposta"}
                      </p>
                    </div>
                  ))}
              </div>
              {answeredClarification.photoUrls?.length ? (
                <div className="mt-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-background-tertiary)] px-4 py-3 text-sm text-[var(--color-text-secondary)]">
                  Fotos adicionadas: {answeredClarification.photoUrls.length}
                </div>
              ) : null}
            </section>
          ) : null}

          <section className="admin-card p-6">
            <div className="mb-5">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-danger)]">
                Custos e comissao
              </p>
              <h2 className="mt-2 font-[family-name:var(--font-sora)] text-2xl font-semibold">
                Modelo de cotacao
              </h2>
              <p className="mt-2 text-sm text-[var(--color-text-secondary)]">
                Os valores usam a taxa activa da area Financeira, percentagens
                e preview automatico em MZN.
              </p>
              {weightBilled ? (
                <p className="mt-3 rounded-2xl border border-[#BAE6FD] bg-[#F0F9FF] px-4 py-3 text-sm text-[#0C4A6E]">
                  Encomenda cobrada por peso: sem comissão na cotação. O envio é o valor da entrega cobrado pela loja
                  oficial; o peso é cobrado à parte, à chegada a Maputo, e o cliente vê esse aviso antes de aceitar.
                </p>
              ) : null}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="block md:col-span-2">
                <span className="mb-2 block text-sm font-medium text-[var(--color-text-secondary)]">
                  Rota de transporte
                </span>
                <select
                  value={draft.routeId ?? ""}
                  onChange={(event) => applyRoute(event.target.value ? Number(event.target.value) : null)}
                  className="admin-input"
                >
                  <option value="">Legado: Africa do Sul - Maputo</option>
                  {(quoteOptions?.routes ?? []).map((route) => (
                    <option key={route.id} value={route.id}>
                      {route.name} - {routeLabel(route)} - {route.currencyCode}
                    </option>
                  ))}
                </select>
                {selectedRoute ? (
                  <div className="mt-3 rounded-2xl border border-[var(--color-border)] bg-[var(--color-background-tertiary)] px-4 py-3 text-xs font-semibold text-[var(--color-text-secondary)]">
                    <span>{routeLabel(selectedRoute)}</span>
                    <span className="mx-2">/</span>
                    <span>{quoteShippingLabel(weightBilled, "Envio")} {selectedRoute.shippingFee} {selectedRoute.currencyCode}</span>
                    <span className="mx-2">/</span>
                    <span>Alfandega {customsDisplay(selectedRoute.customsType, selectedRoute.customsValue ?? selectedRoute.customsPercent)}</span>
                    <span className="mx-2">/</span>
                    <span>Prazo {selectedRoute.estimatedDaysLabel || "a confirmar"}</span>
                  </div>
                ) : null}
              </label>

              {!multiRoute ? (<>
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-[var(--color-text-secondary)]">
                  Moeda base
                </span>
                <select
                  value={draft.currency}
                  onChange={(event) =>
                    updateDraft({
                      currency: event.target.value,
                      exchangeRate: useManualExchangeRate ? draft.exchangeRate : 0,
                    })
                  }
                  className="admin-input"
                >
                  {((quoteOptions?.currencies ?? []).filter((currency) => currency.code !== "MZN").length > 0
                    ? (quoteOptions?.currencies ?? []).filter((currency) => currency.code !== "MZN")
                    : [
                        { code: "ZAR", name: "Rand sul-africano" },
                        { code: "USD", name: "Dolar americano" },
                      ]).map((currency) => (
                    <option key={currency.code} value={currency.code}>
                      {currency.code} - {currency.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="rounded-[22px] border border-[var(--color-border)] bg-[var(--color-background-tertiary)] px-4 py-4">
                <p className="text-sm font-medium text-[var(--color-text-secondary)]">
                  Taxa de cambio
                </p>
                {isRateLoading ? (
                  <p className="mt-2 text-sm font-semibold text-[var(--color-text-primary)]">
                    A carregar taxa ativa das Finanças...
                  </p>
                ) : activeRate ? (
                  <>
                    <p className="mt-2 font-[family-name:var(--font-sora)] text-lg font-semibold text-[var(--color-text-primary)]">
                      Taxa ativa das Finanças: {formatRate(activeRateValue)} MZN por 1 {selectedCurrency}
                    </p>
                    <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
                      Esta taxa vem da área Financeira e fica guardada como snapshot nesta cotação.
                    </p>
                  </>
                ) : (
                  <div className="mt-2 rounded-2xl border border-[#F1D7A8] bg-[#FFF5D8] px-4 py-3 text-sm text-[#7A5712]">
                    <p className="font-semibold">
                      {activeRateError || `Configure a taxa ${selectedCurrency} → MZN em Finanças antes de enviar esta cotação.`}
                    </p>
                    {canUseManualExchangeRate ? <Link href="/admin/finance" className="mt-3 inline-flex rounded-full bg-white px-3 py-2 text-xs font-semibold text-[#7A5712]">
                      Ir para Finanças
                    </Link> : null}
                  </div>
                )}

                {canUseManualExchangeRate ? (
                  <div className="mt-4 space-y-3 border-t border-[var(--color-border)] pt-4">
                    <label className="flex items-center gap-3 text-sm font-semibold text-[var(--color-text-primary)]">
                      <input
                        type="checkbox"
                        checked={useManualExchangeRate}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setUseManualExchangeRate(checked);
                          if (!checked) {
                            updateDraft({ exchangeRate: activeRateValue });
                          }
                        }}
                      />
                      Usar câmbio manual
                    </label>
                    {useManualExchangeRate ? (
                      <input
                        type="number"
                        min="0.01"
                        step="0.0001"
                        value={formatInputNumber(draft.exchangeRate)}
                        onChange={(event) =>
                          updateDraft({ exchangeRate: Number(event.target.value || 0) })
                        }
                        placeholder="Ex.: 4.50"
                        className={compactNumberInputClass}
                      />
                    ) : null}
                  </div>
                ) : null}
              </div>
              </>) : null}

              {perProduct ? (
                <fieldset className="min-w-0">
                  <legend className="mb-2 block text-sm font-medium text-[var(--color-text-secondary)]">
                    {multiRoute
                      ? "Preco de cada produto (unidade, na moeda da rota do produto)"
                      : `Preco de cada produto (unidade, em ${selectedCurrency})`}
                  </legend>
                  <div className="space-y-2">
                    {quoteLines.map((line) => {
                      const unit = Number(draft.linePrices?.[String(line.id)] || 0);
                      const lineRoute = routeOptions.find((route) => route.id === (draft.lineRoutes?.[String(line.id)] ?? draft.routeId));
                      const lineCurrency = multiRoute ? String(lineRoute?.currencyCode || selectedCurrency) : selectedCurrency;
                      return (
                        <label key={line.id} className="block rounded-2xl bg-[var(--color-background-secondary)] px-3 py-2">
                          <span className="flex items-center justify-between gap-2 text-xs font-semibold text-[var(--color-text-primary)]">
                            <span className="min-w-0 truncate">
                              Produto {line.lineNo} · {lineStoreLabel(line.store)}
                            </span>
                            <span className="shrink-0 text-[var(--color-text-secondary)]">x {line.quantity}</span>
                          </span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            aria-label={`Preco do produto ${line.lineNo}`}
                            value={formatInputNumber(unit)}
                            onChange={(event) => updateLinePrice(line.id, Number(event.target.value || 0))}
                            className={`${compactNumberInputClass} mt-1`}
                          />
                          {unit > 0 && line.quantity > 1 ? (
                            <span className="mt-1 block text-xs text-[var(--color-text-secondary)]">
                              {line.quantity} x {unit} = {Math.round(unit * line.quantity * 100) / 100} {lineCurrency}
                            </span>
                          ) : null}
                          {routeOptions.length > 1 ? (
                            <select
                              aria-label={`Rota do produto ${line.lineNo}`}
                              value={draft.lineRoutes?.[String(line.id)] ?? ""}
                              onChange={(event) => updateLineRoute(line.id, event.target.value ? Number(event.target.value) : null)}
                              className="admin-input mt-2 h-10 px-3! py-1! text-xs"
                            >
                              <option value="">Rota da cotacao{selectedRoute ? ` (${selectedRoute.name})` : ""}</option>
                              {routeOptions.map((route) => (
                                <option key={route.id} value={route.id}>
                                  {route.name} - {route.currencyCode}
                                </option>
                              ))}
                            </select>
                          ) : null}
                        </label>
                      );
                    })}
                  </div>
                  {multiRoute ? (
                    <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
                      Produtos de rotas diferentes: cada rota e um grupo com o seu cambio, transporte e taxas. O cliente paga um so total em MZN.
                    </p>
                  ) : (
                    <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
                      Produtos: {draft.baseAmount} {selectedCurrency} · equivale a {formatMoney(summary.productValue)} com a taxa ativa.
                      O envio e as taxas abaixo sao do pedido inteiro. Se algum produto vem de outro pais, escolhe a rota dele.
                    </p>
                  )}
                </fieldset>
              ) : (
                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-[var(--color-text-secondary)]">
                    Valor do produto na moeda de origem
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formatInputNumber(draft.baseAmount)}
                    onChange={(event) =>
                      updateDraft({ baseAmount: Number(event.target.value || 0) })
                    }
                    className={compactNumberInputClass}
                  />
                  <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
                    Equivale a {formatMoney(summary.productValue)} com a taxa ativa.
                  </p>
                </label>
              )}

              {multiRoute ? (
                <div className="md:col-span-2">
                  <RouteGroupsPanel
                    groups={routeGroupPreviews}
                    groupRates={groupRates}
                    adjustments={draft.routeAdjustments ?? {}}
                    canUseManualExchangeRate={canUseManualExchangeRate}
                    onAdjust={updateRouteAdjustment}
                    total={multiTotals.totalMzn}
                    weightBilled={weightBilled}
                  />
                </div>
              ) : null}

              {!multiRoute ? (<>
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-[var(--color-text-secondary)]">
                  {quoteShippingLabel(weightBilled, `Taxa de envio ${selectedRouteLabel}`)} (na moeda de origem)
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={formatInputNumber(draft.shippingFee)}
                  onChange={(event) =>
                    updateDraft({ shippingFee: Number(event.target.value || 0) })
                  }
                  className={compactNumberInputClass}
                />
                <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
                  Equivale a {formatMoney(summary.shippingValue)} com a taxa ativa.
                </p>
              </label>

              <label className="block">
                <span className="mb-2 block text-sm font-medium text-[var(--color-text-secondary)]">
                  Reserva de risco (%)
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={formatInputNumber(draft.returnRiskPercentage)}
                  onChange={(event) =>
                    updateDraft({
                      returnRiskPercentage: Number(event.target.value || 0),
                    })
                  }
                  className={compactNumberInputClass}
                />
                <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
                  Calculada apenas sobre o valor do produto.
                </p>
              </label>

              <label className="block">
                <span className="mb-2 block text-sm font-medium text-[var(--color-text-secondary)]">
                  Alfandega
                </span>
                <div className="grid grid-cols-[0.8fr_1fr] gap-2">
                  <select
                    value={draft.customsType || "PERCENT"}
                    onChange={(event) => {
                      const customsType = event.target.value as "PERCENT" | "FIXED";
                      const customsValue = Number(draft.customsValue ?? draft.operationalCostPercentage ?? 0);
                      updateDraft({
                        customsType,
                        customsValue,
                        operationalCostPercentage: customsType === "FIXED" ? 0 : customsValue,
                      });
                    }}
                    className="admin-input"
                  >
                    <option value="PERCENT">Percentagem</option>
                    <option value="FIXED">Valor fixo</option>
                  </select>
                  <input
                    type="number"
                    min="0"
                    max={(draft.customsType || "PERCENT") === "PERCENT" ? 1000 : undefined}
                    step="0.01"
                    value={formatInputNumber(draft.customsValue ?? draft.operationalCostPercentage)}
                    onChange={(event) => {
                      const customsValue = Number(event.target.value || 0);
                      updateDraft({
                        customsValue,
                        operationalCostPercentage: (draft.customsType || "PERCENT") === "FIXED" ? 0 : customsValue,
                      });
                    }}
                    placeholder={(draft.customsType || "PERCENT") === "FIXED" ? "2500" : "20"}
                    className={compactNumberInputClass}
                  />
                </div>
                <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
                  {(draft.customsType || "PERCENT") === "FIXED"
                    ? "Valor fixo em MZN, sem nova conversao."
                    : "Percentagem aplicada sobre o produto."}
                </p>
              </label>

              {weightBilled ? null : (
              <label className="block md:col-span-2">
                <span className="mb-2 block text-sm font-medium text-[var(--color-text-secondary)]">
                  Percentagem do site (%)
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={formatInputNumber(draft.commissionPercentage)}
                  onChange={(event) =>
                    updateDraft({
                      commissionPercentage: Number(event.target.value || 0),
                    })
                  }
                  className={compactNumberInputClass}
                />
                <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
                  Cobrada sobre o valor do produto ajustado, sem incluir transporte.
                </p>
              </label>
              )}
              </>) : null}
            </div>

            <section className="mt-5 rounded-[24px] border border-[var(--color-border)] bg-[var(--color-background-tertiary)] p-5">
              <div className="flex items-center justify-between gap-3">
                <strong className="font-[family-name:var(--font-sora)] text-lg">
                  Resumo da cotacao
                </strong>
                <span className="inline-flex rounded-full bg-[rgba(232,67,26,0.1)] px-3 py-1 text-xs font-semibold text-[var(--color-danger)]">
                  Cliente ve em MZN
                </span>
              </div>
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                <div className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--color-background-secondary)] px-4 py-3 text-sm">
                  <span>Produto</span>
                  <strong>{formatMoney(summary.productValue)}</strong>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--color-background-secondary)] px-4 py-3 text-sm">
                  <span>{shippingRowLabel}</span>
                  <strong>{formatMoney(summary.shippingValue)}</strong>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--color-background-secondary)] px-4 py-3 text-sm">
                  <span>Subtotal convertido</span>
                  <strong>{formatMoney(summary.subtotalConverted)}</strong>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--color-background-secondary)] px-4 py-3 text-sm">
                  <span>Reserva de risco</span>
                  <strong>{formatMoney(summary.returnRiskValue)}</strong>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--color-background-secondary)] px-4 py-3 text-sm">
                  <span>{multiRoute ? "Alfandega (de cada rota)" : `Alfandega (${customsDisplay(draft.customsType, draft.customsValue ?? draft.operationalCostPercentage)})`}</span>
                  <strong>{formatMoney(summary.operationalCostValue)}</strong>
                </div>
                {weightBilled ? null : (
                  <div className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--color-background-secondary)] px-4 py-3 text-sm">
                    <span>Taxa do site</span>
                    <strong>{formatMoney(summary.siteFeeValue)}</strong>
                  </div>
                )}
              </div>
            </section>

            <label className="mt-5 block">
              <span className="mb-2 block text-sm font-medium text-[var(--color-text-secondary)]">
                Notas para o cliente
              </span>
              <textarea
                value={draft.notes}
                onChange={(event) => updateDraft({ notes: event.target.value })}
                rows={4}
                className="admin-input min-h-[120px] resize-y"
              />
            </label>
          </section>

          <section className="admin-card p-6">
            <div className="mb-5">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-danger)]">
                Historico
              </p>
              <h2 className="mt-2 font-[family-name:var(--font-sora)] text-2xl font-semibold">
                Linha do tempo do pedido
              </h2>
            </div>

            <div className="space-y-4">
              {history.map((event, index) => (
                <div key={event.id} className="flex items-start gap-4">
                  <div className="flex flex-col items-center">
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded-full border-2 text-[10px] ${
                        event.state === "done"
                          ? "border-[var(--color-danger)] bg-[var(--color-danger)] text-white"
                          : event.state === "current"
                            ? "border-[var(--color-danger)] text-[var(--color-danger)]"
                            : "border-dashed border-[var(--color-border-strong)] text-transparent opacity-50"
                      }`}
                    >
                      {event.state === "done" ? "✓" : event.state === "current" ? "➜" : "•"}
                    </span>
                    {index < history.length - 1 ? (
                      <span
                        className={`mt-1 h-8 w-px ${
                          event.state === "future"
                            ? "bg-[var(--color-border)] opacity-40"
                            : "bg-[var(--color-danger)]"
                        }`}
                      />
                    ) : null}
                  </div>
                  <div className={event.state === "future" ? "opacity-55" : ""}>
                    <p
                      className={`font-medium ${
                        event.state === "current"
                          ? "text-[var(--color-danger)]"
                          : "text-[var(--color-text-primary)]"
                      }`}
                    >
                      {event.label}
                    </p>
                    <p className="text-sm text-[var(--color-text-secondary)]">
                      {event.date ? formatDate(event.date) : "Aguardando"}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        <aside className="sticky top-[132px] self-start">
          <div className="admin-card p-6">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-danger)]">
              Resumo da cotacao
            </p>
            <h2 className="mt-2 font-[family-name:var(--font-sora)] text-2xl font-semibold">
              Valores finais
            </h2>

            <div className="mt-5 space-y-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--color-text-secondary)]">Produto convertido</span>
                <strong>{formatMoney(summary.productValue)}</strong>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--color-text-secondary)]">{shippingRowLabel}</span>
                <strong>{formatMoney(summary.shippingValue)}</strong>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--color-text-secondary)]">Subtotal convertido</span>
                <strong>{formatMoney(summary.subtotalConverted)}</strong>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--color-text-secondary)]">Reserva de risco</span>
                <strong>{formatMoney(summary.returnRiskValue)}</strong>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--color-text-secondary)]">{multiRoute ? "Alfandega (de cada rota)" : `Alfandega (${customsDisplay(draft.customsType, draft.customsValue ?? draft.operationalCostPercentage)})`}</span>
                <strong>{formatMoney(summary.operationalCostValue)}</strong>
              </div>
              {weightBilled ? null : (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[var(--color-text-secondary)]">Taxa do site</span>
                  <strong>{formatMoney(summary.siteFeeValue)}</strong>
                </div>
              )}
            </div>

            <div className="my-5 h-px bg-[var(--color-border)]" />

            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-[var(--color-text-secondary)]">Total final</span>
              <strong className="font-[family-name:var(--font-sora)] text-3xl text-[var(--color-danger)]">
                {formatMoney(summary.totalFinal)}
              </strong>
            </div>

            {weightBilled ? null : (
              <div className="mt-4 flex items-center justify-between gap-3">
                <span className="text-sm text-[var(--color-text-secondary)]">Margem estimada</span>
                <strong className="text-lg font-semibold text-[#15803D]">
                  {summary.margin.toFixed(2)}%
                </strong>
              </div>
            )}

            {summary.lowMargin && !weightBilled ? (
              <div className="mt-4 rounded-2xl border border-[#F1D7A8] bg-[#FFF5D8] px-4 py-3 text-sm text-[#7A5712]">
                A margem caiu abaixo de 5%. Revê a taxa do site, o cambio ou os
                custos antes de enviar.
              </div>
            ) : null}

            <p className="mt-5 text-sm text-[var(--color-text-secondary)]">
              A validade da cotacao sera gerada automaticamente ao enviar.
            </p>

            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                disabled={!canSubmitQuote || !canSendQuote}
                title={quotePublishBlockReason ?? undefined}
                onClick={() => {
                  if (quotePublishBlockReason) {
                    setError(quotePublishBlockReason);
                    return;
                  }
                  setQuoteSendResult(null);
                  setQuoteSendError("");
                  setQuoteLinkCopied(false);
                  setRegExtraChannels({ sendWhatsapp: false, sendEmail: false });
                  setQuoteSendOpen(true);
                }}
                className="admin-button-danger justify-center"
              >
                {isPending
                  ? "A enviar..."
                  : pendingClarification
                    ? "Aguardando resposta"
                  : detail.latestQuoteSentAt
                    ? "Actualizar cotacao"
                  : detail.customerId
                    ? "Publicar cotacao"
                    : "Enviar cotacao ao cliente"}
              </button>
              <button
                type="button"
                disabled={!canSubmitQuote}
                onClick={() =>
                  startTransition(async () => {
                    await saveDraft();
                  })
                }
                className="admin-button-muted justify-center disabled:cursor-not-allowed disabled:opacity-50"
              >
                Guardar rascunho
              </button>
              {canSubmitQuote ? (
                <button
                  type="button"
                  onClick={openRefuseDialog}
                  className="text-sm font-semibold text-[var(--color-danger)]"
                >
                  Recusar pedido
                </button>
              ) : null}
              {!canSubmitQuote ? <p className="text-xs text-[var(--color-text-secondary)]">Sem permissao para enviar ou alterar cotacoes.</p> : null}
              {pendingClarification ? (
                <p className="text-xs font-semibold text-[#9F1239]">
                  O cliente precisa responder aos detalhes pedidos antes do envio da cotacao.
                </p>
              ) : null}
              {canSubmitQuote && quotePublishBlockReason && !pendingClarification ? (
                <p className="text-xs font-semibold text-[#9F1239]">
                  {quotePublishBlockReason}
                </p>
              ) : null}
            </div>

            {(detail.quoteSentAt || quoteSendResult) ? (
              <div className="mt-6 rounded-2xl border border-[#BFE8C8] bg-[#F0FFF4] px-4 py-4 text-sm text-[#14532D]">
                <p className="font-semibold">Cotacao enviada</p>
                <p className="mt-1">
                  {displayedQuoteSentAt ? formatDate(displayedQuoteSentAt) : "Data indisponivel"}
                  {displayedQuoteExpiresAt
                    ? ` · Valida ate ${formatDate(displayedQuoteExpiresAt)}`
                    : ""}
                </p>
                {quoteSendResult?.channels?.length ? (
                  <p className="mt-1">Canais: {quoteSendResult.channels.join(", ")}</p>
                ) : null}
                {quoteSendResult?.quoteUrl ? (
                  <div className="mt-3 flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => void copyQuoteLink()}
                      className="admin-button-muted justify-center"
                    >
                      {quoteLinkCopied ? "Link copiado" : "Copiar link da cotacao"}
                    </button>
                    {quoteSendResult.whatsappUrl ? (
                      <a
                        href={quoteSendResult.whatsappUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="admin-button-danger justify-center"
                      >
                        Abrir WhatsApp
                      </a>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="mt-8 border-t border-[var(--color-border)] pt-5">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-danger)]">
                Ultimos pedidos do cliente
              </p>
              <div className="mt-4 space-y-3">
                {detail.recentCustomerOrders.length ? (
                  detail.recentCustomerOrders.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-2xl bg-[var(--color-background-tertiary)] px-4 py-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <strong className="font-[family-name:var(--font-sora)]">
                          {item.number}
                        </strong>
                        <span className="text-xs text-[var(--color-text-secondary)]">
                          {formatDate(item.createdAt)}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-3 text-sm">
                        <span className="text-[var(--color-text-secondary)]">
                          {humanizeOrderStatus(item.status)}
                        </span>
                        <strong>{formatMoney(item.totalAmount)}</strong>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-[var(--color-text-secondary)]">
                    Sem outros pedidos recentes para este cliente.
                  </p>
                )}
              </div>
            </div>
          </div>
        </aside>
      </div>
      {clarificationOpen ? (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-black/45 px-4 py-6"
          onClick={() => {
            if (!isRequestingClarification) setClarificationOpen(false);
          }}
        >
          <div
            className="admin-card flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden p-0 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 px-6 pt-6">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-danger)]">
                  Pedir detalhes ao cliente
                </p>
                <h2 className="mt-2 font-[family-name:var(--font-sora)] text-2xl font-semibold text-[var(--color-text-primary)]">
                  Que informações faltam?
                </h2>
                <p className="mt-2 text-sm leading-6 text-[var(--color-text-secondary)]">
                  Seleciona os detalhes que o cliente precisa confirmar antes de preparares a cotação.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isRequestingClarification) setClarificationOpen(false);
                }}
                className="admin-button-muted shrink-0 justify-center px-4 py-2 text-sm"
              >
                Fechar
              </button>
            </div>

            <div className="overflow-y-auto px-6 py-5">
              <div className="grid gap-3 sm:grid-cols-2">
                {CLARIFICATION_FIELDS.map((field) => (
                  <label
                    key={field.value}
                    className={`flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-sm font-semibold transition ${
                      clarificationFields.includes(field.value)
                        ? "border-[rgba(232,67,26,0.45)] bg-[rgba(232,67,26,0.08)] text-[var(--color-text-primary)]"
                        : "border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-primary)] hover:border-[rgba(232,67,26,0.25)]"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={clarificationFields.includes(field.value)}
                      onChange={() => toggleClarificationField(field.value)}
                      className="h-4 w-4 shrink-0 accent-[var(--color-danger)]"
                    />
                    <span>{field.label}</span>
                  </label>
                ))}
              </div>

              {clarificationValidationError ? (
                <p className="mt-3 text-sm font-semibold text-[var(--color-danger)]" role="alert">
                  {clarificationValidationError}
                </p>
              ) : null}

              <label className="mt-5 block">
                <span className="mb-2 block text-sm font-semibold text-[var(--color-text-primary)]">
                  Mensagem para o cliente
                </span>
                <textarea
                  value={clarificationMessage}
                  onChange={(event) => setClarificationMessage(event.target.value)}
                  rows={4}
                  className="admin-input min-h-[104px] resize-y"
                  placeholder="Ex.: Precisamos confirmar o tamanho e a cor antes de preparar a cotação."
                />
              </label>
            </div>

            <div className="flex flex-col-reverse gap-3 px-6 pb-6 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={isRequestingClarification}
                onClick={() => setClarificationOpen(false)}
                className="admin-button-muted justify-center disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isRequestingClarification}
                onClick={() => void requestClarification()}
                className="admin-button-danger justify-center disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isRequestingClarification ? "A enviar..." : "Enviar pedido de detalhes"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <AdminConfirmDialog
        open={refuseDialogOpen}
        title="Recusar pedido?"
        message={`O pedido ${detail.number} sera cancelado e o cliente recebe o motivo. Esta acao fica registada no historico do cliente.`}
        confirmLabel="Recusar pedido"
        cancelLabel="Manter pedido"
        danger
        pending={isRefusing}
        onCancel={() => {
          if (!isRefusing) {
            setRefuseDialogOpen(false);
          }
        }}
        onConfirm={() => void refuseOrder()}
      >
        <CancelReasonField
          id="quote-refuse-reason"
          value={refuseReason}
          error={refuseReasonError}
          disabled={isRefusing}
          onChange={(value) => {
            setRefuseReason(value);
            if (refuseReasonError) setRefuseReasonError(null);
          }}
        />
      </AdminConfirmDialog>
      {quoteSendOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/75 px-4 py-8 backdrop-blur-md"
          style={{ animation: "overlay-in 0.15s ease-out" }}
        >
          <div
            className="w-full max-w-xl rounded-[28px] border border-white/[0.07] bg-[#0d1627] p-7 shadow-[0_32px_80px_rgba(0,0,0,0.65)]"
            style={{ animation: "modal-in 0.2s ease-out" }}
          >
            {/* HEADER */}
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-orange-400/80">
                  {detail.customerId ? "Publicar cotação" : "Enviar cotação"}
                </p>
                <h2 className="mt-1.5 font-[family-name:var(--font-sora)] text-[1.4rem] font-semibold leading-snug text-white">
                  {detail.customerId ? "Enviar cotação ao cliente" : "Escolher canais do cliente"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => { if (!quotePublishPending) setQuoteSendOpen(false); }}
                aria-label="Fechar"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                  <path d="M1 1l10 10M11 1L1 11" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
                </svg>
              </button>
            </div>

            <div className="mt-5 h-px bg-white/[0.06]" />

            {detail.customerId ? (
              <>
                {/* INFO BOX */}
                <div className="mt-5 flex gap-3 rounded-2xl border border-blue-400/20 bg-blue-500/10 px-4 py-3.5">
                  <svg className="mt-0.5 h-4 w-4 shrink-0 text-blue-300" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
                    <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a.75.75 0 000 1.5h.253a.25.25 0 01.244.304l-.459 2.066A1.75 1.75 0 0010.747 15H11a.75.75 0 000-1.5h-.253a.25.25 0 01-.244-.304l.459-2.066A1.75 1.75 0 009.253 9H9z" clipRule="evenodd" />
                  </svg>
                  <p className="text-sm leading-relaxed text-blue-100">
                    A cotação será enviada para a área{" "}
                    <strong className="font-semibold text-white">Meus pedidos</strong> do cliente. O cliente receberá uma notificação no portal.
                  </p>
                </div>

                {/* PORTAL CHANNEL — FIXED */}
                <div className="mt-6">
                  <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.18em] text-slate-500">Canal principal</p>
                  <div className="flex items-center gap-3.5 rounded-2xl border border-orange-500/25 bg-orange-500/[0.06] px-4 py-4">
                    <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] bg-orange-500/25">
                      <svg className="h-3 w-3 text-orange-300" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                        <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-white">Portal ShopeeMz</span>
                        <span className="rounded-full bg-orange-500/15 px-2 py-px text-[9px] font-bold uppercase tracking-wider text-orange-300">
                          Principal
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">Notificação no portal · Meus pedidos</p>
                    </div>
                  </div>
                </div>

                {/* OPTIONAL CHANNELS */}
                <div className="mt-5">
                  <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.18em] text-slate-500">Também avisar por</p>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <label
                      className={`flex cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3.5 text-sm font-medium transition-all duration-150 ${
                        regExtraChannels.sendWhatsapp
                          ? "border-orange-500/50 bg-orange-500/10 text-white"
                          : "border-white/[0.07] bg-white/[0.02] text-slate-400 hover:border-white/[0.15] hover:bg-white/[0.04] hover:text-white"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={regExtraChannels.sendWhatsapp}
                        onChange={(e) => setRegExtraChannels((c) => ({ ...c, sendWhatsapp: e.target.checked }))}
                        className="h-4 w-4 accent-orange-500"
                      />
                      WhatsApp
                      <span className="ml-auto text-[11px] text-slate-600">opcional</span>
                    </label>
                    <label
                      className={`flex cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3.5 text-sm font-medium transition-all duration-150 ${
                        regExtraChannels.sendEmail
                          ? "border-orange-500/50 bg-orange-500/10 text-white"
                          : "border-white/[0.07] bg-white/[0.02] text-slate-400 hover:border-white/[0.15] hover:bg-white/[0.04] hover:text-white"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={regExtraChannels.sendEmail}
                        onChange={(e) => setRegExtraChannels((c) => ({ ...c, sendEmail: e.target.checked }))}
                        className="h-4 w-4 accent-orange-500"
                      />
                      Email
                      <span className="ml-auto text-[11px] text-slate-600">opcional</span>
                    </label>
                  </div>
                </div>

                {/* SUCCESS STATE */}
                {quoteSendResult ? (
                  <div className="mt-5 flex gap-3 rounded-2xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3.5">
                    <svg className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" fill="none" viewBox="0 0 20 20" aria-hidden="true">
                      <circle cx="10" cy="10" r="9" stroke="currentColor" strokeWidth="1.5" />
                      <path d="M6.5 10l2.5 2.5 4.5-4.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    <div>
                      <p className="text-sm font-semibold text-emerald-100">Cotação publicada no portal do cliente.</p>
                      {quoteSendResult.channels?.length ? (
                        <p className="mt-0.5 text-xs text-emerald-400/70">Canais: {quoteSendResult.channels.join(", ")}</p>
                      ) : null}
                      {quoteSendResult.whatsappUrl ? (
                        <div className="mt-3">
                          <a href={quoteSendResult.whatsappUrl} target="_blank" rel="noreferrer" className="admin-button-danger inline-flex text-sm">
                            Abrir WhatsApp
                          </a>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {quoteSendError ? (
                  <div className="mt-5 rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
                    {quoteSendError}
                  </div>
                ) : null}

                {/* ACTIONS */}
                <div className="mt-7 h-px bg-white/[0.06]" />
                <div className="mt-5 flex flex-col gap-3 sm:flex-row-reverse">
                  <button
                    type="button"
                    disabled={quotePublishPending || Boolean(quotePublishBlockReason)}
                    onClick={() =>
                      startTransition(async () => {
                        await sendQuote({
                          sendWhatsapp: regExtraChannels.sendWhatsapp,
                          sendEmail: regExtraChannels.sendEmail,
                          copyOnly: false,
                          validHours: 24,
                        });
                      })
                    }
                    className="flex-1 rounded-full bg-[#e8431a] px-5 py-3 text-sm font-semibold text-white shadow-[0_4px_20px_rgba(232,67,26,0.35)] transition-all hover:bg-[#d63917] hover:shadow-[0_6px_28px_rgba(232,67,26,0.5)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {quotePublishPending ? "A publicar..." : "Publicar cotação"}
                  </button>
                  <button
                    type="button"
                    disabled={quotePublishPending}
                    onClick={() => setQuoteSendOpen(false)}
                    className="rounded-full border border-white/10 px-6 py-3 text-sm font-semibold text-slate-400 transition-all hover:border-white/20 hover:text-white disabled:opacity-50"
                  >
                    Cancelar
                  </button>
                </div>
              </>
            ) : (
              <>
                {/* CHANNEL CHECKBOXES */}
                <div className="mt-5 grid gap-2.5 sm:grid-cols-3">
                  {[
                    ["sendWhatsapp", "WhatsApp"],
                    ["sendEmail", "Email"],
                    ["copyOnly", "Copiar link apenas"],
                  ].map(([key, label]) => {
                    const isChecked = Boolean(quoteSendOptions[key as keyof QuoteSendOptions]);
                    return (
                      <label
                        key={key}
                        className={`flex cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3.5 text-sm font-medium transition-all duration-150 ${
                          isChecked
                            ? "border-orange-500/50 bg-orange-500/10 text-white"
                            : "border-white/[0.07] bg-white/[0.02] text-slate-400 hover:border-white/[0.15] hover:bg-white/[0.04] hover:text-white"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(event) =>
                            setQuoteSendOptions((current) => ({
                              ...current,
                              [key]: event.target.checked,
                            }))
                          }
                          className="h-4 w-4 accent-orange-500"
                        />
                        {label}
                      </label>
                    );
                  })}
                </div>

                <label className="mt-5 block max-w-[200px]">
                  <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.18em] text-slate-500">
                    Validade em horas
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={168}
                    value={quoteSendOptions.validHours}
                    onChange={(event) =>
                      setQuoteSendOptions((current) => ({
                        ...current,
                        validHours: Math.max(1, Math.min(168, Number(event.target.value || 24))),
                      }))
                    }
                    className="h-11 w-full rounded-2xl border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-sm text-white outline-none transition-colors focus:border-orange-500/40 focus:bg-white/[0.06]"
                  />
                </label>

                <div className="mt-5 rounded-2xl border border-white/[0.06] bg-[#060f1e] p-4">
                  <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-slate-500">
                    Preview WhatsApp
                  </p>
                  <pre className="mt-3 whitespace-pre-wrap break-words text-sm leading-[1.7] text-slate-300">
                    {quotePreviewMessage}
                  </pre>
                </div>

                {quoteSendResult ? (
                  <div className="mt-5 flex gap-3 rounded-2xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3.5">
                    <svg className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" fill="none" viewBox="0 0 20 20" aria-hidden="true">
                      <circle cx="10" cy="10" r="9" stroke="currentColor" strokeWidth="1.5" />
                      <path d="M6.5 10l2.5 2.5 4.5-4.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    <div>
                      <p className="text-sm font-semibold text-emerald-100">Cotação enviada.</p>
                      <p className="mt-0.5 text-xs text-emerald-400/70">Email: {quoteSendResult.emailSent ? "enviado" : "não enviado ou sem email"}</p>
                      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                        <button
                          type="button"
                          onClick={() => void copyQuoteLink()}
                          className="rounded-full border border-white/10 px-4 py-2.5 text-sm font-semibold text-slate-300 transition-all hover:border-white/20 hover:text-white"
                        >
                          {quoteLinkCopied ? "Link copiado" : "Copiar link da cotação"}
                        </button>
                        {quoteSendResult.whatsappUrl ? (
                          <a href={quoteSendResult.whatsappUrl} target="_blank" rel="noreferrer" className="admin-button-danger inline-flex justify-center text-sm">
                            Abrir WhatsApp
                          </a>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ) : null}

                {quoteSendError ? (
                  <div className="mt-5 rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
                    {quoteSendError}
                  </div>
                ) : null}

                <div className="mt-7 h-px bg-white/[0.06]" />
                <div className="mt-5 flex flex-col gap-3 sm:flex-row-reverse">
                  <button
                    type="button"
                    disabled={quotePublishPending || Boolean(quotePublishBlockReason) || (!quoteSendOptions.sendWhatsapp && !quoteSendOptions.sendEmail && !quoteSendOptions.copyOnly)}
                    onClick={() =>
                      startTransition(async () => {
                        await sendQuote(quoteSendOptions);
                      })
                    }
                    className="flex-1 rounded-full bg-[#e8431a] px-5 py-3 text-sm font-semibold text-white shadow-[0_4px_20px_rgba(232,67,26,0.35)] transition-all hover:bg-[#d63917] hover:shadow-[0_6px_28px_rgba(232,67,26,0.5)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {quotePublishPending ? "A enviar..." : "Enviar cotação ao cliente"}
                  </button>
                  <button
                    type="button"
                    disabled={quotePublishPending}
                    onClick={() => setQuoteSendOpen(false)}
                    className="rounded-full border border-white/10 px-6 py-3 text-sm font-semibold text-slate-400 transition-all hover:border-white/20 hover:text-white disabled:opacity-50"
                  >
                    Cancelar
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Produtos do pedido, cada um com loja, quantidade, descricao, link e as suas fotos. */
function QuoteProductCards({ lines }: { lines: OrderLine[] }) {
  return (
    <ol className="mt-4 grid gap-3 lg:grid-cols-2">
      {lines.map((line) => {
        const photos = line.photoUrls ?? [];
        return (
          <li key={line.id} className="min-w-0 rounded-2xl bg-[var(--color-background-secondary)] px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 break-words text-sm font-semibold text-[var(--color-text-primary)]">
                <span className="text-[var(--color-danger)]">Produto {line.lineNo}</span> · {lineStoreLabel(line.store)}
              </p>
              <span className="shrink-0 rounded-full border border-[var(--color-border)] px-2.5 py-0.5 text-xs font-semibold text-[var(--color-text-secondary)]">
                x {line.quantity}
              </span>
            </div>
            {line.description ? (
              <p className="mt-2 whitespace-pre-wrap break-words text-sm text-[var(--color-text-primary)]">{line.description}</p>
            ) : null}
            {line.link ? (
              <a
                href={line.link}
                target="_blank"
                rel="noreferrer"
                className="mt-2 block truncate text-sm font-semibold text-[var(--color-danger)]"
              >
                {line.link}
              </a>
            ) : (
              <p className="mt-2 text-xs text-[var(--color-text-secondary)]">Sem link</p>
            )}
            {photos.length ? (
              <div className="mt-3 grid grid-cols-2 gap-2">
                {photos.map((url, index) => (
                  <a
                    key={`${url}-${index}`}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="block overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-background-tertiary)]"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={url}
                      alt={`Foto ${index + 1} do produto ${line.lineNo}`}
                      className="h-36 w-full object-contain"
                    />
                  </a>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-[var(--color-text-secondary)]">Sem fotos neste produto</p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Prazo da rota: o texto pronto ou, senao, os dias minimo e maximo (como o backend guarda na cotacao). */
function routeDaysLabel(route: ShippingRouteOption | null) {
  if (route?.estimatedDaysLabel) return route.estimatedDaysLabel;
  const min = route?.estimatedMinDays;
  const max = route?.estimatedMaxDays;
  if (min != null && max != null) return `${min}-${max} dias`;
  if (min != null || max != null) return `${min ?? max} dias`;
  return "a confirmar";
}

/** Cotacao com varias rotas: um cartao por rota, com o cambio, o transporte e as taxas desse grupo. */
function RouteGroupsPanel({
  groups,
  groupRates,
  adjustments,
  canUseManualExchangeRate,
  onAdjust,
  total,
  weightBilled,
}: {
  weightBilled: boolean;
  groups: RouteGroupPreview[];
  groupRates: Record<string, GroupRate>;
  adjustments: Record<string, { exchangeRate?: number | null; shippingFee?: number | null }>;
  canUseManualExchangeRate: boolean;
  onAdjust: (routeId: number, patch: { exchangeRate?: number | null; shippingFee?: number | null }) => void;
  total: number;
}) {
  return (
    <section className="rounded-[24px] border border-[var(--color-border)] bg-[var(--color-background-tertiary)] p-4" aria-label="Grupos por rota">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--color-danger)]">Grupos por rota ({groups.length})</p>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        {groups.map((group, index) => {
          const route = group.route;
          const adjustment = adjustments[String(group.routeId)] ?? {};
          const finance = groupRates[group.currency];
          const manualRate = Number(adjustment.exchangeRate || 0);
          const customs = route?.customsType === "FIXED"
            ? "fixa"
            : `${Number(route?.customsValue ?? route?.customsPercent ?? 0)}%`;
          return (
            <article key={group.routeId} className="min-w-0 rounded-2xl border border-[var(--color-border)] bg-[var(--color-background-secondary)] p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-[family-name:var(--font-sora)] text-sm font-semibold">
                  Grupo {index + 1} · {route?.name || "Rota inactiva"}
                </h3>
                <span className="text-xs font-semibold text-[var(--color-text-secondary)]">
                  {group.currency || "?"} · Prazo {routeDaysLabel(route)}
                </span>
              </div>
              <ul className="mt-2 space-y-1 text-xs text-[var(--color-text-secondary)]">
                {group.lines.map((line) => (
                  <li key={line.id}>
                    Produto {line.lineNo} · {lineStoreLabel(line.store)} · x {line.quantity}
                  </li>
                ))}
              </ul>

              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <label className="block text-xs font-medium text-[var(--color-text-secondary)]">
                  Cambio (MZN por 1 {group.currency})
                  <span className="mt-1 block text-sm font-semibold text-[var(--color-text-primary)]">
                    {finance?.rate ? `${formatRate(finance.rate)} (Financas)` : finance?.error || "A carregar..."}
                  </span>
                  {canUseManualExchangeRate ? (
                    <input
                      type="number"
                      min="0"
                      step="0.0001"
                      aria-label={`Cambio manual da rota ${route?.name ?? group.routeId}`}
                      placeholder="Manual (opcional)"
                      value={manualRate > 0 ? String(manualRate) : ""}
                      onChange={(event) => onAdjust(group.routeId, { exchangeRate: Number(event.target.value || 0) || null })}
                      className="admin-input mt-1 h-10 w-full min-w-0 px-3! py-1! text-sm"
                    />
                  ) : null}
                </label>
                <label className="block text-xs font-medium text-[var(--color-text-secondary)]">
                  {quoteShippingLabel(weightBilled, "Transporte")} ({group.currency})
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    aria-label={`Transporte da rota ${route?.name ?? group.routeId}`}
                    value={group.shippingOrigin > 0 ? String(group.shippingOrigin) : ""}
                    onChange={(event) => onAdjust(group.routeId, { shippingFee: Number(event.target.value || 0) || null })}
                    className="admin-input mt-1 h-10 w-full min-w-0 px-3! py-1! text-sm"
                  />
                </label>
              </div>

              <dl className="mt-3 space-y-1 text-xs">
                <div className="flex justify-between gap-2"><dt>Produtos ({group.productOrigin} {group.currency})</dt><dd className="font-semibold">{formatMoney(group.productMzn)}</dd></div>
                <div className="flex justify-between gap-2"><dt>{quoteShippingLabel(weightBilled, "Transporte")}</dt><dd className="font-semibold">{formatMoney(group.shippingMzn)}</dd></div>
                <div className="flex justify-between gap-2"><dt>Reserva de risco ({Number(route?.riskPercent || 0)}%)</dt><dd className="font-semibold">{formatMoney(group.riskMzn)}</dd></div>
                <div className="flex justify-between gap-2"><dt>Alfandega ({customs})</dt><dd className="font-semibold">{formatMoney(group.customsMzn)}</dd></div>
                {weightBilled ? null : (
                  <div className="flex justify-between gap-2"><dt>Taxa do site ({Number(route?.sitePercent || 0)}%)</dt><dd className="font-semibold">{formatMoney(group.siteMzn)}</dd></div>
                )}
                <div className="flex justify-between gap-2 border-t border-[var(--color-border)] pt-1 text-sm"><dt className="font-semibold">Total do grupo</dt><dd className="font-semibold">{formatMoney(group.totalMzn)}</dd></div>
              </dl>
            </article>
          );
        })}
      </div>
      <p className="mt-3 flex items-center justify-between rounded-2xl bg-[var(--color-background-secondary)] px-4 py-3 text-sm">
        <span className="font-semibold">Total do pedido (um so pagamento)</span>
        <strong className="font-[family-name:var(--font-sora)] text-[var(--color-danger)]">{formatMoney(total)}</strong>
      </p>
    </section>
  );
}
