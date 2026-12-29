// Cálculo das pendências do mês. Usado pelo app e por api/lembretes.ts, por isso não depende
// de navegador nem de Supabase, e os imports levam a extensão .js que o Node exige.
import type { Bill, CreditCardItem, RawRecurringRule } from '../types.js';
import { getInvoiceCycleRange, getLuanaShare, isCardPaymentMethod, toYMD } from './cardBilling.js';
import { findMatchingTransactionForRule } from './recurringMatch.js';

export interface DbExpense {
  id: string;
  user_owner: string;
  date: string;
  description: string;
  value: number;
  tag: string;
  is_shared: boolean;
  installment_group_id: string | null;
  payment_method: string;
  created_at?: string;
}

export type UnresolvedBill = Omit<Bill, 'payment'>;

/** O app começa a valer neste mês; antes dele não há pendências. */
export const MIN_MONTH = '2027-01';

export const invoicePaymentId = (cardId: string, month: string) => `invoice:${cardId}:${month}`;
export const transferPaymentId = (cardId: string, month: string) => `transfer:${cardId}:${month}`;

const lastDayOf = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 0).getDate();
};

const cardFor = (paymentMethod: string, cards: CreditCardItem[]) =>
  cards.find(
    (c) => c.payment_method === paymentMethod || (paymentMethod === 'Cartão Luana' && c.has_additional_luana)
  ) || cards[0];

const cardRange = (card: CreditCardItem, month: string) =>
  getInvoiceCycleRange(month, card.closing_day ?? 26, card.due_day ?? 10, Boolean(card.anticipate_weekend_closing));

/** Datas a consultar para cobrir o mês e o ciclo de todas as faturas que vencem nele. */
export function getMonthQueryRange(month: string, cards: CreditCardItem[]) {
  const startDate = `${month}-01`;
  const endDate = `${month}-${lastDayOf(month)}`;
  const ranges = cards.map((card) => cardRange(card, month));
  return {
    startDate,
    endDate,
    queryStart: ranges.reduce((min, r) => (r.startDate < min ? r.startDate : min), startDate),
    queryEnd: ranges.reduce((max, r) => (r.endDate > max ? r.endDate : max), endDate)
  };
}

/** Gastos do mês: os do cartão entram pela fatura que vence nele, os demais pela data. */
export function selectMonthExpenses(expenses: DbExpense[], month: string, cards: CreditCardItem[]): DbExpense[] {
  return expenses.filter((e) => {
    if (!isCardPaymentMethod(e.payment_method)) return e.date.startsWith(month);
    const range = cardRange(cardFor(e.payment_method, cards), month);
    return e.date >= range.startDate && e.date <= range.endDate;
  });
}

/** Conta avulsa: lançada antes do vencimento e fora do cartão (o que é do cartão entra na fatura). */
const isScheduledExpense = (e: DbExpense) =>
  Boolean(e.created_at) &&
  Number(e.value) > 0 &&
  !isCardPaymentMethod(e.payment_method) &&
  toYMD(new Date(e.created_at as string)) < e.date;

export function buildBills(
  month: string,
  monthExpenses: DbExpense[],
  cards: CreditCardItem[]
): { bills: UnresolvedBill[]; transfers: UnresolvedBill[] } {
  const invoices = new Map<CreditCardItem, DbExpense[]>();
  monthExpenses.forEach((e) => {
    if (!isCardPaymentMethod(e.payment_method)) return;
    const card = cardFor(e.payment_method, cards);
    invoices.set(card, [...(invoices.get(card) || []), e]);
  });

  const bills: UnresolvedBill[] = [
    ...Array.from(invoices, ([card, items]) => ({
      id: invoicePaymentId(card.id, month),
      kind: 'invoice' as const,
      expenseIds: items.map((e) => e.id),
      description: `Fatura ${card.name}`,
      value: Number(items.reduce((acc, e) => acc + Number(e.value), 0).toFixed(2)),
      dueDate: cardRange(card, month).dueDate,
      owner: card.has_additional_luana ? ('Compartilhado' as const) : card.owner
    })).filter((bill) => bill.value > 0),
    ...monthExpenses.filter(isScheduledExpense).map((e) => ({
      id: `expense:${e.id}`,
      kind: 'expense' as const,
      expenseIds: [e.id],
      description: e.description,
      value: Number(e.value),
      dueDate: e.date,
      owner: e.is_shared ? ('Compartilhado' as const) : (e.user_owner as 'Wesley' | 'Luana')
    }))
  ];

  const transfers: UnresolvedBill[] = Array.from(invoices)
    .filter(([card]) => card.owner === 'Wesley')
    .map(([card, items]) => ({
      id: transferPaymentId(card.id, month),
      kind: 'transfer' as const,
      expenseIds: [],
      description: `Parte da Luana na fatura ${card.name}`,
      value: getLuanaShare(items.map((e) => ({
        value: Number(e.value),
        isShared: e.is_shared,
        isLuana: e.payment_method === 'Cartão Luana' || e.user_owner === 'Luana'
      }))),
      dueDate: cardRange(card, month).dueDate,
      owner: 'Wesley' as const
    }))
    .filter((transfer) => transfer.value > 0);

  return { bills, transfers };
}

