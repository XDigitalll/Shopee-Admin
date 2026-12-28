import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as rules from "../lib/admin/banner-presentation.ts";
import {
  BANNER_MAX_IMAGE_SIZE_BYTES,
  bannerCtaWarning,
  bannerImageFileError,
  bannerToForm,
  bannerUpdatePayload,
  emptyBannerForm,
  formToPayload,
  validateBannerForm,
} from "../lib/admin/banner-form.ts";

const adminRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backendRoot = path.resolve(adminRoot, "../Xdigital/src/main/java/xdigital/shopee");
// Fins de linha normalizados: com core.autocrlf=true, um checkout em Windows tem CRLF.
const read = (root, relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8").replace(/\r\n/g, "\n");

const D = "https://cdn.example.com/d.jpg";
const T = "https://cdn.example.com/t.jpg";
const M = "https://cdn.example.com/m.jpg";

/** Banner como os 7 existentes chegam do backend antes/depois da E1 (sem campos novos). */
const legacyBanner = {
  id: 5,
  title: "Compra em qualquer site do mundo",
  subtitle: null,
  imageUrl: "https://images.unsplash.com/photo-1557821552-17105176677c?w=1400&q=80",
  ctaText: null,
  ctaUrl: null,
  displayOrder: 5,
  active: true,
};

// ============================================================================
// Fallback de imagens por dispositivo
// ============================================================================

describe("banner fallback by device", () => {
  const cases = [
    // [desktop, tablet, mobile] → [fonte usada em desktop, tablet, mobile]
    [[D, T, M], ["desktop", "tablet", "mobile"]],
    [[D, "", ""], ["desktop", "desktop", "desktop"]],
    [[D, T, ""], ["desktop", "tablet", "tablet"]],
    [[D, "", M], ["desktop", "desktop", "mobile"]],
    [["", T, M], ["tablet", "tablet", "mobile"]],
    [["", "", M], ["mobile", "mobile", "mobile"]],
    [["", T, ""], ["tablet", "tablet", "tablet"]],
  ];

  for (const [[imageUrl, tabletImageUrl, mobileImageUrl], expected] of cases) {
    it(`desktop=${Boolean(imageUrl)} tablet=${Boolean(tabletImageUrl)} mobile=${Boolean(mobileImageUrl)} → ${expected.join("/")}`, () => {
      const banner = { imageUrl, tabletImageUrl, mobileImageUrl };
      rules.BANNER_DEVICES.forEach((device, index) => {
        const resolved = rules.resolveBannerImage(banner, device);
        assert.equal(resolved.source, expected[index], device);
        assert.equal(resolved.isOwnImage, expected[index] === device, device);
      });
    });
  }

  it("mobile uses the mobile image when it exists, never the desktop one", () => {
    const resolved = rules.resolveBannerImage({ imageUrl: D, mobileImageUrl: M }, "mobile");
    assert.equal(resolved.url, M);
  });

  it("without any image there is nothing to show", () => {
    assert.equal(rules.resolveBannerImage({ imageUrl: "  " }, "desktop"), null);
  });

  it("legacy banners (no new fields) show the desktop image everywhere, cropped as before", () => {
    for (const device of rules.BANNER_DEVICES) {
      const resolved = rules.resolveBannerImage(legacyBanner, device);
      assert.equal(resolved.url, legacyBanner.imageUrl);
      assert.equal(resolved.fit, "cover");
      assert.equal(resolved.objectPosition, "center 25%", "mesmo enquadramento que a loja usava");
      assert.equal(resolved.showBackdrop, false);
    }
  });
});

describe("banner fit and position", () => {
  it("FULL_ART + AUTO never crops: contain with backdrop on every device", () => {
    for (const banner of [
      { displayMode: "FULL_ART", imageUrl: D },
      { displayMode: "FULL_ART", imageUrl: D, tabletImageUrl: T, mobileImageUrl: M },
    ]) {
      for (const device of rules.BANNER_DEVICES) {
        const resolved = rules.resolveBannerImage(banner, device);
        assert.equal(resolved.fit, "contain");
        assert.equal(resolved.showBackdrop, true);
        assert.equal(resolved.objectPosition, "center");
      }
    }
  });

  it("explicit COVER / CONTAIN apply to both modes", () => {
    assert.equal(rules.resolveBannerImage({ imageUrl: D, imageFit: "CONTAIN" }, "mobile").fit, "contain");
    assert.equal(rules.resolveBannerImage({ displayMode: "FULL_ART", imageUrl: D, imageFit: "COVER" }, "mobile").fit, "cover");
  });

  it("positions map to CSS object-position", () => {
    assert.equal(rules.bannerObjectPosition("CONTENT", "TOP"), "center top");
    assert.equal(rules.bannerObjectPosition("CONTENT", "BOTTOM"), "center bottom");
    assert.equal(rules.bannerObjectPosition("FULL_ART", "LEFT"), "left center");
    assert.equal(rules.bannerObjectPosition("FULL_ART", "RIGHT"), "right center");
  });

  it("unknown or lowercase values from the API are normalised safely", () => {
    assert.equal(rules.normalizeDisplayMode("full_art"), "FULL_ART");
    assert.equal(rules.normalizeDisplayMode("weird"), "CONTENT");
    assert.equal(rules.normalizeImageFit(undefined), "AUTO");
    assert.equal(rules.normalizeImagePosition("middle"), "CENTER");
  });
});

// ============================================================================
// Molduras da pré-visualização (= dimensões do hero na loja)
// ============================================================================

describe("preview frames", () => {
  it("the hero keeps the same (current store) height in both modes: no jump between slides", () => {
    assert.deepEqual(rules.bannerFrameSize("desktop"), { width: 1440, height: 525 });
    assert.deepEqual(rules.bannerFrameSize("tablet"), { width: 834, height: 487 });
    assert.deepEqual(rules.bannerFrameSize("mobile"), { width: 390, height: 640 });
  });

  it("desktop and tablet frames match the recommended art ratio (full art without margins)", () => {
    for (const device of ["desktop", "tablet"]) {
      const frame = rules.bannerFrameSize(device);
      const recommended = rules.BANNER_RECOMMENDED_SIZES[device];
      assert.ok(Math.abs(frame.width / frame.height - recommended.width / recommended.height) < 0.01, device);
    }
  });

  it("preview uses the single frame size for both modes", () => {
    const preview = read(adminRoot, "components/admin/banners/banner-hero-preview.tsx");
    assert.match(preview, /const frame = bannerFrameSize\(device\);/);
  });

  it("media queries match the store breakpoints (767 / 1023 px)", () => {
    assert.equal(rules.BANNER_MEDIA.mobile, "(max-width: 767px)");
    assert.equal(rules.BANNER_MEDIA.tablet, "(min-width: 768px) and (max-width: 1023px)");
    const css = fs.readFileSync(path.resolve(adminRoot, "../shopee-client/app/globals.css"), "utf8");
    assert.match(css, /@media \(max-width: 767px\)/);
    assert.match(css, /@media \(max-width: 1023px\)/);
  });
});

// ============================================================================
// Links e botões
// ============================================================================

describe("banner links and buttons", () => {
  // Mesmos casos que BannerServiceTest (backend), para as regras não divergirem.
  const unsafe = ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<script>", "//evil.example.com",
    "/\\evil.example.com", "http://shopeemz.co.mz", "ftp://x.com/a", "store", "/store page", "https://", ""];
  const safe = ["/store", "/store?categoria=moda#top", "https://wa.me/258840000000"];

  for (const link of unsafe) it(`rejects ${JSON.stringify(link)}`, () => assert.equal(rules.isSafeBannerLink(link), false));
  for (const link of safe) it(`accepts ${link}`, () => assert.equal(rules.isSafeBannerLink(link), true));

  it("CONTENT without custom CTA keeps the store's current buttons", () => {
    const actions = rules.resolveHeroActions(legacyBanner);
    assert.deepEqual(actions.map((a) => [a.label, a.mobileLabel, a.href]), [
      ["Ver produtos", "Produtos", null],
      ["Comprar do estrangeiro", "Encomendar do estrangeiro", null],
    ]);
  });

  it("custom CTA (text + safe link) replaces «Ver produtos»; «Comprar do estrangeiro» stays", () => {
    const actions = rules.resolveHeroActions({ ctaText: " Ver ofertas ", ctaUrl: "/store?promo=1" });
    assert.deepEqual(actions.map((a) => [a.label, a.href, a.isCustom]), [
      ["Ver ofertas", "/store?promo=1", true],
      ["Comprar do estrangeiro", null, false],
    ]);
  });

  it("text without link, link without text, or an unsafe legacy link keep the default button", () => {
    for (const banner of [{ ctaText: "Ver" }, { ctaUrl: "/store" }, { ctaText: "Ver", ctaUrl: "javascript:alert(1)" }, { ctaText: "Ver", ctaUrl: "store" }]) {
      assert.equal(rules.resolveHeroActions(banner)[0].label, "Ver produtos");
    }
  });

  it("FULL_ART has no buttons and the whole art links to ctaUrl when safe", () => {
    const art = { displayMode: "FULL_ART", imageUrl: D, ctaText: "ignored", ctaUrl: "/store" };
    assert.deepEqual(rules.resolveHeroActions(art), []);
    assert.equal(rules.bannerArtLink(art), "/store");
    assert.equal(rules.bannerArtLink({ ...art, ctaUrl: "" }), null);
    assert.equal(rules.bannerArtLink({ ...art, ctaUrl: "javascript:alert(1)" }), null);
    assert.equal(rules.bannerArtLink({ ...art, displayMode: "CONTENT" }), null);
  });
});

