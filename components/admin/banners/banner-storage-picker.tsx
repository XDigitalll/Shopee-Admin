"use client";

/* eslint-disable @next/next/no-img-element -- miniaturas de imagens já guardadas no Supabase. */

export function BannerStoragePicker({
  images,
  loading,
  selectedUrl,
  onSelect,
  onClose,
}: {
  images: string[];
  loading: boolean;
  selectedUrl: string;
  onSelect: (url: string) => void;
  onClose: () => void;
}) {
  return (
    <div className="mt-3 rounded-[20px] border border-[var(--color-border)] bg-[var(--color-background-secondary)] p-4">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-xs font-semibold text-[var(--color-text-primary)]">Imagens no storage</p>
        <button
          type="button"
          onClick={onClose}
          className="text-xs text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]"
        >
          Fechar
        </button>
      </div>
      {loading ? (
        <p className="py-4 text-center text-xs text-[var(--color-text-secondary)]">A carregar…</p>
      ) : images.length === 0 ? (
        <p className="py-4 text-center text-xs text-[var(--color-text-secondary)]">Nenhuma imagem encontrada no storage.</p>
      ) : (
        <div className="grid max-h-64 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
          {images.map((url) => (
            <button
              key={url}
              type="button"
              onClick={() => onSelect(url)}
              className="overflow-hidden rounded-[12px] border-2 bg-[#080b14] transition hover:border-[var(--color-danger)]"
              style={{ borderColor: selectedUrl === url ? "var(--color-danger)" : "transparent", height: 64 }}
            >
              <img
                src={url}
                alt=""
                className="h-full w-full object-contain"
                onError={(event) => { event.currentTarget.style.display = "none"; }}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
