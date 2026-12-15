/**
 * Formulário de banners do painel: tipos, conversão de/para o backend e validação no cliente.
 * Lógica pura (sem React) para poder ser testada directamente em Node.
 *
 * Contrato do backend (BannerService, E1):
 * - imageUrl = imagem Desktop, obrigatória.
 * - tabletImageUrl / mobileImageUrl: num PUT, null mantém, "" remove. O painel envia SEMPRE o valor actual
 *   ("" quando vazio), para que remover uma imagem no formulário a remova de facto.
 * - displayMode, imageFit, imagePosition em maiúsculas.
 * - ctaUrl: "/..." ou https://. Em FULL_ART é o link da arte inteira.
 */
import type {
  BannerDevice,
  BannerDisplayMode,
  BannerImageFit,
  BannerImagePosition,
} from "./banner-presentation.ts";
import type * as BannerPresentation from "./banner-presentation.ts";

/**
 * Regras partilhadas com a loja (lib/admin/banner-presentation.ts), recebidas como parâmetro: este projecto não
 * permite imports relativos com extensão .ts em runtime, e assim há uma única fonte de verdade.
 * Uso: `import * as bannerRules from "@/lib/admin/banner-presentation"`.
 */
export type BannerRules = Pick<
  typeof BannerPresentation,
  "isSafeBannerLink" | "normalizeDisplayMode" | "normalizeImageFit" | "normalizeImagePosition"
>;

export type AdminBanner = {
  id: number;
  title: string;
  subtitle: string | null;
  imageUrl: string;
  tabletImageUrl?: string | null;
  mobileImageUrl?: string | null;
  displayMode?: string | null;
  imageFit?: string | null;
  imagePosition?: string | null;
  ctaText: string | null;
  ctaUrl: string | null;
  displayOrder: number;
  active: boolean;
  createdAt?: string | null;
};

export type BannerFormState = {
  title: string;
  subtitle: string;
  displayMode: BannerDisplayMode;
  imageUrl: string;
  tabletImageUrl: string;
  mobileImageUrl: string;
  imageFit: BannerImageFit;
  imagePosition: BannerImagePosition;
  ctaText: string;
  ctaUrl: string;
  displayOrder: number;
  active: boolean;
};

export type BannerPayload = {
  title: string;
  subtitle: string;
  displayMode: BannerDisplayMode;
  imageUrl: string;
  tabletImageUrl: string;
  mobileImageUrl: string;
  imageFit: BannerImageFit;
  imagePosition: BannerImagePosition;
  ctaText: string;
  ctaUrl: string;
  displayOrder: number;
  active: boolean;
};

export const BANNER_ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const BANNER_ACCEPTED_IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"] as const;
/** Igual a app.upload.max-size-bytes / spring.servlet.multipart.max-file-size no backend. */
export const BANNER_MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024;

export const BANNER_IMAGE_FIELD: Record<BannerDevice, "imageUrl" | "tabletImageUrl" | "mobileImageUrl"> = {
  desktop: "imageUrl",
  tablet: "tabletImageUrl",
  mobile: "mobileImageUrl",
};

export function emptyBannerForm(displayOrder = 1): BannerFormState {
  return {
    title: "",
    subtitle: "",
    displayMode: "CONTENT",
    imageUrl: "",
    tabletImageUrl: "",
    mobileImageUrl: "",
    imageFit: "AUTO",
    imagePosition: "CENTER",
    ctaText: "",
    ctaUrl: "",
    displayOrder,
    active: true,
  };
}

/** Banner vindo do backend (pode ser anterior à E1, sem campos novos) → estado do formulário. */
export function bannerToForm(banner: AdminBanner, rules: BannerRules): BannerFormState {
  return {
    title: banner.title ?? "",
    subtitle: banner.subtitle ?? "",
    displayMode: rules.normalizeDisplayMode(banner.displayMode),
    imageUrl: banner.imageUrl ?? "",
    tabletImageUrl: banner.tabletImageUrl ?? "",
    mobileImageUrl: banner.mobileImageUrl ?? "",
    imageFit: rules.normalizeImageFit(banner.imageFit),
    imagePosition: rules.normalizeImagePosition(banner.imagePosition),
    ctaText: banner.ctaText ?? "",
    ctaUrl: banner.ctaUrl ?? "",
    displayOrder: banner.displayOrder,
    active: banner.active,
  };
}

