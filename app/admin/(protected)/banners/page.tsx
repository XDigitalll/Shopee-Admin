"use client";

/* eslint-disable @next/next/no-img-element -- miniaturas de imagens do Supabase/URLs externas. */

import { useEffect, useState } from "react";
import { BannerForm } from "@/components/admin/banners/banner-form";
import { adminApiFetch } from "@/lib/admin/api-client";
import * as bannerRules from "@/lib/admin/banner-presentation";
import { BANNER_DEVICES, BANNER_DEVICE_LABELS, bannerImageUrlFor, normalizeDisplayMode } from "@/lib/admin/banner-presentation";
import {
  bannerToForm,
  bannerUpdatePayload,
  emptyBannerForm,
  formToPayload,
  type AdminBanner,
  type BannerFormState,
} from "@/lib/admin/banner-form";

function BannerIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" {...props}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 9h18" />
      <path d="M9 9v10" />
    </svg>
  );
}

function EyeIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" {...props}>
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" {...props}>
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}

function TrashIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" {...props}>
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
      <path d="M9 6V4h6v2" />
    </svg>
  );
}

function ChevronUpIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" {...props}>
      <polyline points="18 15 12 9 6 15" />
    </svg>
  );
}

function ChevronDownIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" {...props}>
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

type FormSession = { key: number; editing: AdminBanner | null; initial: BannerFormState };

