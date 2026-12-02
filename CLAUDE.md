@AGENTS.md

# ShopeeMz Admin — instruções para o Claude Code

Painel administrativo interno da X Digital para operar a ShopeeMz. Next.js 16 (App Router) + React 19 + TypeScript.
Toda a lógica de negócio e a autorização efectiva estão no backend `../Xdigital` (Java/Spring Boot).

## Mapa rápido

| O quê | Onde |
|---|---|
| Páginas do painel | `app/admin/(protected)/` (login em `app/admin/login`) |
| Route handlers (BFF) | `app/api/admin/**/route.ts`, `app/api/super-admin/**`, `app/api/orders/[id]/*` (entregas) |
| Chamada ao backend | `fetchBackend` em `app/api/admin/_utils.ts` |
| Cliente API (browser) | `lib/admin/api-client.ts` (`adminApiFetch`) |
| Vistas por módulo | `components/admin/*-view.tsx`, `delivery-module.tsx` |
| Papéis / acesso | `proxy.ts`, `lib/admin/roles.ts` (`ROLE_ACCESS`), `lib/admin/permissions.ts` |
| Estados de encomenda (UI) | `lib/admin/order-status.ts`, `lib/admin/order-actions.ts` |
| Tipos | `lib/admin/types.ts` (grande: pesquisar antes de ler), `lib/admin/catalog-types.ts` |

Onde procurar por módulo: encomendas `app/api/admin/orders/**` + `components/admin/order*-view.tsx`;
pagamentos `app/api/admin/{payments,payment-submissions}/**`; finanças `app/api/admin/finance/**`;
catálogo `app/api/admin/{products,categories,banners,images,catalog}/**`; clientes `app/api/admin/customers/**`;
entregas `app/api/admin/delivery/**` + `app/api/orders/[id]/*`; comunicação: envio é feito no backend (ver documentação).

## Documentação (ler só quando relevante — não carregar por rotina)

- Arquitectura deste projecto: `docs/ai-context/ARCHITECTURE.md`
- Contratos com o backend (endpoints, controllers, permissões, divergências): `../Xdigital/docs/ai-context/API-CONTRACTS.md`
- Regras do backend: `../Xdigital/CLAUDE.md` · Client: `../shopee-client/docs/ai-context/ARCHITECTURE.md`
- Padrão de acções assíncronas: `docs/async-actions.md`

## Regras de trabalho

- Ler os ficheiros originais envolvidos antes de qualquer alteração.
- Muitas rotas agregam várias chamadas ao backend: ler a rota completa antes de mudar a resposta.
- A matriz de papéis da UI não substitui as permissões do backend (`Security/SecurityConfig.java`, `AdminPermissions.java`).
- Não alterar contratos de API sem verificar o controller real no backend e o impacto no client.

## Consulta por camadas (Repomix)

- **Camada 0**: este `CLAUDE.md` e `AGENTS.md`.
- **Camada 1**: `docs/ai-context/ARCHITECTURE.md` e `API-CONTRACTS.md`, só quando relevantes.
- **Camada 2**: contexto Repomix do módulo específico, só quando a tarefa exigir visão ampla de um módulo.
- **Camada 3**: ficheiros originais completos — obrigatórios antes de alterar.

Regras:
1. Não carregar o `repomix-output.xml` completo por rotina.
2. Não assumir que o XML está actualizado.
3. Usar primeiro pesquisa selectiva e os documentos de arquitectura.
4. Usar Repomix apenas para visão ampla de um módulo.
5. O XML deste projecto é comprimido (só assinaturas): serve para orientação, não é fonte de verdade da lógica.
6. Antes de qualquer alteração funcional, ler os ficheiros originais.
7. Nunca decidir sobre pagamentos, encomendas, estados, segurança ou regras de negócio só com base num resumo comprimido.
