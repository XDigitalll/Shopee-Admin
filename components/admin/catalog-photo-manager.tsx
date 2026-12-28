"use client";

// Fotografias de um produto do catálogo por encomenda: arrastar para ordenar, a primeira é a capa.
// - Produto ainda por criar: as fotografias ficam em espera e são enviadas quando se guarda.
// - Produto já guardado: adicionar, remover, ordenar e escolher a capa gravam logo no servidor.
import { Dispatch, KeyboardEvent, PointerEvent, SetStateAction, useRef, useState } from "react";

import { adminApiFetch, getApiErrorMessage } from "@/lib/admin/api-client";
import type { CatalogImage, CatalogProduct } from "@/lib/admin/catalog-types";
import { imageRemovalBlockReason, moveTo, orderedImages, photoCountLabel, splitImageFiles } from "@/lib/admin/catalog-images";
import { IMAGE_UPLOAD_MAX_MB } from "@/lib/admin/image-upload.mjs";

export type ImageDraft = { id: string; file: File; previewUrl: string; status: "ready" | "uploading" | "error"; error?: string };
type Notice = { tone: "success" | "error"; message: string } | null;
type Tile = {
  key: string;
  src: string;
  alt: string;
  image?: CatalogImage;
  draft?: ImageDraft;
  sortable: boolean;
};

export function newImageDrafts(files: File[]): ImageDraft[] {
  return files.map((file, index) => ({
    id: `${file.name}-${file.lastModified}-${index}-${crypto.randomUUID()}`,
    file,
    previewUrl: URL.createObjectURL(file),
    status: "ready" as const,
  }));
}

/** Reordena as fotografias no ecrã já (a primeira passa a capa), antes de o servidor responder. */
function withNewOrder(images: CatalogImage[], ids: number[]): CatalogImage[] {
  const byId = new Map(images.map((image) => [image.id, image]));
  return ids.map((id, index) => ({ ...byId.get(id)!, displayOrder: index, primaryImage: index === 0 }));
}

const iconButton = "inline-flex h-7 w-7 items-center justify-center rounded-full bg-slate-950/85 text-slate-100 shadow ring-1 ring-white/15 transition hover:bg-[#E8431A] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8066] disabled:cursor-not-allowed disabled:opacity-40";

function StarIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4" fill="currentColor"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9L12 3.5z" /></svg>;
}
function EyeIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
}
function TrashIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" /></svg>;
}
function GripIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4" fill="currentColor"><circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" /><circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" /></svg>;
}

