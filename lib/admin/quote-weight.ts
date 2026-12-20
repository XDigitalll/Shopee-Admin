// Fase 3.12 — cotação de encomendas cobradas por peso (billingModel WEIGHT no backend).
// - Não há comissão: o backend grava-a sempre a zero, por isso o ecrã também não a mostra nem a soma.
// - O envio mantém-se na cotação com a mesma conta, mas é o valor que a loja oficial cobra pela entrega (decisão F).

export const WEIGHT_SHIPPING_LABEL = "Entrega da loja oficial";

export function isWeightBilled(order: { billingModel?: string | null } | null | undefined) {
  return order?.billingModel === "WEIGHT";
}

/** Etiqueta do envio: a de sempre, ou a da entrega da loja oficial nas encomendas por peso. */
export function quoteShippingLabel(weightBilled: boolean, usual: string) {
  return weightBilled ? WEIGHT_SHIPPING_LABEL : usual;
}

/** A mesma cotação ou rota sem a comissão do site, nas encomendas por peso. */
export function withoutSiteFee<T extends object>(value: T, field: keyof T, weightBilled: boolean): T {
  return weightBilled ? { ...value, [field]: 0 } : value;
}
