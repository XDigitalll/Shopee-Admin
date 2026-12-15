# ShopeeMz Admin — Mapa de arquitectura

> Mapa de navegação para o Claude Code. Não substitui o código: confirmar sempre nos ficheiros originais.
> Verificado contra o código em 2026-12-02 (branch `fix/unified-order-communication`, commit `c42be29`).
> Contratos com o backend: `../Xdigital/docs/ai-context/API-CONTRACTS.md`.

## 1. Responsabilidade

Painel interno da X Digital para operar a ShopeeMz: encomendas, cotações, pagamentos, entregas,
catálogo, clientes, finanças, cupões e gestão de administradores. Toda a lógica de negócio e as
permissões efectivas estão no backend (`Xdigital`); o admin agrega, formata e controla o acesso à UI.

## 2. Tecnologias (confirmadas em `package.json`)

- Next.js `16.2.4` (App Router), React `19.2.4`, TypeScript, Tailwind CSS.
- **Next.js 16 tem breaking changes** (ver `AGENTS.md`): o middleware chama-se `proxy.ts`.
- Testes: `node --test` sobre `.mjs` em `__tests__/`.

## 3. Estrutura

| Pasta / ficheiro | Conteúdo |
|---|---|
| `app/admin/(protected)/` | Páginas do painel (layout `app/admin/(protected)/layout.tsx`) |
| `app/admin/login`, `app/admin/unauthorized` | Páginas públicas |
| `app/api/admin/` | ~140 route handlers (BFF) que chamam o backend |
| `app/api/super-admin/` | Gestão de administradores e auditoria |
| `app/api/orders/[id]/` | Acções de entrega (assign-driver, claim, start, complete, issue, fee) |
| `app/api/admin/_utils.ts` | `fetchBackend`, `parseBackendJson`, `jsonError`, `relayAuthFailure` (base de todas as rotas) |
| `components/admin/` | Vistas por módulo (`*-view.tsx`), shell, sidebar, `protected-route.tsx` |
| `lib/admin/` | Cliente API, sessão, papéis, permissões, estados de encomenda, tipos |
| `hooks/` | `useAdminAuth`, `useOrders`, `use-admin-live-refresh`, `useAsyncAction`, `use-breakpoint` |
| `proxy.ts` | Protecção de `/admin/*` por cookie + papel |
| `docs/async-actions.md`, `docs/order-flow-mvp-analysis.md` | Padrão de acções assíncronas; análise do fluxo de pedidos |

Tipos: `lib/admin/types.ts` (~1200 linhas, pesquisar antes de ler), `lib/admin/catalog-types.ts`.

## 4. Chamadas ao backend

- Browser → `adminApiFetch("/api/admin/...")` (`lib/admin/api-client.ts`) → route handler em `app/api/**/route.ts` → `fetchBackend(request, "/admin/...")` (`app/api/admin/_utils.ts`) → `${BACKEND_URL}`.
- URL do backend: `lib/admin/backend-url.ts` (`BACKEND_URL`; `http://localhost:8080` em desenvolvimento).
- Em 401, `adminApiFetch` tenta `/api/admin/auth/refresh` uma vez.
- Muitas rotas **agregam** várias chamadas (ex.: `app/api/admin/orders/route.ts`, `finance/overview`, `stats/today`) e convertem estados com `lib/admin/order-status.ts`.
- Helpers partilhados: `app/api/admin/orders/[id]/_shared.ts`, `app/api/admin/delivery/_shared.ts`, `app/api/admin/quotes/_shared.ts`.
- Rotas genéricas de passagem: `app/api/admin/catalog/[...path]/route.ts` → `/admin/catalog/*`; `app/api/admin/payment-submissions/[...path]/route.ts` → `/admin/payment-submissions/*`.
- Actualização "em tempo real" = polling: `hooks/use-admin-live-refresh.ts` (intervalo + foco/visibilidade) e evento local `admin:data-changed` (`lib/admin/realtime.ts`). Não há WebSocket/SSE.

## 5. Autenticação e permissões

