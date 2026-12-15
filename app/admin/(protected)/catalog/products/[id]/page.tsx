import { notFound } from "next/navigation";

import { CatalogProductEditor } from "@/components/admin/catalog-admin-view";

export const metadata = { title: "Catalogo - Editar produto - Shopee X Digital Admin" };

type Props = { params: Promise<{ id: string }> };

export default async function AdminCatalogEditProductPage({ params }: Props) {
  const { id } = await params;
  const productId = Number(id);
  if (!Number.isInteger(productId) || productId <= 0) notFound();
  return <CatalogProductEditor productId={productId} />;
}
