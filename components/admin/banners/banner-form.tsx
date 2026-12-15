"use client";

import { useState } from "react";
import { adminApiFetch } from "@/lib/admin/api-client";
import * as bannerRules from "@/lib/admin/banner-presentation";
import {
  BANNER_DEVICES,
  resolveBannerImage,
  type BannerDevice,
  type BannerDisplayMode,
  type BannerImageFit,
  type BannerImagePosition,
} from "@/lib/admin/banner-presentation";
import {
  BANNER_IMAGE_FIELD,
  bannerCtaWarning,
  bannerImageFileError,
  formToPayload,
  validateBannerForm,
  type AdminBanner,
  type BannerFormErrors,
  type BannerFormState,
} from "@/lib/admin/banner-form";
import { BannerHeroPreview } from "./banner-hero-preview";
import { BannerImageSlot } from "./banner-image-slot";

// .admin-input traz um padding vertical grande que, numa caixa de 44 px, corta o texto dos <select>.
const selectClass = "admin-input w-full !py-0 leading-normal";
const labelClass = "mb-1.5 block text-xs font-semibold text-[var(--color-text-secondary)]";
const errorClass = "mt-1 text-xs text-[var(--color-danger)]";

const MODES: Array<{ value: BannerDisplayMode; title: string; description: string }> = [
  {
    value: "CONTENT",
    title: "Conteúdo editável",
    description: "Imagem de fundo com título, subtítulo e botão escritos aqui. A loja escurece a imagem para o texto se ler.",
  },
  {
    value: "FULL_ART",
    title: "Arte completa",
    description: "A imagem do designer já tem todos os textos e elementos. A loja mostra-a sem textos, gradientes nem botões por cima.",
  },
];

const FIT_OPTIONS: Array<{ value: BannerImageFit; label: string }> = [
  { value: "AUTO", label: "Automático (recomendado)" },
  { value: "COVER", label: "Preencher a área (pode recortar)" },
  { value: "CONTAIN", label: "Mostrar a imagem inteira (pode ter margens)" },
];

const POSITION_OPTIONS: Array<{ value: BannerImagePosition; label: string }> = [
  { value: "CENTER", label: "Centro" },
  { value: "TOP", label: "Topo" },
  { value: "BOTTOM", label: "Fundo" },
  { value: "LEFT", label: "Esquerda" },
  { value: "RIGHT", label: "Direita" },
];

