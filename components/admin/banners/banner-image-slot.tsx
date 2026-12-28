"use client";

/* eslint-disable @next/next/no-img-element -- pré-visualização de imagens do Supabase/URLs externas. */

import { useId, useRef, useState } from "react";
import {
  BANNER_DEVICE_LABELS,
  BANNER_RECOMMENDED_SIZES,
  bannerBelowRecommended,
  bannerRatioMismatch,
  type BannerDevice,
  type ResolvedBannerImage,
} from "@/lib/admin/banner-presentation";
import { BANNER_ACCEPTED_IMAGE_TYPES } from "@/lib/admin/banner-form";
import { IMAGE_UPLOAD_MAX_MB } from "@/lib/admin/image-upload.mjs";
import { BannerStoragePicker } from "./banner-storage-picker";

type NaturalSize = { url: string; width: number; height: number };

export function BannerImageSlot({
  device,
  value,
  required,
  resolved,
  uploading,
  error,
  storageImages,
  loadingStorage,
  onRequestStorage,
  onFile,
  onChange,
}: {
  device: BannerDevice;
  value: string;
  required: boolean;
  /** Imagem que a loja vai usar neste dispositivo (própria ou por fallback). */
  resolved: ResolvedBannerImage | null;
  uploading: boolean;
  error?: string;
  storageImages: string[];
  loadingStorage: boolean;
  onRequestStorage: () => void;
  onFile: (file: File) => void;
  onChange: (url: string) => void;
}) {
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [showUrl, setShowUrl] = useState(false);
  const [natural, setNatural] = useState<NaturalSize | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const recommended = BANNER_RECOMMENDED_SIZES[device];
  const label = BANNER_DEVICE_LABELS[device];
  const size = natural && natural.url === value ? natural : null;
  const failed = Boolean(value) && failedUrl === value;
  const mismatch = size ? bannerRatioMismatch(device, size.width, size.height) : false;
  const small = size ? bannerBelowRecommended(device, size.width, size.height) : false;

  return (
    <div className="flex flex-col rounded-[20px] border border-[var(--color-border)] p-3" data-testid={`banner-slot-${device}`}>
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-[var(--color-text-primary)]">{label}</p>
          <p className="text-[11px] text-[var(--color-text-tertiary)]">
            Recomendado {recommended.width} × {recommended.height}
          </p>
        </div>
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
            required
              ? "bg-[rgba(232,67,26,0.1)] text-[var(--color-danger)]"
              : "bg-[var(--color-background-secondary)] text-[var(--color-text-secondary)]"
          }`}
        >
          {required ? "Obrigatória" : "Opcional"}
        </span>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept={BANNER_ACCEPTED_IMAGE_TYPES.join(",")}
        className="hidden"
        aria-label={`Carregar imagem ${label}`}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
          event.target.value = "";
        }}
      />

      <button
        type="button"
        className="relative flex w-full items-center justify-center overflow-hidden rounded-[14px] border-2 border-dashed bg-[#080b14] transition hover:border-[var(--color-danger)]"
        style={{
          aspectRatio: `${recommended.width} / ${recommended.height}`,
          maxHeight: device === "mobile" ? 220 : undefined,
          borderColor: error ? "var(--color-danger)" : value ? "transparent" : "var(--color-border-strong)",
        }}
        onClick={() => fileInputRef.current?.click()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const file = event.dataTransfer.files[0];
          if (file) onFile(file);
        }}
        disabled={uploading}
      >
        {uploading ? (
          <span className="text-xs text-white/80">A carregar imagem…</span>
        ) : value && !failed ? (
          // object-contain: o administrador vê a imagem inteira, tal como foi carregada.
          <img
            src={value}
            alt={`Imagem ${label}`}
            className="h-full w-full object-contain"
            onLoad={(event) => setNatural({ url: value, width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
            onError={() => setFailedUrl(value)}
          />
        ) : value && failed ? (
          <span className="px-3 text-center text-xs text-white/80">Não foi possível mostrar esta imagem. Verifique o endereço.</span>
        ) : (
          <span className="flex flex-col items-center gap-1 px-3 text-center">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-6 w-6 text-white/70">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            <span className="text-xs font-semibold text-white/90">Clica ou arrasta</span>
            <span className="text-[10px] text-white/60">JPG, PNG ou WebP · até {IMAGE_UPLOAD_MAX_MB} MB</span>
          </span>
        )}
      </button>

      {/* Estado / avisos */}
      <div className="mt-2 min-h-[18px] space-y-1 text-[11px]">
        {size ? (
          <p className="text-[var(--color-text-secondary)]">
            {size.width} × {size.height} px
          </p>
        ) : null}
        {!value && resolved ? (
          <p className="text-[var(--color-text-secondary)]">
            Sem imagem própria: a loja usa a imagem {BANNER_DEVICE_LABELS[resolved.source]}
            {resolved.fit === "contain" ? " inteira, com margens." : " recortada para preencher."}
          </p>
        ) : null}
        {mismatch ? (
          <p className="text-[#8A4B00]">
            ⚠ Proporção diferente da recomendada ({recommended.width} × {recommended.height}).
          </p>
        ) : null}
        {small ? (
          <p className="text-[#8A4B00]">⚠ Resolução abaixo do recomendado: pode ficar pouco nítida.</p>
        ) : null}
        {error ? <p className="text-[var(--color-danger)]">{error}</p> : null}
      </div>

      {/* Acções */}
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="text-xs font-semibold text-[var(--color-danger)] hover:underline disabled:opacity-50"
        >
          {value ? "Substituir" : "Carregar"}
        </button>
        <button
          type="button"
          onClick={() => {
            setShowPicker((open) => !open);
            onRequestStorage();
          }}
          className="text-xs font-semibold text-[var(--color-text-secondary)] hover:text-[var(--color-danger)] hover:underline"
        >
          Do storage
        </button>
        <button
          type="button"
          onClick={() => setShowUrl((open) => !open)}
          className="text-xs font-semibold text-[var(--color-text-secondary)] hover:text-[var(--color-danger)] hover:underline"
        >
          URL
        </button>
        {value && !required ? (
          <button
            type="button"
            onClick={() => onChange("")}
            className="text-xs font-semibold text-[var(--color-text-secondary)] hover:text-[var(--color-danger)] hover:underline"
          >
            Remover
          </button>
        ) : null}
      </div>

      {showUrl ? (
        <div className="mt-2">
          <label htmlFor={inputId} className="sr-only">Endereço da imagem {label}</label>
          <input
            id={inputId}
            className="admin-input w-full py-1.5 text-xs"
            placeholder="https://…"
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        </div>
      ) : null}

      {showPicker ? (
        <BannerStoragePicker
          images={storageImages}
          loading={loadingStorage}
          selectedUrl={value}
          onSelect={(url) => {
            onChange(url);
            setShowPicker(false);
          }}
          onClose={() => setShowPicker(false)}
        />
      ) : null}
    </div>
  );
}
