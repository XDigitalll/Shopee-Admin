"use client";

import { type ReactNode, useMemo, useRef, useState } from "react";

import { adminApiFetch } from "@/lib/admin/api-client";
import {
  EMPTY_ROUTE_FORM,
  ROUTE_CURRENCY_CODES,
  type RouteFormErrors,
  type RouteFormField,
  type RouteFormValues,
  describeRoute,
  routeToForm,
  routeToPayload,
  sortRoutes,
  suggestRouteName,
  validateRouteForm,
} from "@/lib/admin/shipping-route-form";
import type { PricingCurrency, ShippingLocationOption, ShippingRouteOption } from "@/lib/admin/types";

type Feedback = { tone: "success" | "error"; message: string } | null;
type RouteFilter = "all" | "active" | "inactive";

const inputClass = "admin-input h-11 w-full rounded-2xl px-3! py-2! text-sm";
// .admin-input traz um padding vertical grande que, numa caixa de 44 px, corta o texto dos <select>.
const selectClass = `${inputClass} !py-0 leading-normal`;
const FILTERS: { id: RouteFilter; label: string }[] = [
  { id: "all", label: "Todas" },
  { id: "active", label: "Activas" },
  { id: "inactive", label: "Inactivas" },
];

function Field({ label, hint, error, htmlFor, children }: { label: string; hint?: string; error?: string; htmlFor: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="text-xs font-semibold text-[var(--color-text-primary)]">{label}</label>
      <div className="mt-1.5">{children}</div>
      {error ? (
        <p id={`${htmlFor}-error`} className="mt-1 text-xs font-semibold text-[var(--color-danger)]">{error}</p>
      ) : hint ? (
        <p className="mt-1 text-xs text-[var(--color-text-secondary)]">{hint}</p>
      ) : null}
    </div>
  );
}

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <fieldset className="rounded-2xl border border-[var(--color-border)] p-4">
      <legend className="flex items-center gap-2 px-1 text-sm font-semibold text-[var(--color-text-primary)]">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--color-danger)] text-xs font-bold text-white">{number}</span>
        {title}
      </legend>
      <div className="mt-2 grid gap-3">{children}</div>
    </fieldset>
  );
}