- Login: `app/api/admin/auth/login/route.ts` → `POST /auth/login`; extrai o papel do JWT (`lib/admin/jwt.ts`, `lib/admin/roles.ts`).
- Cookies httpOnly `shopee_admin_session` e `shopee_admin_refresh` (`lib/admin/session.ts`). CSRF: `lib/admin/csrf.ts`.
- `proxy.ts`: sem token válido → `/admin/login` (ou deixa passar se houver refresh); módulo não permitido → `/admin/unauthorized`.
- Matriz papel → módulos da UI: `ROLE_ACCESS` em `lib/admin/roles.ts`:

| Papel | Módulos |
|---|---|
| `SUPER_ADMIN` | todos, incluindo `adminManagement`, `roleManagement`, `audit` |
| `ADMIN` | todos excepto gestão de admins/papéis/auditoria |
| `ORDER_MANAGER` | orders, quotes |
| `CATALOG_MANAGER` | products, categories, banners |
| `FINANCE_MANAGER` | payments, finance, coupons |
| `CUSTOMER_SUPPORT` | orders, customers |
| `CRM_MANAGER` | customers, coupons |
| `DELIVERY_DRIVER`, `DELIVERY_MANAGER` | delivery |
| `ANALYST` | dashboard |

- A autorização **efectiva** é do backend (`SecurityConfig` + `AdminPermissions`); a matriz acima só controla a UI. Permissões de acções: `lib/admin/permissions.ts`, `lib/permissions.ts`.

## 6. Módulos funcionais (onde procurar)

| Módulo | Páginas (`app/admin/(protected)/…`) | Componente principal | Rotas API (`app/api/…`) | Backend |
|---|---|---|---|---|
| Dashboard | `page.tsx` | `dashboard-view.tsx` | `admin/stats/*`, `admin/work-queue/summary` | `/admin/dashboard`, `/admin/work-queue` |
| Encomendas | `orders`, `orders/[id]`, `orders/[id]/{payment,quote,tracking}`, `orders/external/new` | `orders-management-view.tsx`, `order-detail-view.tsx`, `order-tracking-view.tsx`, `external-order-create-view.tsx` | `admin/orders/**` | `/admin/orders/**`, `POST /orders/external` |
| Cotações externas | `external-quotes` | `external-quotes-management-view.tsx`, `external-order-quote-view.tsx` | `admin/quotes/*`, `admin/orders/[id]/quote/**` | `/admin/orders/{id}/quote*`, `/admin/orders/{id}/quote-draft`, `/admin/quotes/options` |
| Pagamentos | `payments`, `finance/paysuite` | `payments-management-view.tsx`, `paysuite-transactions-view.tsx` | `admin/payments/**`, `admin/payment-submissions/**` | `/admin/payments/**`, `/admin/payment-submissions/**` |
| Finanças | `finance` | `finance-view.tsx`, `pricing-config-panel.tsx`, `exchange-rates-panel.tsx` | `admin/finance/**`, `admin/exchange-rates/**`, `admin/currencies/**`, `admin/shipping-*` | `/admin/finance/**`, `/admin/exchange-rates/**`, `/admin/currencies/**`, `/admin/shipping-*` |
| Entregas | `delivery`, `delivery/{pending,active,history,drivers}` | `delivery-module.tsx` | `admin/delivery/**`, `orders/[id]/*` | `/admin/delivery/**`, `/admin/orders/{id}/assign-driver` |
| Catálogo local | `products`, `products/new`, `products/[id]/edit`, `categories`, `banners`, `media` | `product-form-view.tsx`, `products-list-view.tsx`, `categories-view.tsx`, `media-library-view.tsx` | `admin/products/**`, `admin/categories/**`, `admin/banners/**`, `admin/images/**` | `/admin/products/**`, `/admin/categories/**`, `/admin/banners/**`, `/admin/images/**` |
| Catálogo por encomenda | `catalog/{products,categories,brands,promotions}` | `catalog-admin-view.tsx` | `admin/catalog/[...path]` | `/admin/catalog/**` |
| Clientes | `customers`, `customers/[id]` | — | `admin/customers/**` | `/admin/users/**`, `/admin/customers/{id}/password-reset` |
| Cupões | `coupons` | `coupons-management-view.tsx` | `admin/coupons/**` | `/admin/coupons/**` |
| Super-admin | `super-admin/{admins,roles,audit}` | `admin-management-view.tsx`, `audit-log-view.tsx` | `super-admin/**` | `/super-admin/admins/**`, `/admin/orders/audit` |

