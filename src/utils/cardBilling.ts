export const CARD_CLOSING_DAY = 26;
export const CARD_DUE_DAY = 10;

export const CARD_PAYMENT_METHODS = ['Cartão Wesley', 'Cartão Luana'] as const;

export function isCardPaymentMethod(method: string | undefined | null): boolean {
  if (!method) return false;
  const normalized = method.trim().toLowerCase();
  return normalized.startsWith('cartão') || normalized.startsWith('cartao');
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export const toYMD = (d: Date): string =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** Soma meses mantendo o dia; se ele não existir no mês de destino, usa o último (31/01 + 1 = 28/02). */
export const addMonths = (ymd: string, months: number): string => {
  const [y, m, d] = ymd.split('-').map(Number);
  const lastDay = new Date(y, m + months, 0).getDate();
  return toYMD(new Date(y, m - 1 + months, Math.min(d, lastDay)));
};

/**
 * Quanto a Luana deve repassar de uma fatura paga pelo Wesley: as compras individuais dela
 * inteiras e metade do que é dividido entre os dois.
 */
export const getLuanaShare = (items: { value: number; isShared: boolean; isLuana: boolean }[]): number =>
  Number(
    items
      .reduce((acc, item) => acc + (item.isShared ? item.value / 2 : item.isLuana ? item.value : 0), 0)
      .toFixed(2)
  );

const toDM = (d: Date): string =>
  `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;

/**
 * Calcula a data efetiva de fechamento para um mês (monthIndex 0-11).
 * Quando `anticipateWeekend` está ativo:
 * - Sábado (6) adianta 1 dia -> Sexta-feira
 * - Domingo (0) adianta 2 dias -> Sexta-feira
 */
export function getEffectiveClosingDate(
  year: number,
  monthIndex: number,
  closingDay: number,
  anticipateWeekend: boolean = false
): Date {
  const normalizedMonthStart = new Date(year, monthIndex, 1);
  const targetYear = normalizedMonthStart.getFullYear();
  const targetMonth = normalizedMonthStart.getMonth();
  const lastDayOfMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
  const safeDay = Math.min(closingDay, lastDayOfMonth);

  const d = new Date(targetYear, targetMonth, safeDay);
  if (anticipateWeekend) {
    const dow = d.getDay();
    if (dow === 6) d.setDate(d.getDate() - 1);
    else if (dow === 0) d.setDate(d.getDate() - 2);
  }
  return d;
}

/**
 * Dado o mês de vencimento da fatura (YYYY-MM) e os dias de fechamento/vencimento do cartão,
 * calcula o intervalo de compras que compõem essa fatura.
 */
export function getInvoiceCycleRange(
  dueMonth: string,
  closingDay: number = CARD_CLOSING_DAY,
  dueDay: number = CARD_DUE_DAY,
  anticipateWeekend: boolean = false
) {
  const [y, m] = dueMonth.split('-').map(Number);
  const closingOffset = closingDay > dueDay ? -1 : 0;

  const end = getEffectiveClosingDate(y, m - 1 + closingOffset, closingDay, anticipateWeekend);
  const prevClosing = getEffectiveClosingDate(y, m - 2 + closingOffset, closingDay, anticipateWeekend);
  const start = new Date(prevClosing);
  start.setDate(start.getDate() + 1);

  const due = new Date(y, m - 1, dueDay);

  const dueDateFormatted = `${pad2(due.getDate())}/${pad2(due.getMonth() + 1)}/${due.getFullYear()}`;
  const cycleLabel = `Compras de ${toDM(start)} a ${toDM(end)} · Vence em ${dueDateFormatted}`;

  return {
    startDate: toYMD(start),
    endDate: toYMD(end),
    dueDate: toYMD(due),
    dueDateFormatted,
    effectiveClosingDay: end.getDate(),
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
  dueDay: number = CARD_DUE_DAY,
  anticipateWeekend: boolean = false
) {
  const clean = purchaseDate.split('T')[0];
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return null;

  const purchaseObj = new Date(y, m - 1, d);
  const effectiveClosing = getEffectiveClosingDate(y, m - 1, closingDay, anticipateWeekend);

  const closesPreviousMonth = closingDay > dueDay;
  let monthsToAdd = closesPreviousMonth ? 1 : 0;
  if (purchaseObj > effectiveClosing) {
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
    monthLabel,
    effectiveClosingDay: effectiveClosing.getDate()
  };
}
