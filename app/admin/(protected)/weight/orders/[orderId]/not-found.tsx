"use client";

import { WeightInvalidOrder } from "@/components/admin/weight/weight-invalid-order";

/**
 * Só para esta página: a página da encomenda chama notFound() quando o número não é válido (antes de qualquer pedido
 * ao backend). A página 404 global do painel não muda.
 */
export default function WeightOrderNotFound() {
  return <WeightInvalidOrder />;
}