/** Conta a pagar ainda não confirmada. */
export interface DueItem {
  id: string;
  title: string;
  value: number;
  dueDate: string;
  owner: string;
}

export function listDueItems(
  month: string,
  bills: Bill[],
  rules: RawRecurringRule[],
  expenses: { id: string; description: string; value: number; installmentGroupId?: string }[]
): DueItem[] {
  const matchedIds = new Set<string>();
  const pendingRules = rules.filter((rule) => {
    if (rule.skipped_months?.includes(month)) return false;
    const matched = findMatchingTransactionForRule(rule, expenses, matchedIds);
    if (matched) matchedIds.add(matched.id);
    return !matched;
  });

  return [
    ...pendingRules.map((rule) => ({
      id: `rule:${rule.id}:${month}`,
      title: String(rule.desc),
      value: Number(rule.ValorEstimado) || 0,
      dueDate: `${month}-${String(Math.min(Number(rule.DiaVencimento) || 10, lastDayOf(month))).padStart(2, '0')}`,
      owner: String(rule.dono || 'Compartilhado')
    })),
    ...bills
      .filter((bill) => !bill.payment && !(bill.kind === 'expense' && matchedIds.has(bill.expenseIds[0])))
      .map(({ id, description, value, dueDate, owner }) => ({ id, title: description, value, dueDate, owner }))
  ].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export const daysUntil = (dueDate: string, today: string) =>
  Math.round((Date.parse(dueDate) - Date.parse(today)) / 86_400_000);

/** Meses a olhar: na virada, inclui o seguinte (contas próximas) e o anterior (recém-vencidas). */
export function getReminderMonths(today: string, daysAhead: number): string[] {
  const monthAt = (days: number) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 7);
  return Array.from(new Set([monthAt(-7), today.slice(0, 7), monthAt(daysAhead)])).filter((month) => month >= MIN_MONTH);
}

export const isFor = (item: DueItem, person: string) => item.owner === person || item.owner === 'Compartilhado';

export const dueLabel = (days: number) => {
  if (days === 0) return 'Vence hoje';
  if (days === 1) return 'Vence amanhã';
  if (days === -1) return 'Venceu ontem';
  return days > 0 ? `Vence em ${days} dias` : `Venceu há ${-days} dias`;
};

/** Dias em que o aparelho é avisado: 3 dias antes, na véspera, no dia e no dia seguinte se não foi paga. */
const PUSH_DAYS = new Set([3, 1, 0, -1]);

export function buildPushMessage(items: DueItem[], today: string): { title: string; body: string } | null {
  const due = items.filter((item) => PUSH_DAYS.has(daysUntil(item.dueDate, today)));
  if (due.length === 0) return null;
  const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  if (due.length === 1) {
    return { title: `${dueLabel(daysUntil(due[0].dueDate, today))}: ${due[0].title}`, body: money(due[0].value) };
  }
  const lines = due.slice(0, 4).map((i) => `${dueLabel(daysUntil(i.dueDate, today))}: ${i.title}, ${money(i.value)}`);
  if (due.length > 4) lines.push(`e mais ${due.length - 4}`);
  return { title: `${due.length} contas para pagar`, body: lines.join('\n') };
}
