import { CatalogProductEditor } from "@/components/admin/catalog-admin-view";

export const metadata = { title: "Catalogo - Novo produto - Shopee X Digital Admin" };

type Props = { searchParams: Promise<{ duplicate?: string | string[] }> };

// /admin/catalog/products/new e /admin/catalog/products/new?duplicate=12 (cópia de outro produto).
export default async function AdminCatalogNewProductPage({ searchParams }: Props) {
  const { duplicate } = await searchParams;
  const duplicateId = Number(Array.isArray(duplicate) ? duplicate[0] : duplicate);
  return <CatalogProductEditor duplicateId={Number.isInteger(duplicateId) && duplicateId > 0 ? duplicateId : undefined} />;
}
