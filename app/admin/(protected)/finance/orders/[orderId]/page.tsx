import { notFound } from "next/navigation";

import { FinanceOrderView } from "@/components/admin/billing/finance-order-view";

type PageProps = { params: Promise<{ orderId: string }> };

export default async function FinanceOrderPage({ params }: PageProps) {
  const { orderId } = await params;
  if (!/^\d{1,18}$/.test(orderId)) notFound();
  return <FinanceOrderView orderId={orderId} />;
}
