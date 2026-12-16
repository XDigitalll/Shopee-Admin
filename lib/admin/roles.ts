export const ADMIN_ROLES = [
  "SUPER_ADMIN",
  "ADMIN",
  "DELIVERY_DRIVER",
  "DELIVERY_MANAGER",
  "ORDER_MANAGER",
  "CATALOG_MANAGER",
  "FINANCE_MANAGER",
  "CUSTOMER_SUPPORT",
  "CRM_MANAGER",
  "ANALYST",
  "USER",
] as const;

export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ADMIN_MODULES = [
  "dashboard",
  "delivery",
  "orders",
  "quotes",
  "payments",
  "products",
  "categories",
  "banners",
  "customers",
  "finance",
  "coupons",
  "adminManagement",
  "roleManagement",
  "audit",
  // Cobrança por peso: três portas iguais às do backend (/admin/weight/**).
  "weightBilling",
  "weightRates",
  "weightOrder",
] as const;

export type AdminModule = (typeof ADMIN_MODULES)[number];

export const ROLE_ACCESS: Record<AdminRole, AdminModule[]> = {
  SUPER_ADMIN: [
    "dashboard",
    "delivery",
    "orders",
    "quotes",
    "payments",
    "products",
    "categories",
    "banners",
    "customers",
    "finance",
    "coupons",
    "adminManagement",
    "roleManagement",
    "audit",
    "weightBilling",
    "weightRates",
    "weightOrder",
  ],
  ADMIN: [
    "dashboard",
    "delivery",
    "orders",
    "quotes",
    "payments",
    "products",
    "categories",
    "banners",
    "customers",
    "finance",
    "coupons",
    "weightBilling",
    "weightRates",
    "weightOrder",
  ],
  // Estafeta: sem acesso geral ao módulo; só a vista de uma encomenda (o backend limita-a às entregas dele).
  DELIVERY_DRIVER: ["delivery", "weightOrder"],
  DELIVERY_MANAGER: ["delivery", "weightBilling", "weightOrder"],
  ORDER_MANAGER: ["orders", "quotes", "weightBilling", "weightRates", "weightOrder"],
  CATALOG_MANAGER: ["products", "categories", "banners"],
  FINANCE_MANAGER: ["payments", "finance", "coupons", "weightBilling", "weightRates", "weightOrder"],
  CUSTOMER_SUPPORT: ["orders", "customers", "weightBilling", "weightOrder"],
  CRM_MANAGER: ["customers", "coupons"],
  ANALYST: ["dashboard"],
  USER: [],
};

export const ROLE_PRIORITY: AdminRole[] = [
  "SUPER_ADMIN",
  "ADMIN",
  "FINANCE_MANAGER",
  "DELIVERY_MANAGER",
  "ORDER_MANAGER",
  "CATALOG_MANAGER",
  "CUSTOMER_SUPPORT",
  "CRM_MANAGER",
  "ANALYST",
  "DELIVERY_DRIVER",
  "USER",
];

export const MODULE_METADATA: Record<
  AdminModule,
  { name: string; description: string; icon: string; path: string }
> = {
  dashboard: {
    name: "Dashboard",
    description: "Visão geral operacional e indicadores do dia.",
    icon: "grid",
    path: "/admin",
  },
  delivery: {
    name: "Entregas",
    description: "Gerir taxa local, atribuicao do estafeta e confirmacao final.",
    icon: "delivery",
    path: "/admin/delivery",
  },
  orders: {
    name: "Pedidos",
    description: "Acompanhar pedidos, estados e ações da equipa.",
    icon: "orders",
    path: "/admin/orders",
  },
  quotes: {
    name: "Cotações",
    description: "Tratar pedidos externos que aguardam cotação.",
    icon: "quote",
    path: "/admin/external-quotes",
  },
  payments: {
    name: "Pagamentos manuais",
    description: "Validar comprovativos manuais e rever pendências financeiras.",
    icon: "wallet",
    path: "/admin/payments",
  },
  products: {
    name: "Produtos",
    description: "Gerir catálogo, preço e disponibilidade.",
    icon: "box",
    path: "/admin/products",
  },
  categories: {
    name: "Categorias",
    description: "Organizar categorias e estrutura do catálogo.",
    icon: "layers",
    path: "/admin/categories",
  },
  banners: {
    name: "Banners",
    description: "Gerir banners publicitários da página inicial.",
    icon: "image",
    path: "/admin/banners",
  },
  customers: {
    name: "Clientes",
    description: "Acompanhar base de clientes e suporte.",
    icon: "users",
    path: "/admin/customers",
  },
  finance: {
    name: "Finanças",
    description: "Ler faturação, tendências e controlo financeiro.",
    icon: "chart",
    path: "/admin/finance",
  },
  coupons: {
    name: "Cupões",
    description: "Criar campanhas, limites e descontos promocionais.",
    icon: "wallet",
    path: "/admin/coupons",
  },
  adminManagement: {
    name: "Gestão admins",
    description: "Criar e gerir contas administrativas.",
    icon: "shield",
    path: "/admin/super-admin/admins",
  },
  roleManagement: {
    name: "Roles",
    description: "Definir acessos e permissões do painel.",
    icon: "lock",
    path: "/admin/super-admin/roles",
  },
  audit: {
    name: "Auditoria",
    description: "Consultar eventos globais de pedidos, entregas e acoes administrativas.",
    icon: "shield",
    path: "/admin/super-admin/audit",
  },
  weightBilling: {
    name: "Cobrança por peso",
    description: "Consultar a cobrança por peso das encomendas (pacotes, cobranças, pagamentos).",
    icon: "box",
    path: "/admin/weight",
  },
  weightRates: {
    name: "Tarifas por kg",
    description: "Consultar a tarifa por kg em vigor e o histórico.",
    icon: "wallet",
    path: "/admin/weight/rates",
  },
  weightOrder: {
    name: "Cobrança por peso (encomenda)",
    description: "Consultar a cobrança por peso de uma encomenda; o estafeta só nas entregas atribuídas.",
    icon: "box",
    path: "/admin/weight",
  },
};