describe("image ratio warnings", () => {
  it("flags images whose ratio does not match the device", () => {
    assert.equal(rules.bannerRatioMismatch("desktop", 1920, 700), false);
    assert.equal(rules.bannerRatioMismatch("mobile", 900, 1200), false);
    assert.equal(rules.bannerRatioMismatch("mobile", 1920, 700), true);
    assert.equal(rules.bannerRatioMismatch("tablet", 1920, 700), true);
  });

  it("flags low resolution images", () => {
    assert.equal(rules.bannerBelowRecommended("desktop", 1920, 700), false);
    assert.equal(rules.bannerBelowRecommended("desktop", 800, 292), true);
  });
});

// ============================================================================
// Formulário
// ============================================================================

describe("banner form", () => {
  it("opens a legacy banner as CONTENT with empty strings (no uncontrolled inputs)", () => {
    const form = bannerToForm(legacyBanner, rules);
    assert.equal(form.displayMode, "CONTENT");
    assert.equal(form.imageFit, "AUTO");
    assert.equal(form.imagePosition, "CENTER");
    assert.equal(form.subtitle, "");
    assert.equal(form.ctaText, "");
    assert.equal(form.ctaUrl, "");
    assert.equal(form.tabletImageUrl, "");
    assert.equal(form.mobileImageUrl, "");
    assert.equal(form.imageUrl, legacyBanner.imageUrl);
  });

  it("creates in both modes with all responsive fields in the payload", () => {
    for (const displayMode of ["CONTENT", "FULL_ART"]) {
      const payload = formToPayload({ ...emptyBannerForm(3), title: " X ", displayMode, imageUrl: D, mobileImageUrl: M });
      assert.equal(payload.displayMode, displayMode);
      assert.equal(payload.title, "X");
      assert.equal(payload.imageUrl, D);
      assert.equal(payload.mobileImageUrl, M);
      assert.equal(payload.tabletImageUrl, "", "\"\" remove no backend; nunca undefined");
      assert.equal(payload.displayOrder, 3);
      assert.deepEqual(Object.keys(payload).sort(), [
        "active", "ctaText", "ctaUrl", "displayMode", "displayOrder", "imageFit", "imagePosition", "imageUrl",
        "mobileImageUrl", "subtitle", "tabletImageUrl", "title",
      ]);
    }
  });

  it("removing an image in the form sends \"\" so the backend removes it", () => {
    const form = bannerToForm({ ...legacyBanner, mobileImageUrl: M }, rules);
    const payload = formToPayload({ ...form, mobileImageUrl: "" });
    assert.equal(payload.mobileImageUrl, "");
  });

  it("toggle/reorder keep every field the backend returned (responsive included)", () => {
    const stored = { ...legacyBanner, tabletImageUrl: T, mobileImageUrl: M, displayMode: "FULL_ART", imageFit: "CONTAIN", imagePosition: "TOP" };
    const toggled = bannerUpdatePayload(stored, { active: false });
    assert.equal(toggled.active, false);
    for (const key of ["tabletImageUrl", "mobileImageUrl", "displayMode", "imageFit", "imagePosition", "title", "imageUrl", "displayOrder"]) {
      assert.equal(toggled[key], stored[key], key);
    }
    assert.equal(bannerUpdatePayload(stored, { displayOrder: 1 }).displayOrder, 1);
  });

  it("requires title (alt text in FULL_ART) and the desktop image", () => {
    const errors = validateBannerForm({ ...emptyBannerForm(), displayMode: "FULL_ART" }, rules);
    assert.match(errors.title, /texto alternativo/);
    assert.match(errors.imageUrl, /Desktop é obrigatória/);
    assert.match(validateBannerForm(emptyBannerForm(), rules).title, /título é obrigatório/);
  });

  it("accepts a complete banner in each mode", () => {
    const base = { ...emptyBannerForm(), title: "Promo", imageUrl: D, tabletImageUrl: T, mobileImageUrl: M, ctaText: "Ver", ctaUrl: "/store" };
    assert.deepEqual(validateBannerForm(base, rules), {});
    assert.deepEqual(validateBannerForm({ ...base, displayMode: "FULL_ART" }, rules), {});
  });

  it("rejects unsafe links and invalid image addresses", () => {
    const base = { ...emptyBannerForm(), title: "Promo", imageUrl: D };
    assert.ok(validateBannerForm({ ...base, ctaUrl: "javascript:alert(1)" }, rules).ctaUrl);
    assert.ok(validateBannerForm({ ...base, mobileImageUrl: "banner.jpg" }, rules).mobileImageUrl);
    assert.ok(validateBannerForm({ ...base, tabletImageUrl: "data:image/png;base64,AA" }, rules).tabletImageUrl);
    assert.ok(validateBannerForm({ ...base, displayOrder: 0 }, rules).displayOrder);
  });

  it("does not block editing a legacy banner whose stored values predate the rules", () => {
    const old = { ...legacyBanner, imageUrl: "uploads/legacy.jpg", ctaUrl: "store" };
    assert.deepEqual(validateBannerForm(bannerToForm(old, rules), rules, old), {});
  });

  it("warns when only one of CTA text / link is filled in CONTENT mode", () => {
    const base = { ...emptyBannerForm(), title: "x", imageUrl: D };
    assert.match(bannerCtaWarning({ ...base, ctaText: "Ver" }), /Sem link/);
    assert.match(bannerCtaWarning({ ...base, ctaUrl: "/store" }), /Sem texto/);
    assert.equal(bannerCtaWarning({ ...base, ctaText: "Ver", ctaUrl: "/store" }), null);
    assert.equal(bannerCtaWarning({ ...base, displayMode: "FULL_ART", ctaUrl: "/store" }), null);
  });

  it("validates files: JPG/PNG/WebP up to the upload limit", () => {
    assert.equal(bannerImageFileError({ name: "a.jpg", type: "image/jpeg", size: 1000 }), null);
    assert.equal(bannerImageFileError({ name: "a.webp", type: "image/webp", size: BANNER_MAX_IMAGE_SIZE_BYTES }), null);
    assert.equal(bannerImageFileError({ name: "a.PNG", type: "image/png", size: 10 }), null);
    assert.match(bannerImageFileError({ name: "a.gif", type: "image/gif", size: 10 }), /Formato/);
    assert.match(bannerImageFileError({ name: "a.jpg", type: "application/pdf", size: 10 }), /Formato/);
    assert.match(bannerImageFileError({ name: "a.jpg", type: "image/jpeg", size: BANNER_MAX_IMAGE_SIZE_BYTES + 1 }), /excede 4 MB/);
    assert.match(bannerImageFileError({ name: "a.jpg", type: "image/jpeg", size: 0 }), /vazio/);
  });
});