export function CatalogPhotoManager({
  productId,
  published,
  images,
  drafts,
  onDraftsChange,
  onImagesChange,
}: {
  productId?: number;
  published: boolean;
  images: CatalogImage[];
  drafts: ImageDraft[];
  onDraftsChange: Dispatch<SetStateAction<ImageDraft[]>>;
  onImagesChange: (images: CatalogImage[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [fileDragging, setFileDragging] = useState(false);
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const dragRef = useRef<{ from: number; over: number } | null>(null);
  const pointerRef = useRef<{ index: number; x: number; y: number; active: boolean } | null>(null);

  const live = Boolean(productId);
  const saved = orderedImages(images);
  const uploading = drafts.some((draft) => draft.status === "uploading");
  const locked = busy || uploading;

  // Em edição só as fotografias guardadas se ordenam; em criação, as que estão em espera.
  const sortableTiles: Tile[] = live
    ? saved.map((image, index) => ({ key: `img-${image.id}`, src: image.thumbnailUrl || image.originalUrl, alt: image.altText || `Fotografia ${index + 1}`, image, sortable: true }))
    : drafts.map((draft) => ({ key: draft.id, src: draft.previewUrl, alt: draft.file.name, draft, sortable: true }));
  const pendingTiles: Tile[] = live
    ? drafts.map((draft) => ({ key: draft.id, src: draft.previewUrl, alt: draft.file.name, draft, sortable: false }))
    : [];
  const shown = drag ? moveTo(sortableTiles, drag.from, drag.over) : sortableTiles;
  const total = sortableTiles.length + pendingTiles.length;

  function setDragState(next: { from: number; over: number } | null) {
    dragRef.current = next;
    setDrag(next);
  }

  // ---------- servidor ----------
  async function uploadNow(list: ImageDraft[]) {
    if (!productId || !list.length) return;
    let failed = 0;
    for (const draft of list) {
      onDraftsChange((current) => current.map((item) => item.id === draft.id ? { ...item, status: "uploading", error: undefined } : item));
      try {
        const body = new FormData();
        body.append("files", draft.file);
        const product = await adminApiFetch<CatalogProduct>(`/api/admin/catalog/products/${productId}/images`, { method: "POST", body });
        onImagesChange(product?.images || []);
        onDraftsChange((current) => current.filter((item) => item.id !== draft.id));
        URL.revokeObjectURL(draft.previewUrl);
      } catch (error) {
        failed += 1;
        const message = getApiErrorMessage(error) || "Não foi possível enviar esta fotografia.";
        onDraftsChange((current) => current.map((item) => item.id === draft.id ? { ...item, status: "error", error: message } : item));
      }
    }
    setNotice(failed
      ? { tone: "error", message: `${failed} fotografia${failed === 1 ? "" : "s"} não ${failed === 1 ? "foi enviada" : "foram enviadas"}. Usa "Tentar de novo" na fotografia.` }
      : { tone: "success", message: list.length === 1 ? "Fotografia adicionada." : `${list.length} fotografias adicionadas.` });
  }

  async function runOnServer(task: () => Promise<CatalogProduct | undefined>, success: string, rollback?: CatalogImage[]) {
    setBusy(true);
    setNotice(null);
    try {
      const product = await task();
      onImagesChange(product?.images || []);
      setNotice({ tone: "success", message: success });
    } catch (error) {
      if (rollback) onImagesChange(rollback);
      setNotice({ tone: "error", message: getApiErrorMessage(error) || "Não foi possível alterar as fotografias. Tenta novamente." });
    } finally {
      setBusy(false);
    }
  }

  // Grava uma nova ordem e garante que a primeira é a capa. O ecrã muda logo; se falhar, volta atrás.
  function saveOrder(ids: number[], success: string) {
    if (!productId) return;
    const before = saved;
    onImagesChange(withNewOrder(saved, ids));
    void runOnServer(async () => {
      let product = await adminApiFetch<CatalogProduct>(`/api/admin/catalog/products/${productId}/images/reorder`, {
        method: "PATCH",
        body: JSON.stringify({ imageIds: ids }),
      });
      const first = orderedImages(product?.images)[0];
      if (first && !first.primaryImage) {
        product = await adminApiFetch<CatalogProduct>(`/api/admin/catalog/products/${productId}/images/${first.id}/primary`, { method: "PATCH" });
      }
      return product;
    }, success, before);
  }

  // ---------- acções ----------
  function reorder(from: number, to: number, success = "Ordem actualizada.") {
    if (from === to || to < 0 || to >= sortableTiles.length) return;
    if (live) {
      saveOrder(moveTo(saved.map((image) => image.id), from, to), success);
    } else {
      onDraftsChange((current) => moveTo(current, from, to));
    }
  }

  function remove(tile: Tile) {
    if (tile.draft) {
      URL.revokeObjectURL(tile.draft.previewUrl);
      onDraftsChange((current) => current.filter((item) => item.id !== tile.draft!.id));
      return;
    }
    if (!productId || !tile.image) return;
    const blocked = imageRemovalBlockReason({ published, savedCount: saved.length });
    if (blocked) {
      setNotice({ tone: "error", message: blocked });
      return;
    }
    if (!window.confirm("Remover esta fotografia? Deixa de aparecer na loja imediatamente.")) return;
    const imageId = tile.image.id;
    void runOnServer(
      () => adminApiFetch<CatalogProduct>(`/api/admin/catalog/products/${productId}/images/${imageId}`, { method: "DELETE" }),
      "Fotografia removida.",
    );
  }

  function addFiles(fileList: FileList | null) {
    if (!fileList?.length || locked) return;
    const { accepted, message } = splitImageFiles(Array.from(fileList));
    setNotice(message ? { tone: "error", message } : null);
    if (!accepted.length) return;
    const next = newImageDrafts(accepted);
    onDraftsChange((current) => [...current, ...next]);
    if (live) void uploadNow(next);
  }

  // ---------- arrastar (rato em toda a fotografia; no telemóvel pela pega ⠿) ----------
  // Os movimentos seguem-se na janela: ao reordenar, o React mexe nas fotografias e perder-se-ia o ponteiro.
  function onPointerDown(event: PointerEvent<HTMLLIElement>, index: number) {
    if (locked || event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest("button:not([data-drag-handle]), a, input")) return;
    if (event.pointerType !== "mouse" && !target.closest("[data-drag-handle]")) return;
    if (event.pointerType === "mouse") event.preventDefault(); // evita seleccionar texto ao arrastar
    pointerRef.current = { index, x: event.clientX, y: event.clientY, active: false };
    const move = (moveEvent: globalThis.PointerEvent) => trackPointer(moveEvent.clientX, moveEvent.clientY);
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      finishDrag();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }

  function trackPointer(x: number, y: number) {
    const start = pointerRef.current;
    if (!start) return;
    if (!start.active) {
      if (Math.hypot(x - start.x, y - start.y) < 6) return;
      start.active = true;
      setDragState({ from: start.index, over: start.index });
    }
    const slot = document.elementFromPoint(x, y)?.closest("[data-photo-slot]");
    const over = slot ? Number(slot.getAttribute("data-photo-slot")) : NaN;
    const current = dragRef.current;
    if (current && !Number.isNaN(over) && over !== current.over) setDragState({ ...current, over });
  }

  function finishDrag() {
    const start = pointerRef.current;
    const current = dragRef.current;
    pointerRef.current = null;
    setDragState(null);
    if (start?.active && current && current.from !== current.over) {
      reorder(current.from, current.over, current.over === 0 ? "Nova capa definida." : "Ordem actualizada.");
    }
  }

  function onTileKeyDown(event: KeyboardEvent<HTMLLIElement>, index: number) {
    if (locked || event.target !== event.currentTarget) return;
    const target = event.key === "ArrowLeft" ? index - 1 : event.key === "ArrowRight" ? index + 1 : event.key === "Home" ? 0 : null;
    if (target === null) return;
    event.preventDefault();
    reorder(index, target, target === 0 ? "Nova capa definida." : "Ordem actualizada.");
  }

  function renderTile(tile: Tile, position: number, sortIndex: number | null) {
    const isCover = position === 0;
    const dragging = drag !== null && sortIndex === drag.over && tile.key === sortableTiles[drag.from]?.key;
    const draft = tile.draft;
    return (
      <li
        key={tile.key}
        data-photo-slot={sortIndex ?? undefined}
        tabIndex={tile.sortable ? 0 : undefined}
        aria-label={tile.sortable ? `Fotografia ${position + 1} de ${total}${isCover ? ", capa" : ""}. Arrasta, ou usa as setas do teclado, para mudar a posição.` : undefined}
        className={`group relative overflow-hidden rounded-2xl bg-slate-900 ring-1 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8066] ${isCover ? "col-span-2 row-span-2 ring-[#E8431A]/70" : "ring-white/10"} ${tile.sortable && !locked ? "cursor-grab active:cursor-grabbing" : ""} ${dragging ? "z-10 scale-[0.97] opacity-70 ring-2 ring-[#E8431A]" : ""} ${draft?.status === "error" ? "ring-red-600" : ""}`}
        onPointerDown={sortIndex !== null ? (event) => onPointerDown(event, sortIndex) : undefined}
        onKeyDown={sortIndex !== null ? (event) => onTileKeyDown(event, sortIndex) : undefined}
      >
        <div className="aspect-square">
          <img src={tile.src} alt={tile.alt} draggable={false} className={`h-full w-full select-none object-cover ${draft?.status === "uploading" ? "opacity-40" : ""}`} />
        </div>

        <span className={`pointer-events-none absolute left-1.5 top-1.5 rounded-full px-2 py-0.5 text-[11px] font-black ${isCover ? "bg-[#E8431A] text-white" : "bg-slate-950/80 text-slate-200"}`}>
          {isCover ? "Capa" : position + 1}
        </span>

        {/* Ícones nos cantos, para não se taparem nas fotografias pequenas:
            remover em cima à direita, pega em baixo à esquerda, capa e ver em baixo à direita. */}
        {draft?.status !== "uploading" ? (
          <button type="button" className={`${iconButton} absolute right-1.5 top-1.5 opacity-0 transition hover:bg-red-600 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100`} disabled={busy} title="Remover" aria-label={`Remover a fotografia ${position + 1}`} onClick={() => remove(tile)}><TrashIcon /></button>
        ) : null}

        <div className="absolute bottom-1.5 right-1.5 flex gap-1 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100">
          {tile.sortable && !isCover && sortIndex !== null ? (
            <button type="button" className={iconButton} disabled={locked} title="Tornar capa" aria-label={`Tornar a fotografia ${position + 1} a capa`} onClick={() => reorder(sortIndex, 0, "Nova capa definida.")}><StarIcon /></button>
          ) : null}
          {tile.image ? (
            <a href={tile.image.sourceUrl || tile.image.originalUrl} target="_blank" rel="noreferrer" className={`${iconButton} max-sm:hidden`} title="Ver em tamanho real" aria-label={`Ver a fotografia ${position + 1} em tamanho real`}><EyeIcon /></a>
          ) : null}
        </div>

        {tile.sortable && !locked ? (
          <button type="button" data-drag-handle className={`${iconButton} absolute bottom-1.5 left-1.5 cursor-grab touch-none opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100`} title="Arrastar" aria-hidden="true" tabIndex={-1}>
            <GripIcon />
          </button>
        ) : null}

        {draft?.status === "uploading" ? <span className="absolute inset-x-2 bottom-2 rounded-lg bg-slate-950/85 px-2 py-1 text-center text-xs font-bold text-slate-100">A enviar...</span> : null}
        {draft?.status === "error" ? (
          <div className="absolute inset-x-0 bottom-0 space-y-1 bg-red-950/90 p-2">
            <p className="line-clamp-2 text-[11px] font-semibold text-red-100">{draft.error}</p>
            {live ? <button type="button" className="rounded-lg bg-white/10 px-2 py-1 text-[11px] font-bold text-white hover:bg-white/20" disabled={busy} onClick={() => void uploadNow([draft])}>Tentar de novo</button> : null}
          </div>
        ) : null}
      </li>
    );
  }

  return (
    <div
      className="relative space-y-3"
      onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setFileDragging(true); } }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setFileDragging(false); }}
      onDrop={(event) => { if (event.dataTransfer.files.length) { event.preventDefault(); setFileDragging(false); addFiles(event.dataTransfer.files); } }}
    >
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm font-bold text-slate-200">
          {photoCountLabel(total)}
          {total > 1 ? <span className="font-normal text-slate-400"> · arrasta para mudar a ordem, a primeira é a capa</span> : null}
        </p>
        <p className="text-xs text-slate-500">
          {busy ? "A guardar..." : live ? "Guardado logo, sem carregar em Guardar." : "Enviadas quando guardares o produto."}
        </p>
      </div>

      <div aria-live="polite">
        {notice ? (
          <p className={`rounded-xl border px-3 py-2 text-sm font-semibold ${notice.tone === "error" ? "border-red-700/50 bg-red-950/40 text-red-200" : "border-emerald-700/50 bg-emerald-950/30 text-emerald-200"}`}>
            {notice.message}
          </p>
        ) : null}
      </div>

      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {shown.map((tile, index) => renderTile(tile, index, index))}
        {pendingTiles.map((tile, index) => renderTile(tile, sortableTiles.length + index, null))}
        <li className={total ? "" : "col-span-3 sm:col-span-4"}>
          <label className={`flex h-full cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-[#E8431A]/55 bg-[#E8431A]/5 px-3 text-center transition hover:bg-[#E8431A]/12 focus-within:ring-4 focus-within:ring-[#E8431A]/20 ${total ? "aspect-square" : "min-h-[180px] py-8"} ${locked ? "pointer-events-none opacity-60" : ""}`}>
            <span className="text-2xl font-black text-[#FF8066]" aria-hidden="true">+</span>
            <span className="mt-1 text-xs font-black text-slate-100 sm:text-sm">{total ? "Adicionar" : "Arrasta fotografias para aqui"}</span>
            <span className="mt-1 hidden text-[11px] leading-4 text-slate-400 sm:block">{total ? "ou arrasta ficheiros" : `ou clica para selecionar · JPG, PNG ou WEBP até ${IMAGE_UPLOAD_MAX_MB} MB`}</span>
            <input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={locked} onChange={(event) => { addFiles(event.target.files); event.currentTarget.value = ""; }} />
          </label>
        </li>
      </ul>

      {fileDragging ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-2xl border-2 border-dashed border-[#E8431A] bg-slate-950/80">
          <p className="text-base font-black text-white">Larga as fotografias para adicionar</p>
        </div>
      ) : null}
    </div>
  );
}