export default function BannersPage() {
  const [banners, setBanners] = useState<AdminBanner[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [success, setSuccess] = useState("");
  const [session, setSession] = useState<FormSession | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  async function load() {
    setLoading(true);
    try {
      const data = await adminApiFetch<AdminBanner[]>("/api/admin/banners");
      setBanners(data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar banners.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    adminApiFetch<AdminBanner[]>("/api/admin/banners")
      .then((data) => setBanners(data ?? []))
      .catch((err) => setError(err instanceof Error ? err.message : "Erro ao carregar banners."))
      .finally(() => setLoading(false));
  }, []);

  function openForm(editing: AdminBanner | null) {
    setSession({
      key: Date.now(),
      editing,
      initial: editing ? bannerToForm(editing, bannerRules) : emptyBannerForm(banners.length + 1),
    });
    setError("");
    setFormError("");
    setSuccess("");
  }

  async function save(payload: ReturnType<typeof formToPayload>) {
    if (!session) return;
    setSaving(true);
    setFormError("");
    try {
      if (session.editing) {
        await adminApiFetch(`/api/admin/banners/${session.editing.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        setSuccess("Banner atualizado.");
      } else {
        await adminApiFetch("/api/admin/banners", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setSuccess("Banner criado.");
      }
      setSession(null);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Erro ao guardar banner.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(b: AdminBanner) {
    try {
      await adminApiFetch(`/api/admin/banners/${b.id}`, {
        method: "PUT",
        body: JSON.stringify(bannerUpdatePayload(b, { active: !b.active })),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao alterar estado.");
    }
  }

  async function deleteBanner(b: AdminBanner) {
    if (!window.confirm(`Eliminar o banner «${b.title}»? Esta acção não pode ser desfeita.`)) return;
    setDeletingId(b.id);
    try {
      await adminApiFetch(`/api/admin/banners/${b.id}`, { method: "DELETE" });
      setSuccess("Banner eliminado.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao eliminar banner.");
    } finally {
      setDeletingId(null);
    }
  }

  async function moveOrder(b: AdminBanner, direction: "up" | "down") {
    const ordered = [...banners].sort((x, y) => x.displayOrder - y.displayOrder);
    const idx = ordered.findIndex((x) => x.id === b.id);
    const swapIdx = direction === "up" ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= ordered.length) return;

    const other = ordered[swapIdx];
    try {
      await Promise.all([
        adminApiFetch(`/api/admin/banners/${b.id}`, {
          method: "PUT",
          body: JSON.stringify(bannerUpdatePayload(b, { displayOrder: other.displayOrder })),
        }),
        adminApiFetch(`/api/admin/banners/${other.id}`, {
          method: "PUT",
          body: JSON.stringify(bannerUpdatePayload(other, { displayOrder: b.displayOrder })),
        }),
      ]);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao reordenar.");
    }
  }

  const sorted = [...banners].sort((a, b) => a.displayOrder - b.displayOrder);
  const activeCount = sorted.filter((b) => b.active).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="sticky top-[88px] z-10 rounded-[28px] border border-[var(--color-border)] bg-[color:var(--color-surface-overlay)]/95 px-6 py-5 backdrop-blur-xl">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-danger)]">
              Marketing
            </p>
            <div className="mt-1 flex items-center gap-3">
              <BannerIcon className="h-6 w-6 text-[var(--color-danger)]" />
              <h1 className="font-[family-name:var(--font-sora)] text-3xl font-semibold">
                Banners da página inicial
              </h1>
            </div>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
              {activeCount} activos · {sorted.length} total
            </p>
          </div>
          <button type="button" onClick={() => openForm(null)} className="admin-button-danger">
            + Novo banner
          </button>
        </div>
      </section>

      {error && (
        <div className="rounded-[24px] border border-[rgba(232,67,26,0.18)] bg-[rgba(232,67,26,0.08)] px-5 py-4 text-sm text-[var(--color-danger)]">
          {error}
        </div>
      )}
      {success && !session && (
        <div className="rounded-[24px] border border-[rgba(22,101,52,0.14)] bg-[rgba(22,163,74,0.08)] px-5 py-4 text-sm text-[#166534]">
          {success}
        </div>
      )}

      {session ? (
        <BannerForm
          key={session.key}
          initial={session.initial}
          editing={session.editing}
          activeCount={activeCount}
          saving={saving}
          serverError={formError}
          onSubmit={(payload) => void save(payload)}
          onCancel={() => {
            setSession(null);
            setFormError("");
          }}
        />
      ) : null}

      {/* Banner list */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-[24px] bg-[var(--color-background-secondary)]" />
          ))}
        </div>
      ) : sorted.length === 0 ? (
        <div className="admin-card flex flex-col items-center justify-center py-16 text-center">
          <BannerIcon className="mb-3 h-10 w-10 text-[var(--color-text-tertiary)]" />
          <p className="font-semibold text-[var(--color-text-primary)]">Sem banners</p>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Cria o primeiro banner para personalizar a página inicial.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {sorted.map((b, idx) => {
            const isArt = normalizeDisplayMode(b.displayMode) === "FULL_ART";
            return (
              <div
                key={b.id}
                className="admin-card flex flex-col gap-4 p-4 md:flex-row md:items-center"
                style={{ opacity: b.active ? 1 : 0.6 }}
                data-testid={`banner-row-${b.id}`}
              >
                {/* Thumbnail */}
                <div
                  className="shrink-0 overflow-hidden rounded-[16px] bg-[#080b14]"
                  style={{ width: 120, height: 72 }}
                >
                  {b.imageUrl ? (
                    <img
                      src={b.imageUrl}
                      alt={b.title}
                      className={`h-full w-full ${isArt ? "object-contain" : "object-cover"}`}
                      onError={(e) => { e.currentTarget.style.display = "none"; }}
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center">
                      <BannerIcon className="h-6 w-6 text-[var(--color-text-tertiary)]" />
                    </div>
                  )}
                </div>

                {/* Info */}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-[var(--color-background-secondary)] px-2 py-0.5 text-xs font-semibold text-[var(--color-text-secondary)]">
                      #{b.displayOrder}
                    </span>
                    <p className="font-[family-name:var(--font-sora)] font-semibold text-[var(--color-text-primary)]">
                      {b.title}
                    </p>
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                        b.active
                          ? "bg-[#EAF3DE] text-[#173404]"
                          : "bg-[var(--color-background-secondary)] text-[var(--color-text-secondary)]"
                      }`}
                    >
                      {b.active ? "Activo" : "Inactivo"}
                    </span>
                    <span className="inline-flex rounded-full border border-[var(--color-border)] px-2 py-0.5 text-xs font-semibold text-[var(--color-text-secondary)]">
                      {isArt ? "Arte completa" : "Conteúdo editável"}
                    </span>
                  </div>
                  {!isArt && b.subtitle ? (
                    <p className="mt-1 truncate text-sm text-[var(--color-text-secondary)]">{b.subtitle}</p>
                  ) : null}
                  <div className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Imagens por dispositivo">
                    {BANNER_DEVICES.map((device) => {
                      const has = Boolean(bannerImageUrlFor(b, device));
                      return (
                        <span
                          key={device}
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            has ? "bg-[rgba(22,163,74,0.1)] text-[#166534]" : "bg-[var(--color-background-secondary)] text-[var(--color-text-tertiary)]"
                          }`}
                          title={has ? "Imagem própria" : "Usa a imagem de outro dispositivo"}
                        >
                          {has ? "✓" : "—"} {BANNER_DEVICE_LABELS[device]}
                        </span>
                      );
                    })}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => void moveOrder(b, "up")}
                    className="rounded-xl p-2 text-[var(--color-text-secondary)] transition hover:bg-[var(--color-background-secondary)] disabled:opacity-30"
                    title="Mover para cima"
                    aria-label="Mover para cima"
                  >
                    <ChevronUpIcon className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === sorted.length - 1}
                    onClick={() => void moveOrder(b, "down")}
                    className="rounded-xl p-2 text-[var(--color-text-secondary)] transition hover:bg-[var(--color-background-secondary)] disabled:opacity-30"
                    title="Mover para baixo"
                    aria-label="Mover para baixo"
                  >
                    <ChevronDownIcon className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void toggleActive(b)}
                    className="rounded-xl p-2 text-[var(--color-text-secondary)] transition hover:bg-[var(--color-background-secondary)]"
                    title={b.active ? "Desactivar" : "Activar"}
                    aria-label={b.active ? "Desactivar" : "Activar"}
                  >
                    {b.active ? <EyeIcon className="h-4 w-4" /> : <EyeOffIcon className="h-4 w-4" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => openForm(b)}
                    className="admin-button-muted py-1.5 px-3 text-xs"
                  >
                    Editar
                  </button>

                  <button
                    type="button"
                    onClick={() => void deleteBanner(b)}
                    disabled={deletingId === b.id}
                    className="rounded-xl p-2 text-[var(--color-danger)] transition hover:bg-[rgba(232,67,26,0.08)] disabled:opacity-50"
                    title="Eliminar"
                    aria-label="Eliminar"
                  >
                    <TrashIcon className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