export function BannerForm({
  initial,
  editing,
  activeCount,
  saving,
  serverError,
  onSubmit,
  onCancel,
}: {
  initial: BannerFormState;
  editing: AdminBanner | null;
  /** Nº de banners activos (para os indicadores do carrossel na pré-visualização). */
  activeCount: number;
  saving: boolean;
  serverError: string;
  onSubmit: (payload: ReturnType<typeof formToPayload>) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<BannerFormState>(initial);
  const [errors, setErrors] = useState<BannerFormErrors>({});
  const [uploading, setUploading] = useState<Partial<Record<BannerDevice, boolean>>>({});
  const [uploadErrors, setUploadErrors] = useState<Partial<Record<BannerDevice, string>>>({});
  const [storageImages, setStorageImages] = useState<string[] | null>(null);
  const [loadingStorage, setLoadingStorage] = useState(false);

  const isArt = form.displayMode === "FULL_ART";
  const resolved = Object.fromEntries(BANNER_DEVICES.map((device) => [device, resolveBannerImage(form, device)])) as Record<
    BannerDevice,
    ReturnType<typeof resolveBannerImage>
  >;
  const anyCrop = BANNER_DEVICES.some((device) => resolved[device]?.fit === "cover");
  const ctaWarning = bannerCtaWarning(form);
  const isUploading = BANNER_DEVICES.some((device) => uploading[device]);

  function update<K extends keyof BannerFormState>(key: K, value: BannerFormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => (key in current ? { ...current, [key]: undefined } : current));
  }

  async function loadStorageImages() {
    if (storageImages !== null || loadingStorage) return;
    setLoadingStorage(true);
    try {
      const data = await adminApiFetch<string[]>("/api/admin/banners/storage-images");
      setStorageImages(data ?? []);
    } catch {
      setStorageImages([]);
    } finally {
      setLoadingStorage(false);
    }
  }

  async function uploadImage(device: BannerDevice, file: File) {
    const fileError = bannerImageFileError(file);
    if (fileError) {
      setUploadErrors((current) => ({ ...current, [device]: fileError }));
      return;
    }
    setUploading((current) => ({ ...current, [device]: true }));
    setUploadErrors((current) => ({ ...current, [device]: undefined }));
    try {
      const body = new FormData();
      body.append("file", file);
      const data = await adminApiFetch<{ url?: string }>("/api/admin/banners", { method: "POST", body });
      if (!data?.url) throw new Error("O servidor não devolveu o endereço da imagem.");
      update(BANNER_IMAGE_FIELD[device], data.url);
      const uploadedUrl = data.url;
      setStorageImages((current) => (current && !current.includes(uploadedUrl) ? [uploadedUrl, ...current] : current));
    } catch (err) {
      setUploadErrors((current) => ({ ...current, [device]: err instanceof Error ? err.message : "Erro ao carregar imagem." }));
    } finally {
      setUploading((current) => ({ ...current, [device]: false }));
    }
  }

  function submit() {
    const found = validateBannerForm(form, bannerRules, editing);
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    onSubmit(formToPayload(form));
  }

  return (
    <section className="admin-card p-6" aria-labelledby="banner-form-title">
      <h2 id="banner-form-title" className="mb-5 font-[family-name:var(--font-sora)] text-xl font-semibold">
        {editing ? "Editar banner" : "Novo banner"}
      </h2>

      {serverError ? (
        <div className="mb-4 rounded-[20px] border border-[rgba(232,67,26,0.18)] bg-[rgba(232,67,26,0.08)] px-4 py-3 text-sm text-[var(--color-danger)]">
          {serverError}
        </div>
      ) : null}

      {/* 1. Modo */}
      <fieldset className="mb-6">
        <legend className={labelClass}>Modo de apresentação</legend>
        <div className="grid gap-3 md:grid-cols-2" role="radiogroup" aria-label="Modo de apresentação">
          {MODES.map((mode) => {
            const selected = form.displayMode === mode.value;
            return (
              <button
                key={mode.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => update("displayMode", mode.value)}
                className="rounded-[20px] border-2 p-4 text-left transition"
                style={{
                  borderColor: selected ? "var(--color-danger)" : "var(--color-border)",
                  background: selected ? "rgba(232,67,26,0.06)" : "transparent",
                }}
              >
                <span className="flex items-center gap-2 text-sm font-semibold text-[var(--color-text-primary)]">
                  <span
                    className="inline-block h-4 w-4 rounded-full border-2"
                    style={{
                      borderColor: selected ? "var(--color-danger)" : "var(--color-border-strong)",
                      boxShadow: selected ? "inset 0 0 0 3px white" : undefined,
                      background: selected ? "var(--color-danger)" : "transparent",
                    }}
                  />
                  {mode.title}
                </span>
                <span className="mt-1 block text-xs text-[var(--color-text-secondary)]">{mode.description}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* 2. Textos e link */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2">
          <label htmlFor="banner-title" className={labelClass}>
            {isArt ? "Nome do banner / texto alternativo *" : "Título *"}
          </label>
          <input
            id="banner-title"
            className="admin-input w-full"
            placeholder={isArt ? "Ex: Black Friday — até 50% em electrónica" : "Ex: Compra no mundo, recebe em Moçambique"}
            value={form.title}
            onChange={(event) => update("title", event.target.value)}
            aria-invalid={Boolean(errors.title)}
          />
          {isArt ? (
            <p className="mt-1 text-[11px] text-[var(--color-text-tertiary)]">
              Não aparece sobre a arte. Identifica o banner no painel e é lido por leitores de ecrã e motores de busca.
            </p>
          ) : null}
          {errors.title ? <p className={errorClass}>{errors.title}</p> : null}
        </div>

        {!isArt ? (
          <div className="md:col-span-2">
            <label htmlFor="banner-subtitle" className={labelClass}>Subtítulo</label>
            <input
              id="banner-subtitle"
              className="admin-input w-full"
              placeholder="Ex: Amazon, Shein, Temu — tratamos de tudo"
              value={form.subtitle}
              onChange={(event) => update("subtitle", event.target.value)}
            />
          </div>
        ) : null}

        {!isArt ? (
          <div>
            <label htmlFor="banner-cta-text" className={labelClass}>Texto do botão (opcional)</label>
            <input
              id="banner-cta-text"
              className="admin-input w-full"
              placeholder="Ex: Ver ofertas"
              value={form.ctaText}
              onChange={(event) => update("ctaText", event.target.value)}
              aria-invalid={Boolean(errors.ctaText)}
            />
            {errors.ctaText ? <p className={errorClass}>{errors.ctaText}</p> : null}
          </div>
        ) : null}

        <div className={isArt ? "md:col-span-2" : undefined}>
          <label htmlFor="banner-cta-url" className={labelClass}>
            {isArt ? "Link da arte (opcional)" : "Link do botão (opcional)"}
          </label>
          <input
            id="banner-cta-url"
            className="admin-input w-full"
            placeholder="Ex: /store ou https://…"
            value={form.ctaUrl}
            onChange={(event) => update("ctaUrl", event.target.value)}
            aria-invalid={Boolean(errors.ctaUrl)}
          />
          <p className="mt-1 text-[11px] text-[var(--color-text-tertiary)]">
            {isArt
              ? "Com link, toda a imagem fica clicável na loja. Sem link, a arte é só informativa."
              : "Com texto e link, o botão substitui «Ver produtos». «Comprar do estrangeiro» mantém-se."}
          </p>
          {errors.ctaUrl ? <p className={errorClass}>{errors.ctaUrl}</p> : null}
          {ctaWarning && !errors.ctaUrl ? <p className="mt-1 text-xs text-[#8A4B00]">⚠ {ctaWarning}</p> : null}
        </div>
      </div>

      {/* 3. Imagens por dispositivo */}
      <div className="mt-6">
        <p className={labelClass}>Imagens por dispositivo</p>
        <p className="mb-3 text-[11px] text-[var(--color-text-tertiary)]">
          Só a Desktop é obrigatória. Sem imagem própria, cada dispositivo usa outra pela ordem: Mobile → Tablet → Desktop; Tablet → Desktop → Mobile.
          {isArt ? " Em arte completa, uma imagem emprestada de outro dispositivo é mostrada inteira, nunca cortada." : ""}
        </p>
        <div className="grid gap-3 lg:grid-cols-3">
          {BANNER_DEVICES.map((device) => {
            const field = BANNER_IMAGE_FIELD[device];
            return (
              <BannerImageSlot
                key={device}
                device={device}
                value={form[field]}
                required={device === "desktop"}
                resolved={resolved[device]}
                uploading={Boolean(uploading[device])}
                error={uploadErrors[device] ?? errors[field]}
                storageImages={storageImages ?? []}
                loadingStorage={loadingStorage || storageImages === null}
                onRequestStorage={() => void loadStorageImages()}
                onFile={(file) => void uploadImage(device, file)}
                onChange={(url) => {
                  update(field, url);
                  setUploadErrors((current) => ({ ...current, [device]: undefined }));
                }}
              />
            );
          })}
        </div>
      </div>

      {/* 4. Ajuste e posição */}
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="banner-fit" className={labelClass}>Ajuste da imagem</label>
          <select
            id="banner-fit"
            className={selectClass}
            value={form.imageFit}
            onChange={(event) => update("imageFit", event.target.value as BannerImageFit)}
          >
            {FIT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
          <p className="mt-1 text-[11px] text-[var(--color-text-tertiary)]">
            {isArt
              ? "Automático mostra sempre a arte inteira (sem cortes)."
              : "Automático preenche a área; o texto fica legível pela sobreposição escura."}
          </p>
          {isArt && form.imageFit === "COVER" ? (
            <p className="mt-1 text-xs text-[#8A4B00]">⚠ Em arte completa, «Preencher» pode cortar textos, preços ou logótipos.</p>
          ) : null}
        </div>

        {anyCrop ? (
          <div>
            <label htmlFor="banner-position" className={labelClass}>Parte da imagem a manter visível</label>
            <select
              id="banner-position"
              className={selectClass}
              value={form.imagePosition}
              onChange={(event) => update("imagePosition", event.target.value as BannerImagePosition)}
            >
              {POSITION_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-[var(--color-text-tertiary)]">Usado quando a imagem é recortada para preencher.</p>
          </div>
        ) : null}
      </div>

      {/* 5. Ordem e estado */}
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="banner-order" className={labelClass}>Ordem de exibição</label>
          <input
            id="banner-order"
            type="number"
            min={1}
            className="admin-input w-full"
            value={form.displayOrder}
            onChange={(event) => update("displayOrder", Number(event.target.value))}
            aria-invalid={Boolean(errors.displayOrder)}
          />
          {errors.displayOrder ? <p className={errorClass}>{errors.displayOrder}</p> : null}
        </div>
        <div className="flex items-end pb-1">
          <button
            type="button"
            role="switch"
            aria-checked={form.active}
            onClick={() => update("active", !form.active)}
            className="flex items-center gap-3"
          >
            <span className="relative h-6 w-11 rounded-full transition-colors" style={{ background: form.active ? "#E8431A" : "#6B7280" }}>
              <span
                className="absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-transform"
                style={{ left: form.active ? "calc(100% - 20px)" : "4px" }}
              />
            </span>
            <span className="text-sm font-medium text-[var(--color-text-primary)]">{form.active ? "Activo" : "Inactivo"}</span>
          </button>
        </div>
      </div>

      {/* 6. Pré-visualização */}
      <div className="mt-8">
        <p className="font-[family-name:var(--font-sora)] text-base font-semibold text-[var(--color-text-primary)]">
          Pré-visualização na loja
        </p>
        <p className="mb-4 text-[11px] text-[var(--color-text-tertiary)]">
          Simulação com as mesmas regras de imagem, ajuste e botões que a página inicial usa. Os tipos de letra podem diferir ligeiramente.
        </p>
        <div className="space-y-5">
          <BannerHeroPreview banner={form} device="desktop" dotCount={Math.max(activeCount, 1)} />
          <div className="grid items-start gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <BannerHeroPreview banner={form} device="tablet" dotCount={Math.max(activeCount, 1)} />
            <div className="mx-auto w-full max-w-[280px]">
              <BannerHeroPreview banner={form} device="mobile" dotCount={Math.max(activeCount, 1)} />
            </div>
          </div>
        </div>
      </div>

      <div className="mt-6 flex gap-3">
        <button type="button" onClick={submit} disabled={saving || isUploading} className="admin-button-danger">
          {saving ? "A guardar..." : editing ? "Guardar alterações" : "Criar banner"}
        </button>
        <button type="button" onClick={onCancel} className="admin-button-muted">
          Cancelar
        </button>
      </div>
    </section>
  );
}
