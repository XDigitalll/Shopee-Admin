import { notFound } from "next/navigation";

import { WeightOrderView } from "@/components/admin/weight/weight-order-view";

type PageProps = { params: Promise<{ orderId: string }> };

export default async function WeightOrderPage({ params }: PageProps) {
  const { orderId } = await params;
  if (!/^\d{1,18}$/.test(orderId)) notFound();
  return <WeightOrderView orderId={orderId} />;
}
