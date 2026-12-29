export type NewsKey = "payments" | "weight" | "quotes" | "internalCodPrepareCount" | "orders";

const KEYS: NewsKey[] = ["payments", "weight", "quotes", "internalCodPrepareCount", "orders"];

/** Contadores que subiram desde a última verificação. Na primeira (sem anterior) não há avisos: só o número no menu. */
export function increasedNews(previous: Record<NewsKey, number> | null, next: Record<NewsKey, number>): NewsKey[] {
  if (!previous) return [];
  const increased = KEYS.filter((key) => next[key] > previous[key]);
  // «Pedidos» também conta os de peso e os COD: um só aviso, o mais específico.
  const specific = increased.includes("weight") || increased.includes("internalCodPrepareCount");
  return specific ? increased.filter((key) => key !== "orders") : increased;
}
