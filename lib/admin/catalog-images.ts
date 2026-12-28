// Regras das fotografias do catálogo por encomenda.
// A ideia é uma só: a primeira fotografia é a capa (a que o cliente vê na loja).
import type { CatalogImage, CatalogProduct } from "@/lib/admin/catalog-types";
import { IMAGE_UPLOAD_MAX_BYTES, IMAGE_UPLOAD_MAX_MB } from "./image-upload.mjs";

export const CATALOG_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const CATALOG_IMAGE_MAX_BYTES = IMAGE_UPLOAD_MAX_BYTES;

export const LAST_PUBLISHED_IMAGE_MESSAGE =
  "Um produto publicado precisa de pelo menos uma fotografia. Adiciona outra antes de remover esta, ou guarda o produto como rascunho.";

/**
 * Ordem em que o cliente vê as fotografias (a mesma do backend), sem repetidas.
 * Uma versão antiga do backend devolvia cada fotografia uma vez por especificação do produto.
 */
export function orderedImages(images?: CatalogImage[] | null): CatalogImage[] {
  const unique = new Map<number, CatalogImage>();
  for (const image of images || []) if (!unique.has(image.id)) unique.set(image.id, image);
  return [...unique.values()].sort((a, b) => a.displayOrder - b.displayOrder || a.id - b.id);
}

/** Fotografia de capa: a marcada como principal; sem marca, a primeira. */
export function coverImage(images?: CatalogImage[] | null): CatalogImage | null {
  const ordered = orderedImages(images);
  return ordered.find((image) => image.primaryImage) || ordered[0] || null;
}

export function productCoverUrl(product: Pick<CatalogProduct, "images">): string {
  const cover = coverImage(product.images);
  return cover ? cover.thumbnailUrl || cover.originalUrl : "";
}

/** Troca um item com o vizinho (direction -1 = para a esquerda). Devolve a mesma lista se não der. */
export function moveItem<T>(items: T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return items;
  const next = [...items];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** Leva o item da posição `from` para a posição `to` (arrastar), mantendo a ordem dos restantes. */
export function moveTo<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= items.length || to < 0 || to >= items.length) return items;
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** Põe o item na primeira posição (passa a ser a capa), mantendo a ordem dos restantes. */
export function moveToFront<T>(items: T[], index: number): T[] {
  if (index <= 0 || index >= items.length) return items;
  return [items[index], ...items.slice(0, index), ...items.slice(index + 1)];
}

/**
 * Pode remover-se esta fotografia já guardada?
 * Um produto publicado não pode ficar sem nenhuma fotografia (o backend aplica a mesma regra).
 */
export function imageRemovalBlockReason(options: { published: boolean; savedCount: number }): string | null {
  if (options.published && options.savedCount <= 1) return LAST_PUBLISHED_IMAGE_MESSAGE;
  return null;
}

/** Separa os ficheiros aceites dos recusados, com uma mensagem para os recusados. */
export function splitImageFiles(files: File[]): { accepted: File[]; message: string } {
  const accepted = files.filter((file) => CATALOG_IMAGE_TYPES.includes(file.type) && file.size <= CATALOG_IMAGE_MAX_BYTES);
  const rejected = files.length - accepted.length;
  return {
    accepted,
    message: rejected
      ? `${rejected} fotografia${rejected === 1 ? "" : "s"} ignorada${rejected === 1 ? "" : "s"}. Usa JPG, PNG ou WEBP com até ${IMAGE_UPLOAD_MAX_MB} MB.`
      : "",
  };
}

export function photoCountLabel(count: number): string {
  if (count === 0) return "Sem fotografias";
  return `${count} fotografia${count === 1 ? "" : "s"}`;
}