/** Criar, editar e gerir as rotas de envio usadas nas cotações. */
export function ShippingRouteManager({
  routes,
  locations,
  currencies,
  onReload,
}: {
  routes: ShippingRouteOption[];
  locations: ShippingLocationOption[];
  currencies: PricingCurrency[];
  onReload: () => Promise<void>;
}) {
  const [form, setForm] = useState<RouteFormValues>(EMPTY_ROUTE_FORM);
  const [errors, setErrors] = useState<RouteFormErrors>({});
  const [editingId, setEditingId] = useState<number | null>(null);
  /** Enquanto o nome não for escrito à mão, acompanha a origem e o destino escolhidos. */
  const [nameEdited, setNameEdited] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [saving, setSaving] = useState(false);
  const [busyRouteId, setBusyRouteId] = useState<number | null>(null);
  const [filter, setFilter] = useState<RouteFilter>("all");
  const formRef = useRef<HTMLFormElement | null>(null);

  const editingRoute = editingId == null ? null : routes.find((route) => route.id === editingId) ?? null;

  // Locais activos, mais os que a rota em edição já usa (podem ter sido desactivados entretanto).
  const locationOptions = useMemo(() => {
    const keep = new Set([form.originLocationId, form.destinationLocationId]);
    return locations.filter((location) => location.active || keep.has(String(location.id)));
  }, [locations, form.originLocationId, form.destinationLocationId]);

  // Moedas activas que o backend aceita numa rota, mais a da rota em edição.
  const currencyOptions = useMemo(() => {
    const active = new Set(currencies.filter((currency) => currency.active).map((currency) => String(currency.code)));
    return ROUTE_CURRENCY_CODES.filter((code) => active.has(code) || code === form.currencyCode);
  }, [currencies, form.currencyCode]);

  const visibleRoutes = useMemo(() => {
    const sorted = sortRoutes(routes);
    if (filter === "active") return sorted.filter((route) => route.active);
    if (filter === "inactive") return sorted.filter((route) => !route.active);
    return sorted;
  }, [routes, filter]);

  const activeCount = routes.filter((route) => route.active).length;

  function update(patch: Partial<RouteFormValues>) {
    setForm((current) => {
      const next = { ...current, ...patch };
      if (!nameEdited && ("originLocationId" in patch || "destinationLocationId" in patch)) {
        const find = (id: string) => locations.find((location) => String(location.id) === id);
        const suggested = suggestRouteName(find(next.originLocationId), find(next.destinationLocationId));
        if (suggested) next.name = suggested;
      }
      return next;
    });
    setErrors((current) => {
      const next = { ...current };
      for (const key of Object.keys(patch)) delete next[key as RouteFormField];
      if ("originLocationId" in patch) delete next.destinationLocationId;
      if ("customsType" in patch) delete next.customsValue;
      if ("estimatedMinDays" in patch) delete next.estimatedMaxDays;
      return next;
    });
  }

  function resetForm() {
    setForm(EMPTY_ROUTE_FORM);
    setErrors({});
    setEditingId(null);
    setNameEdited(false);
  }

  function startEdit(route: ShippingRouteOption) {
    setForm(routeToForm(route));
    setErrors({});
    setEditingId(route.id);
    setNameEdited(true);
    setFeedback(null);
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  async function save() {
    if (saving) return;
    const result = validateRouteForm(form);
    if (!result.ok) {
      setErrors(result.errors);
      setFeedback({ tone: "error", message: "Há campos por corrigir, assinalados a vermelho." });
      return;
    }
    setSaving(true);
    try {
      if (editingId == null) {
        await adminApiFetch("/api/admin/shipping-routes", { method: "POST", body: JSON.stringify(result.payload) });
      } else {
        await adminApiFetch(`/api/admin/shipping-routes/${editingId}`, { method: "PATCH", body: JSON.stringify(result.payload) });
      }
      setFeedback({ tone: "success", message: editingId == null ? `Rota "${result.payload.name}" criada.` : `Rota "${result.payload.name}" actualizada.` });
      resetForm();
      await onReload();
    } catch (error) {
      setFeedback({ tone: "error", message: error instanceof Error ? error.message : "Não foi possível guardar a rota." });
    } finally {
      setSaving(false);
    }
  }

  async function runOnRoute(route: ShippingRouteOption, action: () => Promise<unknown>, done: string) {
    if (busyRouteId != null) return;
    setBusyRouteId(route.id);
    try {
      await action();
      setFeedback({ tone: "success", message: done });
      await onReload();
    } catch (error) {
      setFeedback({ tone: "error", message: error instanceof Error ? error.message : "Não foi possível concluir a operação." });
    } finally {
      setBusyRouteId(null);
    }
  }

  const toggleRoute = (route: ShippingRouteOption) => runOnRoute(
    route,
    () => adminApiFetch(`/api/admin/shipping-routes/${route.id}`, {
      method: "PATCH",
      body: JSON.stringify(routeToPayload(route, { active: !route.active })),
    }),
    route.active ? `Rota "${route.name}" desactivada.` : `Rota "${route.name}" activada.`,
  );

  const duplicateRoute = (route: ShippingRouteOption) => runOnRoute(
    route,
    () => adminApiFetch(`/api/admin/shipping-routes/${route.id}/duplicate`, { method: "POST" }),
    `Cópia de "${route.name}" criada como inactiva. Edita-a e activa quando estiver pronta.`,
  );

  const invalid = (field: RouteFormField) => ({
    "aria-invalid": Boolean(errors[field]),
    "aria-describedby": errors[field] ? `route-${field}-error` : undefined,
  });
  const noLocations = locationOptions.length < 2;

  return (
    <div className="mt-6 rounded-2xl border border-[var(--color-border)] p-4 sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="font-semibold text-[var(--color-text-primary)]">Rotas de envio</h3>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Cada rota junta um percurso aos custos e ao prazo usados na cotação.
          </p>
        </div>
        <p className="text-xs font-semibold text-[var(--color-text-secondary)]">
          {routes.length} {routes.length === 1 ? "rota" : "rotas"} · {activeCount} {activeCount === 1 ? "activa" : "activas"}
        </p>
      </div>

      {feedback ? (
        <div role="status" className={`mt-4 rounded-2xl border px-4 py-3 text-sm font-semibold ${feedback.tone === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700"}`}>
          {feedback.message}
        </div>
      ) : null}

      <div className="mt-4 grid gap-5 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* ── Formulário ─────────────────────────────────────────── */}
        <form
          ref={formRef}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
          className="grid content-start gap-4"
          style={{ scrollMarginTop: "96px" }}
        >
          <p className="text-sm font-semibold text-[var(--color-text-primary)]">
            {editingRoute ? `A editar: ${editingRoute.name}` : "Nova rota"}
          </p>

          <Step number={1} title="Percurso">
            {noLocations ? (
              <p className="text-xs font-semibold text-[var(--color-danger)]">
                São precisos pelo menos dois locais activos. Cria-os em &quot;Locais&quot;, acima.
              </p>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Origem" htmlFor="route-originLocationId" error={errors.originLocationId}>
                <select id="route-originLocationId" className={selectClass} value={form.originLocationId} onChange={(e) => update({ originLocationId: e.target.value })} {...invalid("originLocationId")}>
                  <option value="">Escolher…</option>
                  {locationOptions.map((location) => <option key={location.id} value={location.id}>{location.label}</option>)}
                </select>
              </Field>
              <Field label="Destino" htmlFor="route-destinationLocationId" error={errors.destinationLocationId}>
                <select id="route-destinationLocationId" className={selectClass} value={form.destinationLocationId} onChange={(e) => update({ destinationLocationId: e.target.value })} {...invalid("destinationLocationId")}>
                  <option value="">Escolher…</option>
                  {locationOptions.filter((location) => String(location.id) !== form.originLocationId).map((location) => <option key={location.id} value={location.id}>{location.label}</option>)}
                </select>
              </Field>
            </div>
            <Field label="Nome da rota" htmlFor="route-name" error={errors.name} hint="Preenchido sozinho ao escolheres origem e destino. Podes mudar.">
              <input
                id="route-name"
                className={inputClass}
                value={form.name}
                onChange={(e) => {
                  setNameEdited(e.target.value.trim().length > 0);
                  update({ name: e.target.value });
                }}
                placeholder="Portugal -> Maputo"
                {...invalid("name")}
              />
            </Field>
          </Step>

          <Step number={2} title="Custos">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Moeda do envio" htmlFor="route-currencyCode" error={errors.currencyCode}>
                <select id="route-currencyCode" className={selectClass} value={form.currencyCode} onChange={(e) => update({ currencyCode: e.target.value })} {...invalid("currencyCode")}>
                  {currencyOptions.map((code) => <option key={code} value={code}>{code}</option>)}
                </select>
              </Field>
              <Field label={`Custo do envio (${form.currencyCode})`} htmlFor="route-shippingFee" error={errors.shippingFee}>
                <input id="route-shippingFee" className={inputClass} inputMode="decimal" value={form.shippingFee} onChange={(e) => update({ shippingFee: e.target.value })} placeholder="100" {...invalid("shippingFee")} />
              </Field>
              <Field label="Alfândega: tipo" htmlFor="route-customsType">
                <select id="route-customsType" className={selectClass} value={form.customsType} onChange={(e) => update({ customsType: e.target.value as RouteFormValues["customsType"] })}>
                  <option value="PERCENT">Percentagem do produto</option>
                  <option value="FIXED">Valor fixo em MZN</option>
                </select>
              </Field>
              <Field label={form.customsType === "FIXED" ? "Alfândega (MZN)" : "Alfândega (%)"} htmlFor="route-customsValue" error={errors.customsValue}>
                <input id="route-customsValue" className={inputClass} inputMode="decimal" value={form.customsValue} onChange={(e) => update({ customsValue: e.target.value })} placeholder={form.customsType === "FIXED" ? "2500" : "20"} {...invalid("customsValue")} />
              </Field>
              <Field label="Reserva de risco (%)" htmlFor="route-riskPercent" error={errors.riskPercent}>
                <input id="route-riskPercent" className={inputClass} inputMode="decimal" value={form.riskPercent} onChange={(e) => update({ riskPercent: e.target.value })} placeholder="10" {...invalid("riskPercent")} />
              </Field>
              <Field label="Serviço ShopeeMz (%)" hint="Não conta no catálogo nem nas encomendas por peso." htmlFor="route-sitePercent" error={errors.sitePercent}>
                <input id="route-sitePercent" className={inputClass} inputMode="decimal" value={form.sitePercent} onChange={(e) => update({ sitePercent: e.target.value })} placeholder="15" {...invalid("sitePercent")} />
              </Field>
            </div>
          </Step>

          <Step number={3} title="Prazo e notas">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Prazo mínimo (dias)" htmlFor="route-estimatedMinDays" error={errors.estimatedMinDays} hint="Opcional.">
                <input id="route-estimatedMinDays" className={inputClass} inputMode="numeric" value={form.estimatedMinDays} onChange={(e) => update({ estimatedMinDays: e.target.value })} placeholder="2" {...invalid("estimatedMinDays")} />
              </Field>
              <Field label="Prazo máximo (dias)" htmlFor="route-estimatedMaxDays" error={errors.estimatedMaxDays} hint="Opcional.">
                <input id="route-estimatedMaxDays" className={inputClass} inputMode="numeric" value={form.estimatedMaxDays} onChange={(e) => update({ estimatedMaxDays: e.target.value })} placeholder="5" {...invalid("estimatedMaxDays")} />
              </Field>
            </div>
            <Field label="Notas internas" htmlFor="route-notes" hint="Opcional. Só a equipa vê.">
              <textarea id="route-notes" className="admin-input w-full rounded-2xl px-3 py-2 text-sm" rows={2} value={form.notes} onChange={(e) => update({ notes: e.target.value })} />
            </Field>
            <label className="flex items-center gap-2 text-sm font-semibold text-[var(--color-text-primary)]">
              <input type="checkbox" checked={form.active} onChange={(e) => update({ active: e.target.checked })} className="h-4 w-4" />
              Rota activa (disponível nas cotações)
            </label>
          </Step>

          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={saving} aria-busy={saving} className="admin-button-danger flex-1 justify-center text-sm disabled:opacity-60">
              {saving ? "A guardar…" : editingRoute ? "Guardar alterações" : "Criar rota"}
            </button>
            <button type="button" onClick={resetForm} disabled={saving} className="admin-button-muted px-4 text-sm disabled:opacity-60">
              {editingRoute ? "Cancelar" : "Limpar"}
            </button>
          </div>
        </form>

        {/* ── Lista ──────────────────────────────────────────────── */}
        <div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar rotas">
            {FILTERS.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setFilter(option.id)}
                aria-pressed={filter === option.id}
                className={`rounded-full border px-3 py-1.5 text-xs font-bold ${filter === option.id ? "border-[var(--color-danger)] text-[var(--color-danger)]" : "border-[var(--color-border)] text-[var(--color-text-secondary)]"}`}
              >
                {option.label}
              </button>
            ))}
          </div>

          {visibleRoutes.length === 0 ? (
            <p className="mt-4 rounded-2xl border border-dashed border-[var(--color-border)] px-4 py-8 text-center text-sm text-[var(--color-text-secondary)]">
              {routes.length === 0 ? "Ainda não há rotas. Cria a primeira no formulário." : "Nenhuma rota neste filtro."}
            </p>
          ) : (
            <ul className="mt-3 grid gap-3">
              {visibleRoutes.map((route) => {
                const busy = busyRouteId === route.id;
                const editingThis = editingId === route.id;
                return (
                  <li key={route.id} className={`rounded-2xl border bg-[var(--color-background-tertiary)] p-4 text-sm ${editingThis ? "border-[var(--color-danger)]" : "border-[var(--color-border)]"}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-[var(--color-text-primary)]">{route.name}</p>
                        <p className="mt-1 text-[var(--color-text-secondary)]">{route.origin.label} {"→"} {route.destination.label}</p>
                      </div>
                      <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${route.active ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}`}>
                        {route.active ? "Activa" : "Inactiva"}
                      </span>
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-5">
                      {describeRoute(route).map((row) => (
                        <div key={row.label}>
                          <dt className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-secondary)]">{row.label}</dt>
                          <dd className="mt-0.5 font-semibold text-[var(--color-text-primary)]">{row.value}</dd>
                        </div>
                      ))}
                    </dl>
                    {route.notes ? <p className="mt-3 text-xs text-[var(--color-text-secondary)]">{route.notes}</p> : null}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" onClick={() => startEdit(route)} disabled={busy || saving} className="admin-button-muted px-3 py-2 text-xs disabled:opacity-60">
                        {editingThis ? "A editar" : "Editar"}
                      </button>
                      <button type="button" onClick={() => void duplicateRoute(route)} disabled={busyRouteId != null} className="admin-button-muted px-3 py-2 text-xs disabled:opacity-60">
                        Duplicar
                      </button>
                      <button type="button" onClick={() => void toggleRoute(route)} disabled={busyRouteId != null || editingThis} aria-busy={busy} className="admin-button-muted px-3 py-2 text-xs disabled:opacity-60">
                        {busy ? "A guardar…" : route.active ? "Desactivar" : "Activar"}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