export const ROUTE_ACCESS_RULES: Array<{
  pattern: RegExp;
  module: AdminModule | null;
}> = [
  { pattern: /^\/admin$/, module: "dashboard" },
  { pattern: /^\/admin\/delivery(\/.*)?$/, module: "delivery" },
  { pattern: /^\/admin\/orders(\/.*)?$/, module: "orders" },
  { pattern: /^\/admin\/external-quotes$/, module: "quotes" },
  { pattern: /^\/admin\/payments$/, module: "payments" },
  { pattern: /^\/admin\/products(\/new)?$/, module: "products" },
  { pattern: /^\/admin\/products\/[^/]+\/edit$/, module: "products" },
  { pattern: /^\/admin\/categories$/, module: "categories" },
  { pattern: /^\/admin\/catalog\/products(\/new|\/\d+)?$/, module: "products" },
  { pattern: /^\/admin\/catalog\/categories$/, module: "categories" },
  { pattern: /^\/admin\/catalog\/brands$/, module: "products" },
  { pattern: /^\/admin\/catalog\/promotions$/, module: "products" },
  { pattern: /^\/admin\/media$/, module: "products" },
  { pattern: /^\/admin\/banners$/, module: "banners" },
  { pattern: /^\/admin\/customers$/, module: "customers" },
  { pattern: /^\/admin\/finance$/, module: "finance" },
  { pattern: /^\/admin\/finance\/paysuite$/, module: "finance" },
  { pattern: /^\/admin\/finance\/approvals$/, module: "finance" },
  { pattern: /^\/admin\/finance\/courier-cash$/, module: "finance" },
  { pattern: /^\/admin\/finance\/orders\/\d+$/, module: "finance" },
  { pattern: /^\/admin\/coupons$/, module: "coupons" },
  { pattern: /^\/admin\/super-admin\/admins$/, module: "adminManagement" },
  { pattern: /^\/admin\/super-admin\/roles$/, module: "roleManagement" },
  { pattern: /^\/admin\/super-admin\/audit$/, module: "audit" },
  { pattern: /^\/admin\/super-admin\/communications$/, module: "audit" },
  // Cobrança por peso — as rotas específicas primeiro; qualquer outra em /admin/weight fica no módulo geral.
  { pattern: /^\/admin\/weight$/, module: "weightBilling" },
  { pattern: /^\/admin\/weight\/rates$/, module: "weightRates" },
  { pattern: /^\/admin\/weight\/orders\/\d{1,18}$/, module: "weightOrder" },
  { pattern: /^\/admin\/weight(\/.*)?$/, module: "weightBilling" },
  { pattern: /^\/admin\/login$/, module: null },
  { pattern: /^\/admin\/unauthorized$/, module: null },
];