### 6.1 Banners responsivos

- Página: `app/admin/(protected)/banners/page.tsx` (lista com indicação do modo e dos dispositivos com imagem própria, ordenação, activar/desactivar, eliminar com confirmação).
- Formulário: `components/admin/banners/banner-form.tsx` — selector de modo (Conteúdo / Arte completa), campos conforme o modo, três `banner-image-slot.tsx` (Desktop obrigatória; Tablet e Mobile opcionais; enviar, substituir, remover, escolher do storage via `banner-storage-picker.tsx`), encaixe da imagem e posição (só aparece quando há recorte).
- Preview: `banner-hero-preview.tsx` desenha Desktop 1440, Tablet 834 e Mobile 390 em tamanho real e reduz à escala, com as mesmas regras e gradientes da loja.
- Lógica do formulário (sem React): `lib/admin/banner-form.ts` — conversão banner ↔ formulário ↔ payload, validação, aviso de CTA incompleto. Os avisos de proporção/tamanho da imagem estão em `banner-image-slot.tsx`. As regras de apresentação são injectadas (`BannerRules`) por causa do `tsconfig` sem `allowImportingTsExtensions`.
- Regras partilhadas: `lib/admin/banner-presentation.ts` — **cópia idêntica** de `shopee-client/lib/banner-presentation.ts`. Alterar sempre os dois. Regras (fallback, modos, links) descritas em `shopee-client/docs/ai-context/ARCHITECTURE.md` §6.1; contrato em `Xdigital/docs/ai-context/API-CONTRACTS.md` §2.1.
- Payload: envia sempre `tabletImageUrl`/`mobileImageUrl` (`""` = remover). Tamanho máximo de ficheiro 10 MB (validado também no backend).
- Testes: `__tests__/banners-responsive-admin.test.mjs`.

## 7. Comunicação com clientes

- O admin **não envia** mensagens directamente: o envio (email, WhatsApp, Telegram, in-app) é decidido no backend (ver `Xdigital/docs/ai-context/ARCHITECTURE.md`).
- Links `wa.me` para contacto manual: `lib/admin/whatsapp.ts`, `components/admin/whatsapp-link.tsx`.
- Notificar cliente de um pagamento: `app/api/admin/payments/[id]/notify-client/route.ts` → `POST /admin/payments/{id}/notify-client`.

## 8. Divergências observadas (não corrigidas)

1. `app/api/admin/payments/[id]/recreate/route.ts` chama `POST /admin/payments/{id}/recreate`, que **não existe** no backend.
2. `app/api/admin/payments/[id]/validate/route.ts` e `reject/route.ts` devolvem erro fixo ("Fluxo de pagamento legado desativado…") sem chamar o backend; o fluxo activo é `payment-submissions`.
3. `app/api/admin/payments/[id]/receipt/route.ts` responde sempre 410 ("Comprovativo manual desativado…"), embora exista `GET /admin/payments/{paymentId}/receipt` no backend.

## 9. Pontos de entrada para investigar

- Qualquer chamada ao backend: `app/api/admin/_utils.ts` (`fetchBackend`).
- Estados de encomenda na UI: `lib/admin/order-status.ts`, `lib/admin/order-actions.ts`, `lib/admin/operational-queue.ts`.
- Lista de encomendas (agregação pesada): `app/api/admin/orders/route.ts`.
- Detalhe de encomenda: `app/api/admin/orders/[id]/_shared.ts`, `components/admin/order-detail-view.tsx`.
- Acesso/papéis: `proxy.ts`, `lib/admin/roles.ts`.
