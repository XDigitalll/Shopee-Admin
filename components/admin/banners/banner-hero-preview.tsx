"use client";

/* eslint-disable @next/next/no-img-element -- imagens do Supabase/URLs externas; a loja também usa <img>. */

import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  BANNER_DEVICE_LABELS,
  bannerArtLink,
  bannerFrameSize,
  normalizeDisplayMode,
  resolveBannerImage,
  resolveHeroActions,
  type BannerDevice,
  type BannerPresentationInput,
} from "@/lib/admin/banner-presentation";

/*
 * Simulação do hero da loja (shopee-client/app/page.tsx → HeroSection + app/globals.css .hero-banner-*).
 * A moldura é desenhada no tamanho real do ecrã simulado (bannerFrameSize) e reduzida com transform,
 * para que quebras de linha, recortes e margens sejam os mesmos que na loja.
 * Valores de cor/gradiente copiados do CSS da loja; manter em sincronia na E3.
 */

const RED = "#E8431A";

const OVERLAY: Record<BannerDevice, string> = {
  desktop:
    "linear-gradient(90deg, rgba(10, 5, 3, 0.78) 0%, rgba(10, 5, 3, 0.54) 50%, rgba(10, 5, 3, 0.2) 100%), linear-gradient(to top, rgba(0, 0, 0, 0.24), transparent 45%)",
  tablet:
    "linear-gradient(90deg, rgba(10, 5, 3, 0.82) 0%, rgba(10, 5, 3, 0.58) 58%, rgba(10, 5, 3, 0.28) 100%), linear-gradient(to top, rgba(0, 0, 0, 0.34), transparent 48%)",
  mobile:
    "radial-gradient(circle at 50% 30%, rgba(10, 5, 3, 0.12) 0%, rgba(10, 5, 3, 0.3) 56%, rgba(10, 5, 3, 0.5) 100%), linear-gradient(180deg, rgba(10, 5, 3, 0.42) 0%, rgba(10, 5, 3, 0.35) 45%, rgba(10, 5, 3, 0.5) 100%)",
};

const BOTTOM_SHADE: Record<BannerDevice, string> = {
  desktop: "linear-gradient(to top, rgba(0,0,0,0.45), transparent)",
  tablet: "linear-gradient(to top, rgba(0,0,0,0.45), transparent)",
  mobile: "linear-gradient(to top, rgba(0,0,0,0.32), transparent)",
};

const FAILED_BACKGROUND = "linear-gradient(135deg, #170d09 0%, #4a160b 42%, #1a2744 100%)";

type PreviewBanner = BannerPresentationInput & { title?: string | null; subtitle?: string | null };

function ArrowRight() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="12 5 19 12 12 19" />
    </svg>
  );
}

