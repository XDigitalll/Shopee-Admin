/**
 * Interruptor da PaySuite no painel admin — igual ao da loja (shopee-client/lib/payment-config.ts).
 *
 * Desligado por omissão (2026-12): a PaySuite está com problemas e os clientes pagam por transferência
 * (M-Pesa, e-Mola ou banco) com envio de comprovativo, validado pela equipa financeira.
 *
 * Com a PaySuite desligada, o admin deixa de oferecer acções que criam ou reenviam cobranças PaySuite.
 * O histórico ("Transações PaySuite") e a sincronização de pagamentos antigos mantêm-se.
 *
 * Para voltar a ligar: NEXT_PUBLIC_PAYSUITE_ENABLED=true no ambiente do admin e novo build.
 */
export const PAYSUITE_ENABLED = process.env.NEXT_PUBLIC_PAYSUITE_ENABLED === "true";
