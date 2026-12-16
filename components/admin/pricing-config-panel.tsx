"use client";

import { useEffect, useState } from "react";

import { ShippingRouteManager } from "@/components/admin/shipping-route-manager";
import { adminApiFetch } from "@/lib/admin/api-client";
import type { PricingCurrency, ShippingLocationOption, ShippingRouteOption } from "@/lib/admin/types";

type Feedback = { tone: "success" | "error"; message: string } | null;

const inputClass = "admin-input h-11 rounded-2xl px-3! py-2! text-sm";

export function PricingConfigPanel() {
  const [currencies, setCurrencies] = useState<PricingCurrency[]>([]);
  const [locations, setLocations] = useState<ShippingLocationOption[]>([]);
  const [routes, setRoutes] = useState<ShippingRouteOption[]>([]);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [currencyForm, setCurrencyForm] = useState({ code: "EUR", name: "Euro", symbol: "€" });
  const [locationForm, setLocationForm] = useState({ country: "", city: "", label: "" });
  async function load() {
    setIsLoading(true);
    try {
      const [currencyRows, locationRows, routeRows] = await Promise.all([
        adminApiFetch<PricingCurrency[]>("/api/admin/currencies"),
        adminApiFetch<ShippingLocationOption[]>("/api/admin/shipping-locations"),
        adminApiFetch<ShippingRouteOption[]>("/api/admin/shipping-routes"),
      ]);
      setCurrencies(currencyRows);
      setLocations(locationRows);
      setRoutes(routeRows);
      setFeedback(null);
    } catch (error) {
      setFeedback({ tone: "error", message: error instanceof Error ? error.message : "Nao foi possivel carregar configuracoes." });
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function createCurrency() {
    try {
      await adminApiFetch("/api/admin/currencies", {
        method: "POST",
        body: JSON.stringify({ ...currencyForm, active: true }),
      });
      setFeedback({ tone: "success", message: "Moeda criada." });
      await load();
    } catch (error) {
      setFeedback({ tone: "error", message: error instanceof Error ? error.message : "Nao foi possivel criar moeda." });
    }
  }

  async function createLocation() {
    try {
      await adminApiFetch("/api/admin/shipping-locations", {
        method: "POST",
        body: JSON.stringify({ ...locationForm, active: true }),
      });
      setLocationForm({ country: "", city: "", label: "" });
      setFeedback({ tone: "success", message: "Local criado." });
      await load();
    } catch (error) {
      setFeedback({ tone: "error", message: error instanceof Error ? error.message : "Nao foi possivel criar local." });
    }
  }

  async function toggleCurrency(currency: PricingCurrency) {
    await adminApiFetch(`/api/admin/currencies/${currency.id}`, {
      method: "PATCH",
      body: JSON.stringify({ active: !currency.active }),
    });
    await load();
  }

  async function toggleLocation(location: ShippingLocationOption) {
    await adminApiFetch(`/api/admin/shipping-locations/${location.id}`, {
      method: "PATCH",
      body: JSON.stringify({ active: !location.active }),
    });
    await load();
  }

  return (
    <section className="admin-card p-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-danger)]">Moedas e rotas</p>
          <h2 className="mt-2 font-[family-name:var(--font-sora)] text-2xl font-semibold">Motor de cotacao internacional</h2>
          <p className="mt-2 max-w-3xl text-sm text-[var(--color-text-secondary)]">
            Define moedas, locais e rotas. Os valores das rotas sao manuais e ficam guardados como snapshot em cada cotacao.
          </p>
        </div>
        <button type="button" onClick={() => void load()} className="admin-button-muted h-11 px-4 text-sm">
          {isLoading ? "A carregar..." : "Actualizar"}
        </button>
      </div>

      {feedback ? (
        <div className={`mt-4 rounded-2xl border px-4 py-3 text-sm font-semibold ${feedback.tone === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700"}`}>
          {feedback.message}
        </div>
      ) : null}

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-[var(--color-border)] p-4">
          <h3 className="font-semibold text-[var(--color-text-primary)]">Moedas</h3>
          <div className="mt-3 grid gap-2">
            <input className={inputClass} value={currencyForm.code} onChange={(e) => setCurrencyForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} placeholder="EUR" />
            <input className={inputClass} value={currencyForm.name} onChange={(e) => setCurrencyForm((f) => ({ ...f, name: e.target.value }))} placeholder="Euro" />
            <input className={inputClass} value={currencyForm.symbol} onChange={(e) => setCurrencyForm((f) => ({ ...f, symbol: e.target.value }))} placeholder="€" />
            <button type="button" onClick={() => void createCurrency()} className="admin-button-danger justify-center text-sm">Criar moeda</button>
          </div>
          <div className="mt-4 space-y-2">
            {currencies.map((currency) => (
              <div key={currency.id} className="flex items-center justify-between rounded-xl bg-[var(--color-background-tertiary)] px-3 py-2 text-sm">
                <span><strong>{currency.code}</strong> {currency.name}</span>
                <button type="button" onClick={() => void toggleCurrency(currency)} className="text-xs font-bold text-[var(--color-danger)]">
                  {currency.active ? "Desactivar" : "Activar"}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--color-border)] p-4">
          <h3 className="font-semibold text-[var(--color-text-primary)]">Locais</h3>
          <div className="mt-3 grid gap-2">
            <input className={inputClass} value={locationForm.country} onChange={(e) => setLocationForm((f) => ({ ...f, country: e.target.value }))} placeholder="Portugal" />
            <input className={inputClass} value={locationForm.city} onChange={(e) => setLocationForm((f) => ({ ...f, city: e.target.value }))} placeholder="Lisboa" />
            <input className={inputClass} value={locationForm.label} onChange={(e) => setLocationForm((f) => ({ ...f, label: e.target.value }))} placeholder="Lisboa, Portugal" />
            <button type="button" onClick={() => void createLocation()} className="admin-button-danger justify-center text-sm">Criar local</button>
          </div>
          <div className="mt-4 max-h-72 space-y-2 overflow-auto">
            {locations.map((location) => (
              <div key={location.id} className="flex items-center justify-between rounded-xl bg-[var(--color-background-tertiary)] px-3 py-2 text-sm">
                <span>{location.label}</span>
                <button type="button" onClick={() => void toggleLocation(location)} className="text-xs font-bold text-[var(--color-danger)]">
                  {location.active ? "Desactivar" : "Activar"}
                </button>
              </div>
            ))}
          </div>
        </div>

      </div>

      <ShippingRouteManager routes={routes} locations={locations} currencies={currencies} onReload={load} />
    </section>
  );
}