export function BannerHeroPreview({
  banner,
  device,
  dotCount = 3,
}: {
  banner: PreviewBanner;
  device: BannerDevice;
  dotCount?: number;
}) {
  const mode = normalizeDisplayMode(banner.displayMode);
  const frame = bannerFrameSize(device); // mesma altura nos dois modos (como o hero da loja)
  const image = resolveBannerImage(banner, device);
  const artLink = bannerArtLink(banner);
  const actions = resolveHeroActions(banner);
  const isArt = mode === "FULL_ART";
  const isMobile = device === "mobile";

  const containerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = image !== null && failedUrl === image.url;

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const update = () => setScale(element.clientWidth / frame.width);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [frame.width]);

  const imageStyle: CSSProperties | undefined = image
    ? { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: image.fit, objectPosition: image.objectPosition }
    : undefined;

  const titleSize = device === "desktop" ? "3rem" : device === "tablet" ? "2.25rem" : "1.8rem";

  return (
    <figure className="m-0">
      <figcaption className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-[var(--color-text-primary)]">
          {BANNER_DEVICE_LABELS[device]}
          <span className="ml-1.5 font-normal text-[var(--color-text-tertiary)]">
            ecrã {frame.width} px · banner {frame.width} × {frame.height}
          </span>
        </span>
        {image ? (
          image.isOwnImage ? (
            <span className="rounded-full bg-[#EAF3DE] px-2 py-0.5 font-semibold text-[#173404]">Imagem própria</span>
          ) : (
            <span className="rounded-full bg-[rgba(232,140,26,0.14)] px-2 py-0.5 font-semibold text-[#8A4B00]">
              A usar imagem {BANNER_DEVICE_LABELS[image.source]}
            </span>
          )
        ) : null}
      </figcaption>

      <div
        ref={containerRef}
        className="relative w-full overflow-hidden rounded-[14px] border border-[var(--color-border)] bg-[#080b14]"
        style={{ height: scale ? frame.height * scale : undefined, aspectRatio: scale ? undefined : `${frame.width} / ${frame.height}` }}
        data-testid={`banner-preview-${device}`}
      >
        {scale > 0 ? (
          <div
            className="absolute left-0 top-0 overflow-hidden"
            style={{ width: frame.width, height: frame.height, transform: `scale(${scale})`, transformOrigin: "top left" }}
          >
            {/* Fundo: imagem (com a própria arte desfocada por trás quando pode haver margens) */}
            <div className="absolute inset-0" style={{ background: "#080b14" }}>
              {!image ? (
                <div className="absolute inset-0 flex items-center justify-center text-sm text-white/60">Sem imagem</div>
              ) : failed ? (
                <div className="absolute inset-0" style={{ background: FAILED_BACKGROUND }} />
              ) : (
                <>
                  {image.showBackdrop ? (
                    <img
                      src={image.url}
                      alt=""
                      aria-hidden="true"
                      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", filter: "blur(24px) brightness(0.85)", transform: "scale(1.15)" }}
                    />
                  ) : null}
                  <img
                    src={image.url}
                    alt={banner.title ?? ""}
                    style={imageStyle}
                    onError={() => setFailedUrl(image.url)}
                  />
                </>
              )}
            </div>

            {/* CONTENT: sobreposição escura para leitura do texto. FULL_ART: nada sobre a arte. */}
            {!isArt ? (
              <>
                <div className="absolute inset-0" style={{ background: OVERLAY[device] }} />
                <div className="absolute bottom-0 left-0 right-0" style={{ height: isMobile ? 96 : 112, background: BOTTOM_SHADE[device] }} />
              </>
            ) : null}

            {isArt ? (
              artLink ? (
                <div className="absolute right-3 top-3 rounded-full bg-black/55 px-3 py-1 text-[13px] text-white" title={artLink}>
                  Clicável → {artLink.length > 40 ? `${artLink.slice(0, 40)}…` : artLink}
                </div>
              ) : null
            ) : (
              <div
                className="relative mx-auto flex h-full max-w-[1280px] flex-col"
                style={{
                  justifyContent: isMobile ? "flex-end" : "center",
                  padding: isMobile ? "0 16px 96px" : device === "desktop" ? "80px 24px" : "56px 24px",
                }}
              >
                <div
                  className="space-y-3 text-white"
                  style={{
                    width: isMobile ? "100%" : undefined,
                    maxWidth: isMobile ? "100%" : 672,
                    padding: isMobile ? "12px 16px" : 0,
                  }}
                >
                  <h1
                    className="m-0 font-black"
                    style={{
                      fontFamily: "'Sora', var(--font-sora), sans-serif",
                      fontSize: titleSize,
                      lineHeight: 1.08,
                      maxWidth: isMobile ? "13ch" : undefined,
                      height: isMobile ? 94 : undefined, // clamp(5.25rem, 15.5svh, 5.9rem) num ecrã de 844 px
                      overflow: isMobile ? "hidden" : undefined,
                      textShadow: "0 2px 32px rgba(0,0,0,0.5)",
                    }}
                  >
                    {banner.title?.trim() || "Título do banner"}
                  </h1>
                  {banner.subtitle?.trim() ? (
                    <p
                      className="m-0 opacity-90"
                      style={{
                        fontFamily: "'DM Sans', sans-serif",
                        fontSize: isMobile ? 14 : 16,
                        lineHeight: isMobile ? "24px" : "28px",
                        maxWidth: 512,
                        height: isMobile ? 48 : undefined,
                        overflow: isMobile ? "hidden" : undefined,
                      }}
                    >
                      {banner.subtitle}
                    </p>
                  ) : null}
                  <div className={`flex w-full gap-3 ${isMobile ? "flex-col gap-2.5" : "flex-row flex-wrap"}`}>
                    {actions.map((action, index) => (
                      <span
                        key={action.label}
                        className="flex min-h-12 items-center justify-center gap-2 rounded-2xl text-sm font-bold"
                        style={
                          index === 0
                            ? { background: "white", color: RED, padding: isMobile ? "12px" : "14px 24px" }
                            : { border: "2px solid rgba(255,255,255,0.4)", color: "white", padding: isMobile ? "12px" : "14px 24px", fontSize: isMobile ? 13 : 14 }
                        }
                      >
                        {isMobile ? action.mobileLabel : action.label}
                        <ArrowRight />
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Indicadores do carrossel (presentes nos dois modos) */}
            {dotCount > 1 ? (
              <div className="absolute left-1/2 flex -translate-x-1/2 gap-2" style={{ bottom: isMobile ? 16 : 24 }}>
                {Array.from({ length: dotCount }, (_, index) => (
                  <span
                    key={index}
                    className="block rounded-full"
                    style={{ width: index === 0 ? 28 : 8, height: 8, background: index === 0 ? "white" : "rgba(255,255,255,0.45)" }}
                  />
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </figure>
  );
}