// ============================================================================
// UI e contrato (leitura do código, como os restantes testes do painel)
// ============================================================================

describe("banner admin UI wiring", () => {
  const page = read(adminRoot, "app/admin/(protected)/banners/page.tsx");
  const form = read(adminRoot, "components/admin/banners/banner-form.tsx");
  const slot = read(adminRoot, "components/admin/banners/banner-image-slot.tsx");
  const preview = read(adminRoot, "components/admin/banners/banner-hero-preview.tsx");

  it("page keeps ordering, activation, deletion and uses the new form", () => {
    assert.match(page, /moveOrder\(b, "up"\)/);
    assert.match(page, /moveOrder\(b, "down"\)/);
    assert.match(page, /toggleActive\(b\)/);
    assert.match(page, /method: "DELETE"/);
    assert.match(page, /<BannerForm/);
    assert.match(page, /bannerUpdatePayload\(b, \{ active: !b\.active \}\)/);
  });

  it("form has mode selector, three independent slots and three device previews", () => {
    assert.match(form, /role="radiogroup"/);
    assert.match(form, /"CONTENT"[\s\S]*"FULL_ART"/);
    assert.match(form, /BANNER_DEVICES\.map\(\(device\) => \{[\s\S]*<BannerImageSlot/);
    for (const device of ["desktop", "tablet", "mobile"]) {
      assert.match(form, new RegExp(`<BannerHeroPreview banner=\\{form\\} device="${device}"`));
    }
  });

  it("subtitle and button text only exist in CONTENT mode", () => {
    assert.match(form, /\{!isArt \? \(\s*<div className="md:col-span-2">\s*<label htmlFor="banner-subtitle"/);
    assert.match(form, /\{!isArt \? \(\s*<div>\s*<label htmlFor="banner-cta-text"/);
  });

  it("position control only appears when some device crops the image", () => {
    assert.match(form, /const anyCrop = BANNER_DEVICES\.some\(\(device\) => resolved\[device\]\?\.fit === "cover"\)/);
    assert.match(form, /\{anyCrop \? \(/);
  });

  it("slots allow replacing and removing (desktop cannot be removed) and show the full image", () => {
    assert.match(slot, /\{value \? "Substituir" : "Carregar"\}/);
    assert.match(slot, /value && !required \?[\s\S]*Remover/);
    assert.match(slot, /object-contain/);
    assert.match(slot, /até \{IMAGE_UPLOAD_MAX_MB\} MB/);
    assert.doesNotMatch(page + form + slot, /5 MB/);
  });

  it("preview draws no overlay, texts or buttons over FULL_ART", () => {
    assert.match(preview, /\{!isArt \? \(\s*<>\s*<div className="absolute inset-0" style=\{\{ background: OVERLAY\[device\] \}\}/);
    assert.match(preview, /\{isArt \? \(\s*artLink \?/);
    // título/subtítulo/botões só no ramo CONTENT (depois do ": (" do ternário isArt)
    const contentBranch = preview.slice(preview.indexOf("{isArt ? (\n              artLink"));
    assert.ok(contentBranch.indexOf("<h1") > contentBranch.indexOf(") : ("));
  });

  it("uploads still go through the existing BFF → /admin/banners/upload-image", () => {
    const route = read(adminRoot, "app/api/admin/banners/route.ts");
    assert.match(route, /multipart\/form-data/);
    assert.match(route, /\/admin\/banners\/upload-image/);
    assert.match(form, /adminApiFetch<\{ url\?: string \}>\("\/api\/admin\/banners", \{ method: "POST", body \}\)/);
  });
});

describe("contract with the backend (E1)", () => {
  const dto = read(backendRoot, "dto/BannerDTO.java");
  const service = read(backendRoot, "Service/BannerService.java");

  it("every field the panel sends exists in BannerDTO", () => {
    const payload = formToPayload({ ...emptyBannerForm(), title: "x", imageUrl: D });
    for (const key of Object.keys(payload)) {
      assert.match(dto, new RegExp(`private (String|int|boolean) ${key};`), key);
    }
  });

  it("enum values used by the panel exist in the backend enums", () => {
    const enums = {
      BannerDisplayMode: ["CONTENT", "FULL_ART"],
      BannerImageFit: ["AUTO", "COVER", "CONTAIN"],
      BannerImagePosition: ["CENTER", "TOP", "BOTTOM", "LEFT", "RIGHT"],
    };
    for (const [name, values] of Object.entries(enums)) {
      const source = read(backendRoot, `Model/Enum/${name}.java`);
      for (const value of values) assert.match(source, new RegExp(`\\b${value}\\b`), `${name}.${value}`);
    }
  });

  it("backend keeps the same link rule (\"/\" or https) and the null-keeps / \"\"-removes rule", () => {
    assert.match(service, /static void validateLinkUrl/);
    assert.match(service, /!scheme\.equals\("https"\)/);
    assert.match(service, /if \(dto\.getTabletImageUrl\(\) != null\)/);
    assert.match(service, /if \(dto\.getMobileImageUrl\(\) != null\)/);
  });
});
