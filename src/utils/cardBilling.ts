export const CARD_CLOSING_DAY = 26;
export const CARD_DUE_DAY = 10;

export const CARD_PAYMENT_METHODS = ['Cartão Wesley', 'Cartão Luana'] as const;

export function isCardPaymentMethod(method: string | undefined | null): boolean {
  if (!method) return false;
  const normalized = method.trim().toLowerCase();
  return normalized.startsWith('cartão') || normalized.startsWith('cartao');
}

const pad2 = (n: number) => String(n).padStart(2, '0');

const toYMD = (d: Date): string =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

const toDM = (d: Date): string =>
  `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;

/**
 * Dado o mês de vencimento da fatura (YYYY-MM) e os dias de fechamento/vencimento do cartão,
 * calcula o intervalo de compras que compõem essa fatura.
 *
 * Exemplo padrão (fecha dia 26, vence dia 10):
 * - dueMonth = "2027-01" (vence 10/01/2027, fecha 26/12/2026)
 *   -> compras de 2026-11-27 até 2026-12-26.
 *
 * Se o fechamento for antes do vencimento no mesmo mês (ex: fecha dia 3, vence dia 10):
 * - dueMonth = "2027-01" (vence 10/01/2027, fecha 03/01/2027)
 *   -> compras de 2026-12-04 até 2027-01-03.
 */
export function getInvoiceCycleRange(
  dueMonth: string,
  closingDay: number = CARD_CLOSING_DAY,
  dueDay: number = CARD_DUE_DAY
) {
  const [y, m] = dueMonth.split('-').map(Number);

  // Se o dia de fechamento é maior que o dia de vencimento (ex: fecha 26, vence 10),
  // o fechamento ocorre no mês anterior (m - 1). Caso contrário, no próprio mês (m).
  const closingOffset = closingDay > dueDay ? -1 : 0;

  const end = new Date(y, m - 1 + closingOffset, closingDay);
  const start = new Date(y, m - 2 + closingOffset, closingDay + 1);
  const due = new Date(y, m - 1, dueDay);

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
 */
export function getInvoiceDueMonthForPurchase(
  purchaseDate: string,
  closingDay: number = CARD_CLOSING_DAY,
  dueDay: number = CARD_DUE_DAY
) {
  const clean = purchaseDate.split('T')[0];
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return null;

  const closesPreviousMonth = closingDay > dueDay;
  let monthsToAdd = closesPreviousMonth ? 1 : 0;
  if (d > closingDay) {
    monthsToAdd += 1;
  }

  const due = new Date(y, m - 1 + monthsToAdd, dueDay);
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
