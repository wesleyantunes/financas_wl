export const CARD_CLOSING_DAY = 26;
export const CARD_DUE_DAY = 10;

export const CARD_PAYMENT_METHODS = ['Cartão Wesley', 'Cartão Luana'] as const;

export function isCardPaymentMethod(method: string | undefined | null): boolean {
  if (!method) return false;
  return method === 'Cartão Wesley' || method === 'Cartão Luana';
}

const pad2 = (n: number) => String(n).padStart(2, '0');

const toYMD = (d: Date): string =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

const toDM = (d: Date): string =>
  `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;

/**
 * Dado o mês de vencimento da fatura (YYYY-MM), calcula o intervalo de compras
 * que compõem essa fatura (fechamento dia 26 do mês anterior, vencimento dia 10).
 *
 * Exemplo:
 * - dueMonth = "2027-01" (vence 10/01/2027, fecha 26/12/2026)
 *   -> compras de 2026-11-27 até 2026-12-26.
 * - dueMonth = "2027-02" (vence 10/02/2027, fecha 26/01/2027)
 *   -> compras de 2026-12-27 até 2027-01-26.
 */
export function getInvoiceCycleRange(dueMonth: string) {
  const [y, m] = dueMonth.split('-').map(Number);

  // Início: dia (fechamento + 1) de 2 meses antes do vencimento
  const start = new Date(y, m - 3, CARD_CLOSING_DAY + 1);
  // Fim: dia do fechamento de 1 mês antes do vencimento
  const end = new Date(y, m - 2, CARD_CLOSING_DAY);
  // Vencimento: dia 10 do mês de vencimento
  const due = new Date(y, m - 1, CARD_DUE_DAY);

  const dueDateFormatted = `${pad2(due.getDate())}/${pad2(due.getMonth() + 1)}/${due.getFullYear()}`;
  const cycleLabel = `Compras de ${toDM(start)} a ${toDM(end)} · Vence em ${dueDateFormatted}`;

  return {
    startDate: toYMD(start),
    endDate: toYMD(end),
    dueDate: toYMD(due),
    dueDateFormatted,
    cycleLabel
  };
}

/**
 * Dada a data de uma compra no cartão (YYYY-MM-DD), retorna em qual mês de fatura
 * (mês de vencimento) essa compra será cobrada.
 *
 * - Compras até dia 26: vencem dia 10 do mês seguinte (M + 1).
 * - Compras após dia 26 (27..31): vencem dia 10 de dois meses depois (M + 2).
 */
export function getInvoiceDueMonthForPurchase(purchaseDate: string) {
  const clean = purchaseDate.split('T')[0];
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return null;

  const monthsToAdd = d > CARD_CLOSING_DAY ? 2 : 1;
  const due = new Date(y, m - 1 + monthsToAdd, CARD_DUE_DAY);
  const dueMonth = `${due.getFullYear()}-${pad2(due.getMonth() + 1)}`;
  const dueDateFormatted = `${pad2(due.getDate())}/${pad2(due.getMonth() + 1)}/${due.getFullYear()}`;
  const rawMonthName = due.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const monthLabel = rawMonthName.charAt(0).toUpperCase() + rawMonthName.slice(1);

  return {
    dueMonth,
    dueDateFormatted,
    monthLabel
  };
}