export function formToPayload(form: BannerFormState): BannerPayload {
  return {
    title: form.title.trim(),
    subtitle: form.subtitle.trim(),
    displayMode: form.displayMode,
    imageUrl: form.imageUrl.trim(),
    tabletImageUrl: form.tabletImageUrl.trim(),
    mobileImageUrl: form.mobileImageUrl.trim(),
    imageFit: form.imageFit,
    imagePosition: form.imagePosition,
    ctaText: form.ctaText.trim(),
    ctaUrl: form.ctaUrl.trim(),
    displayOrder: form.displayOrder,
    active: form.active,
  };
}

/**
 * Pedido para activar/desactivar ou reordenar a partir da lista: parte do banner tal como veio do backend,
 * preservando todos os campos (incluindo os responsivos) e só altera o que é pedido.
 */
export function bannerUpdatePayload(banner: AdminBanner, changes: Partial<Pick<AdminBanner, "active" | "displayOrder">>) {
  return { ...banner, ...changes };
}

export type BannerFormErrors = Partial<Record<"title" | "imageUrl" | "tabletImageUrl" | "mobileImageUrl" | "ctaUrl" | "ctaText" | "displayOrder", string>>;

function isImageUrl(value: string) {
  if (value.startsWith("/") && !value.startsWith("//")) return !/\s/.test(value);
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname.length > 0;
  } catch {
    return false;
  }
}

/**
 * Validação no cliente (o backend volta a validar). `original` é o banner em edição: tal como no backend,
 * URLs iguais às já guardadas não são revalidadas, para não bloquear a edição de banners antigos.
 */
export function validateBannerForm(
  form: BannerFormState,
  rules: BannerRules,
  original?: AdminBanner | null,
): BannerFormErrors {
  const errors: BannerFormErrors = {};
  const isArt = form.displayMode === "FULL_ART";
  const title = form.title.trim();

  if (!title) {
    errors.title = isArt ? "Indique o nome do banner (usado como texto alternativo)." : "O título é obrigatório.";
  } else if (title.length > 255) {
    errors.title = "Máximo 255 caracteres.";
  }

  const images: Array<["imageUrl" | "tabletImageUrl" | "mobileImageUrl", string]> = [
    ["imageUrl", "Desktop"],
    ["tabletImageUrl", "Tablet"],
    ["mobileImageUrl", "Mobile"],
  ];
  for (const [field, label] of images) {
    const value = form[field].trim();
    const stored = (original?.[field] ?? "").trim();
    if (!value) {
      if (field === "imageUrl") errors.imageUrl = "A imagem Desktop é obrigatória (é a base para os outros dispositivos).";
      continue;
    }
    if (value.length > 1000) errors[field] = `Endereço da imagem ${label} demasiado longo.`;
    else if (value !== stored && !isImageUrl(value)) errors[field] = `Endereço da imagem ${label} inválido. Use https://…`;
  }

  const ctaUrl = form.ctaUrl.trim();
  const storedCta = (original?.ctaUrl ?? "").trim();
  if (ctaUrl && ctaUrl !== storedCta && !rules.isSafeBannerLink(ctaUrl)) {
    errors.ctaUrl = "O link deve começar por / (página da loja) ou https://.";
  }
  if (!isArt && form.ctaText.trim().length > 255) {
    errors.ctaText = "Máximo 255 caracteres.";
  }
  if (!Number.isFinite(form.displayOrder) || form.displayOrder < 1) {
    errors.displayOrder = "A ordem deve ser 1 ou superior.";
  }
  return errors;
}

/** Aviso (não bloqueia): em CONTENT o botão só aparece na loja com texto E link. */
export function bannerCtaWarning(form: BannerFormState): string | null {
  if (form.displayMode !== "CONTENT") return null;
  const hasText = form.ctaText.trim().length > 0;
  const hasLink = form.ctaUrl.trim().length > 0;
  if (hasText && !hasLink) return "Sem link, a loja mantém o botão «Ver produtos» e ignora o texto personalizado.";
  if (!hasText && hasLink) return "Sem texto, a loja mantém o botão «Ver produtos» e ignora o link.";
  return null;
}

export function bannerImageFileError(file: { name: string; type: string; size: number }): string | null {
  const extension = `.${file.name.split(".").pop()?.toLowerCase() || ""}`;
  const typeOk = (BANNER_ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type);
  const extensionOk = (BANNER_ACCEPTED_IMAGE_EXTENSIONS as readonly string[]).includes(extension);
  if (!typeOk || !extensionOk) return "Formato inválido. Envie JPG, PNG ou WebP.";
  if (file.size > BANNER_MAX_IMAGE_SIZE_BYTES) return "A imagem excede 10 MB.";
  if (file.size === 0) return "O ficheiro está vazio.";
  return null;
}