export function normalizeRole(role: unknown): AdminRole | null {
  if (typeof role !== "string") {
    return null;
  }

  const raw = role.trim().toUpperCase();
  const withoutPrefix = raw.replace(/^ROLE[\s:_-]*/, "");
  const compact = withoutPrefix.replace(/[\s:_-]+/g, "_");
  const aliasMap: Record<string, AdminRole> = {
    SUPERADMIN: "SUPER_ADMIN",
    SUPER_ADMIN: "SUPER_ADMIN",
    ADMIN_SUPER: "SUPER_ADMIN",
    ADMINISTRATOR_SUPER: "SUPER_ADMIN",
    ADMINISTRADOR_SUPER: "SUPER_ADMIN",
    ADMIN: "ADMIN",
    FINANCE: "FINANCE_MANAGER",
    FINANCEIRO: "FINANCE_MANAGER",
    FINANCE_MANAGER: "FINANCE_MANAGER",
    DELIVERY: "DELIVERY_MANAGER",
    DELIVERY_MANAGER: "DELIVERY_MANAGER",
    DELIVERY_DRIVER: "DELIVERY_DRIVER",
    CATALOG: "CATALOG_MANAGER",
    CATALOG_MANAGER: "CATALOG_MANAGER",
    ORDER: "ORDER_MANAGER",
    ORDER_MANAGER: "ORDER_MANAGER",
    CUSTOMER_SUPPORT: "CUSTOMER_SUPPORT",
    SUPPORT: "CUSTOMER_SUPPORT",
    CRM: "CRM_MANAGER",
    CRM_MANAGER: "CRM_MANAGER",
    ANALYST: "ANALYST",
    USER: "USER",
  };

  const normalized = aliasMap[compact] ?? compact;
  return ADMIN_ROLES.find((item) => item === normalized) ?? null;
}

export function getPrimaryRole(roles: unknown): AdminRole | null {
  const normalizedRoles = extractRoleCandidates(roles)
    .map(normalizeRole)
    .filter((role): role is AdminRole => Boolean(role));

  if (normalizedRoles.length === 0) {
    return null;
  }

  return ROLE_PRIORITY.find((role) => normalizedRoles.includes(role)) ?? normalizedRoles[0] ?? null;
}

type RoleSubject = AdminRole | null | undefined | {
  role?: unknown;
  roles?: unknown;
  authority?: unknown;
  authorities?: unknown;
};

export function extractRoleCandidates(value: unknown): unknown[] {
  const candidates: unknown[] = [];

  function visit(item: unknown, depth: number) {
    if (item == null || depth > 4) return;

    if (typeof item === "string") {
      candidates.push(item);
      return;
    }

    if (Array.isArray(item)) {
      item.forEach((entry) => visit(entry, depth + 1));
      return;
    }

    if (typeof item === "object") {
      const record = item as Record<string, unknown>;
      for (const key of ["role", "roles", "authority", "authorities", "name", "code"]) {
        if (key in record) {
          visit(record[key], depth + 1);
        }
      }
    }
  }

  visit(value, 0);
  return candidates;
}

export function getNormalizedRoles(subject: RoleSubject): AdminRole[] {
  const candidates = typeof subject === "string" || subject == null
    ? [subject]
    : [
        subject.role,
        subject.roles,
        subject.authority,
        subject.authorities,
      ];

  const roles = candidates
    .flatMap(extractRoleCandidates)
    .map(normalizeRole)
    .filter((role): role is AdminRole => Boolean(role));

  return Array.from(new Set(roles));
}

export function isSuperAdmin(subject: RoleSubject) {
  return getNormalizedRoles(subject).includes("SUPER_ADMIN");
}

export function hasRole(subject: RoleSubject, expected: AdminRole) {
  const roles = getNormalizedRoles(subject);
  return roles.includes("SUPER_ADMIN") || roles.includes(expected);
}

export function hasAnyRole(subject: RoleSubject, expectedRoles: readonly AdminRole[]) {
  const roles = getNormalizedRoles(subject);
  return roles.includes("SUPER_ADMIN") || expectedRoles.some((role) => roles.includes(role));
}

export function canAccessSuperAdmin(subject: RoleSubject) {
  return isSuperAdmin(subject);
}

export function hasModuleAccess(subject: RoleSubject, module: AdminModule) {
  const roles = getNormalizedRoles(subject);
  if (roles.length === 0) {
    return false;
  }

  if (roles.includes("SUPER_ADMIN")) {
    return true;
  }

  return roles.some((role) => ROLE_ACCESS[role].includes(module));
}

export function getModuleForPath(pathname: string) {
  return ROUTE_ACCESS_RULES.find((rule) => rule.pattern.test(pathname))?.module ?? null;
}

export function getDefaultPathForRole(role: AdminRole | null) {
  if (!role) {
    return "/admin/unauthorized";
  }

  const firstModule = ROLE_ACCESS[role][0];
  return firstModule ? MODULE_METADATA[firstModule].path : "/admin";
}
