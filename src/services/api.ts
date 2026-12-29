import { supabase } from './supabase';
import { addMonths, getInvoiceCycleRange, getLuanaShare, isCardPaymentMethod, toYMD } from '../utils/cardBilling';

// Cache curto em memória para tornar a troca entre abas instantânea
const CACHE_TTL_MS = 30_000;
const responseCache = new Map<string, { expiresAt: number; data: unknown }>();

export function clearApiCache(): void {
  responseCache.clear();
}

function getCached<T>(key: string): T | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    responseCache.delete(key);
    return null;
  }
  return entry.data as T;
}

function setCached(key: string, data: unknown): void {
  responseCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, data });
}

export interface RawExpense {
  ID?: string;
  id?: string;
  Data?: string | Date;
  data?: string | Date;
  /** Quando a compra foi feita. Em parcelas do cartão, Data é o mês em que a parcela é cobrada. */
  dataCompra?: string;
  Descrição?: string;
  desc?: string;
  Valor?: string | number;
  valor?: string | number;
  Tag?: string;
  tag?: string;
  Compartilhado?: boolean | string;
  ['ID Parcelamento']?: string;
  ['Meio de Pagamento']?: string;
  meioPagamento?: string;
  ['Divisão Wesley (%)']?: string | number;
  divisaoWesley?: string | number;
}

export interface RawRecurringRule {
  ID?: string;
  id?: string;
  Descrição?: string;
  desc?: string;
  ValorEstimado?: string | number;
  ['Valor Estimado']?: string | number;
  ['valor estimado']?: string | number;
  DiaVencimento?: string | number;
  ['Dia Vencimento']?: string | number;
  ['dia vencimento']?: string | number;
  DiaRecebimento?: string | number;
  ['Dia Recebimento']?: string | number;
  ['dia recebimento']?: string | number;
  Tipo?: string;
  tipo?: string;
  Dono?: string;
  dono?: string;
  Ativo?: boolean | string | number;
  ativo?: boolean | string | number;
  start_month?: string | null;
  notes?: string | null;
  skipped_months?: string[];
}

interface DbExpense {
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

interface DbIncome {
  id: string;
  user_owner: string;
  date: string;
  description: string;
  value: number;
  tag: string;
  created_at?: string;
}

interface DbRecurringRule {
  id: string;
  rule_type: string;
  description: string;
  estimated_value: number;
  due_day: number;
  owner: string;
  category_type?: string;
  active: boolean;
  start_month?: string | null;
  notes?: string | null;
  skipped_months?: string[] | null;
  created_at?: string;
}

const RECURRING_START_MONTH_LOCAL_KEY = 'finance_recurring_start_month_v1';
const RECURRING_NOTES_LOCAL_KEY = 'finance_recurring_notes_v1';
const RECURRING_SKIPPED_LOCAL_KEY = 'finance_recurring_skipped_months_v1';

function readLocalSkippedMap(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(RECURRING_SKIPPED_LOCAL_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
  } catch {
    return {};
  }
}

function saveLocalSkippedMonths(ruleId: string, months: string[]): void {
  try {
    const map = readLocalSkippedMap();
    const unique = Array.from(new Set(months.filter((m) => /^\d{4}-\d{2}$/.test(m))));
    if (unique.length > 0) {
      map[ruleId] = unique;
    } else {
      delete map[ruleId];
    }
    localStorage.setItem(RECURRING_SKIPPED_LOCAL_KEY, JSON.stringify(map));
  } catch {
    // ignora
  }
}

function resolveSkippedMonths(ruleId: string, dbValue?: string[] | null): string[] {
  if (Array.isArray(dbValue)) {
    return dbValue.filter((m) => /^\d{4}-\d{2}$/.test(m));
  }
  const fromLocal = readLocalSkippedMap()[ruleId] || [];
  return Array.from(new Set(fromLocal));
}

function readLocalNotes(): Record<string, string> {
  try {
    const raw = localStorage.getItem(RECURRING_NOTES_LOCAL_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveLocalNote(ruleId: string, note?: string | null): void {
  try {
    const map = readLocalNotes();
    const clean = (note || '').trim();
    if (clean) {
      map[ruleId] = clean;
    } else {
      delete map[ruleId];
    }
    localStorage.setItem(RECURRING_NOTES_LOCAL_KEY, JSON.stringify(map));
  } catch {
    // ignora
  }
}

function resolveNote(ruleId: string, dbValue?: string | null): string | null {
  if (dbValue && dbValue.trim()) return dbValue.trim();
  const local = readLocalNotes()[ruleId];
  return local && local.trim() ? local.trim() : null;
}

function readLocalStartMonths(): Record<string, string> {
  try {
    const raw = localStorage.getItem(RECURRING_START_MONTH_LOCAL_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveLocalStartMonth(ruleId: string, startMonth?: string | null): void {
  try {
    const map = readLocalStartMonths();
    if (startMonth && /^\d{4}-\d{2}$/.test(startMonth)) {
      map[ruleId] = startMonth;
    } else {
      delete map[ruleId];
    }
    localStorage.setItem(RECURRING_START_MONTH_LOCAL_KEY, JSON.stringify(map));
  } catch {
    // ignora
  }
}

function resolveStartMonth(ruleId: string, dbValue?: string | null): string | null {
  if (dbValue && /^\d{4}-\d{2}$/.test(dbValue)) return dbValue;
  const local = readLocalStartMonths()[ruleId];
  return local && /^\d{4}-\d{2}$/.test(local) ? local : null;
}

/** Pagamento confirmado de uma fatura ou de uma conta avulsa. */
export interface PaymentRecord {
  id: string;
  paid_at: string;
  amount: number;
}

/** Fatura de cartão ou lançamento avulso que precisa ser confirmado quando for pago. */
export interface Bill {
  id: string;
  kind: 'invoice' | 'expense' | 'transfer';
  /** Lançamentos cobertos por este pagamento */
  expenseIds: string[];
  description: string;
  value: number;
  dueDate: string;
  owner: 'Wesley' | 'Luana' | 'Compartilhado';
  payment: PaymentRecord | null;
}

export const invoicePaymentId = (cardId: string, month: string) => `invoice:${cardId}:${month}`;
export const transferPaymentId = (cardId: string, month: string) => `transfer:${cardId}:${month}`;

/** Conta avulsa: lançada antes do vencimento e fora do cartão (o que é do cartão entra na fatura). */
const isScheduledExpense = (e: DbExpense) =>
  Boolean(e.created_at) &&
  Number(e.value) > 0 &&
  !isCardPaymentMethod(e.payment_method) &&
  toYMD(new Date(e.created_at as string)) < e.date;

const isMissingTable = (error: { code?: string }) => error.code === 'PGRST205' || error.code === '42P01';

export async function getPayments(ids: string[]): Promise<Map<string, PaymentRecord>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await supabase.from('payments').select('id, paid_at, amount').in('id', ids);
  if (error) {
    // Antes de rodar supabase/pagamentos.sql nada foi confirmado ainda
    if (isMissingTable(error)) return new Map();
    throw error;
  }
  return new Map(((data || []) as PaymentRecord[]).map((p) => [p.id, { ...p, amount: Number(p.amount) }]));
}

const paymentError = (error: { code?: string; message: string }) =>
  new Error(
    isMissingTable(error)
      ? 'Falta criar a tabela de pagamentos: rode supabase/pagamentos.sql no Supabase.'
      : `Não foi possível salvar o pagamento: ${error.message}`
  );

export async function confirmPayment(id: string, amount: number): Promise<void> {
  const { error } = await supabase
    .from('payments')
    .upsert({ id, amount: Number(amount.toFixed(2)), paid_at: toYMD(new Date()) });
  if (error) throw paymentError(error);
  clearApiCache();
}

export async function undoPayment(id: string): Promise<void> {
  const { error } = await supabase.from('payments').delete().eq('id', id);
  if (error) throw paymentError(error);
  clearApiCache();
}

const installmentNumber = (description: string) => Number(description.match(/\((\d{2})\/\d{2}\)$/)?.[1] || 1);

/** Data original da compra de cada parcela de cartão, pelo id do lançamento. */
async function getPurchaseDates(expenses: DbExpense[]): Promise<Map<string, string>> {
  const installments = expenses.filter((e) => e.installment_group_id && isCardPaymentMethod(e.payment_method));
  if (installments.length === 0) return new Map();

  const groupIds = Array.from(new Set(installments.map((e) => e.installment_group_id as string)));
  const { data, error } = await supabase
    .from('expenses')
    .select('installment_group_id, date, description')
    .in('installment_group_id', groupIds)
    .order('date', { ascending: true });
  if (error) throw error;

  const purchaseByGroup = new Map<string, string>();
  ((data || []) as Pick<DbExpense, 'installment_group_id' | 'date' | 'description'>[]).forEach((row) => {
    const groupId = row.installment_group_id as string;
    if (purchaseByGroup.has(groupId)) return;
    // Importadas começam na parcela da fatura, que já traz a data da compra. Nas demais, se a
    // primeira parcela foi excluída, volta os meses a partir da mais antiga que restou.
    const monthsAfterPurchase = groupId.startsWith('imp_') ? 0 : installmentNumber(row.description) - 1;
    purchaseByGroup.set(groupId, addMonths(row.date, -monthsAfterPurchase));
  });

  return new Map(installments.map((e) => [e.id, purchaseByGroup.get(e.installment_group_id as string) || e.date]));
}

export interface CategoryItem {
  id: string;
  name: string;
  type: 'expense' | 'income';
  active: boolean;
  created_at?: string;
}

export interface CreditCardItem {
  id: string;
  name: string;
  payment_method: string;
  owner: 'Wesley' | 'Luana';
  closing_day: number;
  due_day: number;
  color: string;
  has_additional_luana: boolean;
  anticipate_weekend_closing?: boolean;
  active: boolean;
  created_at?: string;
}

export const DEFAULT_CREDIT_CARDS: CreditCardItem[] = [
  {
    id: 'card_principal_sicredi',
    name: 'Cartão Principal',
    payment_method: 'Cartão Wesley',
    owner: 'Wesley',
    closing_day: 26,
    due_day: 10,
    color: 'emerald',
    has_additional_luana: true,
    anticipate_weekend_closing: true,
    active: true
  }
];

export const DEFAULT_EXPENSE_TAGS = [
  'Alimentação',
  'Supermercado',
  'Moradia',
  'Veículo',
  'Lazer',
  'Saúde',
  'Pets',
  'Investimentos',
  'Educação',
  'Transporte',
  'Outros'
];

export const DEFAULT_INCOME_TAGS = ['Salário', 'Freelance', 'Rendimentos', 'Resgate Investimento', 'Outros'];

export interface RawBudget {
  ID?: string;
  id?: string;
  Tag?: string;
  tag?: string;
  ['Valor Limite']?: string | number;
  valorLimite?: string | number;
  Dono?: string;
  dono?: string;
  Ativo?: boolean | string | number;
  ativo?: boolean | string | number;
  start_month?: string | null;
  notes?: string | null;
  skipped_months?: string[];
}

export interface RawAcerto {
  ID?: string;
  id?: string;
  ['Mes Referencia']?: string;
  mesReferencia?: string;
  ['Valor Acertado']?: string | number;
  valorAcertado?: string | number;
  De?: string;
  de?: string;
  Para?: string;
  para?: string;
  Data?: string | Date;
  data?: string | Date;
  Observacao?: string;
  observacao?: string;
}


interface ApiRequestPayload {
  token: string;
  action: string;
  [key: string]: unknown;
}

export async function request<T = unknown>(
  url: string,
  token: string,
  action: string,
  args: Record<string, unknown> = {}
): Promise<T> {
  if (!url) {
    return { success: true } as T;
  }
  try {
    const payload: ApiRequestPayload = {
      token,
      action,
      ...args
    };
    const response = await fetch(url, {
      method: 'POST',
      mode: 'cors',
      body: JSON.stringify(payload)
    });
    if (!response.ok) {
      throw new Error(`Erro HTTP ${response.status}`);
    }
    return await response.json() as T;
  } catch (error: unknown) {
    console.error(`Erro de API na ação "${action}":`, error);
    return { success: false } as T;
  }
}

/**
 * Validação de conexão simples com o Supabase
 */
export async function testConnection(url?: string, token?: string): Promise<boolean> {
  void url;
  void token;
  try {
    const { error } = await supabase.from('expenses').select('id').limit(1);
    return !error;
  } catch (err) {
    console.error('Erro ao testar conexão com Supabase:', err);
    return false;
  }
}

/**
 * Inicialização (compatibilidade mantida)
 */
export async function initializeSpreadsheet(url?: string, token?: string): Promise<unknown> {
  void url;
  void token;
  return { success: true };
}

/**
 * Adiciona transações em lote no Supabase
 */
export async function addExpenses(
  url: string,
  token: string,
  tabName: string,
  expenses: unknown[][]
): Promise<unknown> {
  void url;
  void token;
  try {
    const isReceivable = tabName.startsWith('Recebimentos');
    const userOwner: 'Wesley' | 'Luana' = tabName.includes('Luana') ? 'Luana' : 'Wesley';

    if (isReceivable) {
      // Recebimentos: [id, date, description, value, tag]
      const rows = expenses.map(exp => ({
        id: String(exp[0]),
        user_owner: userOwner,
        date: String(exp[1]),
        description: String(exp[2]),
        value: Number(exp[3]),
        tag: String(exp[4] || 'Outros')
      }));

      const { error } = await supabase.from('incomes').insert(rows);
      if (error) throw error;
      clearApiCache();
      return { success: true, count: rows.length };
    } else {
      // Despesas: [id, date, description, value, tag, isShared, installmentGroupId, paymentMethod]
      const rows = expenses.map(exp => ({
        id: String(exp[0]),
        user_owner: userOwner,
        date: String(exp[1]),
        description: String(exp[2]),
        value: Number(exp[3]),
        tag: String(exp[4] || 'Outros'),
        is_shared: Boolean(exp[5]),
        installment_group_id: exp[6] ? String(exp[6]) : null,
        payment_method: String(exp[7] || 'Pix')
      }));

      const { error } = await supabase.from('expenses').insert(rows);
      if (error) throw error;
      clearApiCache();
      return { success: true, count: rows.length };
    }
  } catch (error) {
    console.error('Erro ao adicionar despesas:', error);
    throw error;
  }
}

/**
 * Adiciona regra recorrente no Supabase
 */
export async function addRecurringRule(
  url: string,
  token: string,
  rule: unknown[],
  tabName: string = 'Recorrentes'
): Promise<unknown> {
  void url;
  void token;
  try {
    if (tabName === 'Recorrentes Recebimentos') {
      // [id, descricao, valorEstimado, diaRecebimento, dono, ativo, startMonth?, notes?]
      const startMonth = typeof rule[6] === 'string' && /^\d{4}-\d{2}$/.test(rule[6]) ? rule[6] : null;
      const notes = typeof rule[7] === 'string' && rule[7].trim() ? rule[7].trim() : null;
      const baseRow = {
        id: String(rule[0]),
        rule_type: 'income',
        description: String(rule[1]),
        estimated_value: Number(rule[2]),
        due_day: Number(rule[3]),
        owner: String(rule[4] || 'Wesley'),
        active: rule[5] !== false && String(rule[5]) !== 'false'
      };
      saveLocalStartMonth(baseRow.id, startMonth);
      saveLocalNote(baseRow.id, notes);
      const fullRow: Record<string, unknown> = { ...baseRow };
      if (startMonth) fullRow.start_month = startMonth;
      if (notes) fullRow.notes = notes;
      const { error } = await supabase.from('recurring_rules').insert([fullRow]);
      if (error && (String(error.message || '').includes('start_month') || String(error.message || '').includes('notes'))) {
        const { error: retryErr } = await supabase.from('recurring_rules').insert([baseRow]);
        if (retryErr) throw retryErr;
      } else if (error) {
        throw error;
      }
      clearApiCache();
      return { success: true };
    } else {
      // [id, descricao, valorEstimado, diaVencimento, tipo, dono, ativo, startMonth?, notes?]
      const startMonth = typeof rule[7] === 'string' && /^\d{4}-\d{2}$/.test(rule[7]) ? rule[7] : null;
      const notes = typeof rule[8] === 'string' && rule[8].trim() ? rule[8].trim() : null;
      const baseRow = {
        id: String(rule[0]),
        rule_type: 'expense',
        description: String(rule[1]),
        estimated_value: Number(rule[2]),
        due_day: Number(rule[3]),
        category_type: String(rule[4] || 'Fixo'),
        owner: String(rule[5] || 'Compartilhado'),
        active: rule[6] !== false && String(rule[6]) !== 'false'
      };
      saveLocalStartMonth(baseRow.id, startMonth);
      saveLocalNote(baseRow.id, notes);
      const fullRow: Record<string, unknown> = { ...baseRow };
      if (startMonth) fullRow.start_month = startMonth;
      if (notes) fullRow.notes = notes;
      const { error } = await supabase.from('recurring_rules').insert([fullRow]);
      if (error && (String(error.message || '').includes('start_month') || String(error.message || '').includes('notes'))) {
        const { error: retryErr } = await supabase.from('recurring_rules').insert([baseRow]);
        if (retryErr) throw retryErr;
      } else if (error) {
        throw error;
      }
      clearApiCache();
      return { success: true };
    }
  } catch (error) {
    console.error('Erro ao adicionar regra recorrente:', error);
    throw error;
  }
}

/**
 * Atualiza regra recorrente no Supabase
 */
export async function updateRecurringRule(
  url: string,
  token: string,
  ruleId: string,
  updates: {
    description?: string;
    estimated_value?: number;
    due_day?: number;
    owner?: string;
    category_type?: string;
    active?: boolean;
    start_month?: string | null;
    notes?: string | null;
  }
): Promise<{ success: boolean }> {
  void url;
  void token;
  try {
    if ('start_month' in updates) {
      saveLocalStartMonth(ruleId, updates.start_month);
    }
    if ('notes' in updates) {
      saveLocalNote(ruleId, updates.notes);
    }
    const { error } = await supabase
      .from('recurring_rules')
      .update(updates)
      .eq('id', ruleId);
    if (error && (String(error.message || '').includes('start_month') || String(error.message || '').includes('notes'))) {
      const rest = { ...updates };
      if (String(error.message || '').includes('start_month')) delete rest.start_month;
      if (String(error.message || '').includes('notes')) delete rest.notes;
      const { error: retryErr } = await supabase
        .from('recurring_rules')
        .update(rest)
        .eq('id', ruleId);
      if (retryErr) throw retryErr;
    } else if (error) {
      throw error;
    }
    clearApiCache();
    return { success: true };
  } catch (error) {
    console.error('Erro ao atualizar regra recorrente:', error);
    throw error;
  }
}

/**
 * Marca ou desmarca uma regra recorrente como desconsiderada (pulada) apenas em um mês YYYY-MM específico
 */
export async function toggleSkipRecurringMonth(
  ruleId: string,
  month: string,
  currentSkipped: string[],
  skip: boolean
): Promise<{ success: boolean; skippedMonths: string[] }> {
  const next = skip
    ? Array.from(new Set([...currentSkipped, month]))
    : currentSkipped.filter((m) => m !== month);

  saveLocalSkippedMonths(ruleId, next);

  try {
    const { error } = await supabase
      .from('recurring_rules')
      .update({ skipped_months: next })
      .eq('id', ruleId);
    if (error && !String(error.message || '').includes('skipped_months')) {
      throw error;
    }
  } catch (error) {
    console.warn('Não foi possível sincronizar skipped_months no Supabase, salvo localmente:', error);
  }

  clearApiCache();
  return { success: true, skippedMonths: next };
}

/**
 * Exclui regra recorrente no Supabase
 */
export async function deleteRecurringRule(
  url: string,
  token: string,
  ruleId: string
): Promise<{ success: boolean }> {
  void url;
  void token;
  try {
    const { error } = await supabase
      .from('recurring_rules')
      .delete()
      .eq('id', ruleId);
    if (error) throw error;
    clearApiCache();
    return { success: true };
  } catch (error) {
    console.error('Erro ao excluir regra recorrente:', error);
    throw error;
  }
}

export interface MonthlySummary {
  mes: string;
  totalDespesas: number;
  totalRecebimentos: number;
  porTag: Record<string, number>;
  porDono: { Wesley: number; Luana: number };
}

export interface ForecastRecurringRule extends RawRecurringRule {
  mediaUltimasConfirmacoes?: number | null;
}

/**
 * Busca totais agregados (despesas, recebimentos, por tag, por dono) para uma lista de meses YYYY-MM
 */
export async function getMonthlySummaries(
  url: string,
  token: string,
  meses: string[]
): Promise<{ success: boolean; summaries: MonthlySummary[] }> {
  void url;
  void token;
  try {
    if (!meses || meses.length === 0) {
      return { success: true, summaries: [] };
    }

    const sortedMonths = [...meses].sort();
    const minMonth = sortedMonths[0];
    const maxMonth = sortedMonths[sortedMonths.length - 1];
    const startDate = `${minMonth}-01`;

    const [maxY, maxM] = maxMonth.split('-').map(Number);
    const lastDay = new Date(maxY, maxM, 0).getDate();
    const endDate = `${maxMonth}-${String(lastDay).padStart(2, '0')}`;

    const [expensesRes, incomesRes] = await Promise.all([
      supabase
        .from('expenses')
        .select('date, value, tag, user_owner')
        .gte('date', startDate)
        .lte('date', endDate),
      supabase
        .from('incomes')
        .select('date, value, tag, user_owner')
        .gte('date', startDate)
        .lte('date', endDate)
    ]);

    if (expensesRes.error) throw expensesRes.error;
    if (incomesRes.error) throw incomesRes.error;

    const allExpenses = (expensesRes.data || []) as Array<{ date: string; value: number; tag: string; user_owner: string }>;
    const allIncomes = (incomesRes.data || []) as Array<{ date: string; value: number; tag: string; user_owner: string }>;

    const summaries: MonthlySummary[] = meses.map((mes) => {
      const mExpenses = allExpenses.filter((e) => e.date && e.date.startsWith(mes));
      const mIncomes = allIncomes.filter((i) => i.date && i.date.startsWith(mes));

      const totalDespesas = mExpenses.reduce((acc, curr) => acc + (Number(curr.value) || 0), 0);
      const totalRecebimentos = mIncomes.reduce((acc, curr) => acc + (Number(curr.value) || 0), 0);

      const porTag: Record<string, number> = {};
      const porDono: { Wesley: number; Luana: number } = { Wesley: 0, Luana: 0 };

      for (const exp of mExpenses) {
        const val = Number(exp.value) || 0;
        const tag = exp.tag || 'Outros';
        porTag[tag] = (porTag[tag] || 0) + val;

        if (exp.user_owner === 'Luana') {
          porDono.Luana += val;
        } else {
          porDono.Wesley += val;
        }
      }

      return {
        mes,
        totalDespesas,
        totalRecebimentos,
        porTag,
        porDono
      };
    });

    return { success: true, summaries };
  } catch (error) {
    console.error('Erro ao buscar resumos mensais no Supabase:', error);
    return { success: false, summaries: [] };
  }
}

/**
 * Busca os dados agregados necessários para projetar o saldo futuro dentro de um horizonte em dias
 */
export async function getForecastData(
  url: string,
  token: string,
  horizonDays: number
): Promise<{
  success: boolean;
  horizonDays: number;
  saldoRealizado: number;
  recurring: ForecastRecurringRule[];
  recurringReceivables: RawRecurringRule[];
  futureExpenses: RawExpense[];
  futureReceivables: RawExpense[];
}> {
  void url;
  void token;
  try {
    const today = new Date();
    const todayStr = today.toISOString().split('T')[0];

    const endDate = new Date(today);
    endDate.setDate(endDate.getDate() + horizonDays);
    const endDateStr = endDate.toISOString().split('T')[0];

    const curMonthStart = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`;

    const [expensesRes, incomesRes, recurringRes] = await Promise.all([
      supabase
        .from('expenses')
        .select('*')
        .gte('date', curMonthStart)
        .lte('date', endDateStr)
        .order('date', { ascending: true }),
      supabase
        .from('incomes')
        .select('*')
        .gte('date', curMonthStart)
        .lte('date', endDateStr)
        .order('date', { ascending: true }),
      supabase
        .from('recurring_rules')
        .select('*')
        .eq('active', true)
    ]);

    if (expensesRes.error) throw expensesRes.error;
    if (incomesRes.error) throw incomesRes.error;
    if (recurringRes.error) throw recurringRes.error;

    const allExpenses = (expensesRes.data || []) as DbExpense[];
    const allIncomes = (incomesRes.data || []) as DbIncome[];
    const allRules = (recurringRes.data || []) as DbRecurringRule[];

    const pastExpenses = allExpenses.filter((e) => e.date <= todayStr);
    const pastIncomes = allIncomes.filter((i) => i.date <= todayStr);
    const totalPastExp = pastExpenses.reduce((acc, curr) => acc + (Number(curr.value) || 0), 0);
    const totalPastInc = pastIncomes.reduce((acc, curr) => acc + (Number(curr.value) || 0), 0);
    const saldoRealizado = totalPastInc - totalPastExp;

    const futureExpenses: RawExpense[] = allExpenses
      .filter((e) => e.date >= todayStr)
      .map((e) => ({
        ID: e.id,
        id: e.id,
        Data: e.date,
        data: e.date,
        Descrição: e.description,
        desc: e.description,
        Valor: Number(e.value),
        valor: Number(e.value),
        Tag: e.tag,
        tag: e.tag
      }));

    const futureReceivables: RawExpense[] = allIncomes
      .filter((i) => i.date >= todayStr)
      .map((i) => ({
        ID: i.id,
        id: i.id,
        Data: i.date,
        data: i.date,
        Descrição: i.description,
        desc: i.description,
        Valor: Number(i.value),
        valor: Number(i.value),
        Tag: i.tag,
        tag: i.tag
      }));

    const recurring: ForecastRecurringRule[] = allRules
      .filter((r) => r.rule_type === 'expense')
      .map((r) => ({
        ID: r.id,
        id: r.id,
        Descrição: r.description,
        desc: r.description,
        ValorEstimado: Number(r.estimated_value),
        'Valor Estimado': Number(r.estimated_value),
        DiaVencimento: Number(r.due_day),
        'Dia Vencimento': Number(r.due_day),
        Tipo: r.category_type || 'Fixo',
        tipo: r.category_type || 'Fixo',
        Dono: r.owner,
        dono: r.owner,
        Ativo: r.active,
        ativo: r.active
      }));

    const recurringReceivables: RawRecurringRule[] = allRules
      .filter((r) => r.rule_type === 'income')
      .map((r) => ({
        ID: r.id,
        id: r.id,
        Descrição: r.description,
        desc: r.description,
        ValorEstimado: Number(r.estimated_value),
        'Valor Estimado': Number(r.estimated_value),
        DiaRecebimento: Number(r.due_day),
        'Dia Recebimento': Number(r.due_day),
        Dono: r.owner,
        dono: r.owner,
        Ativo: r.active,
        ativo: r.active
      }));

    return {
      success: true,
      horizonDays,
      saldoRealizado,
      recurring,
      recurringReceivables,
      futureExpenses,
      futureReceivables
    };
  } catch (error) {
    console.error('Erro ao buscar dados de previsão no Supabase:', error);
    return {
      success: false,
      horizonDays,
      saldoRealizado: 0,
      recurring: [],
      recurringReceivables: [],
      futureExpenses: [],
      futureReceivables: []
    };
  }
}

/**
 * Busca todos os orçamentos ativos por tag
 */
export async function getBudgets(
  url: string,
  token: string
): Promise<{ success: boolean; budgets: RawBudget[] }> {
  return await request<{ success: boolean; budgets: RawBudget[] }>(url, token, 'getBudgets');
}

/**
 * Adiciona um novo orçamento na aba Orcamentos da planilha
 */
export async function addBudget(
  url: string,
  token: string,
  budget: unknown[]
): Promise<unknown> {
  return await request(url, token, 'addBudget', { budget });
}

/**
 * Atualiza os valores de um orçamento pelo ID
 */
export async function updateBudget(
  url: string,
  token: string,
  id: string,
  budget: unknown[]
): Promise<unknown> {
  return await request(url, token, 'updateBudget', { id, budget });
}

/**
 * Exclui um orçamento pelo ID
 */
export async function deleteBudget(
  url: string,
  token: string,
  id: string
): Promise<unknown> {
  return await request(url, token, 'deleteBudget', { id });
}

/**
 * Busca todos os acertos de contas já registrados
 */
export async function getAcertos(
  url: string,
  token: string
): Promise<{ success: boolean; acertos: RawAcerto[] }> {
  return await request<{ success: boolean; acertos: RawAcerto[] }>(url, token, 'getAcertos');
}

/**
 * Registra um acerto de contas (marca um mês como quitado) na aba Acertos
 */
export async function addAcerto(
  url: string,
  token: string,
  acerto: unknown[]
): Promise<unknown> {
  return await request(url, token, 'addAcerto', { acerto });
}

/**
 * Busca todas as despesas mensais e regras recorrentes consolidadas de um determinado mês YYYY-MM
 */
export async function getMonthData(
  url: string,
  token: string,
  month: string
): Promise<{
  success: boolean;
  recurring: RawRecurringRule[];
  recurringReceivables: RawRecurringRule[];
  wesleyExpenses: RawExpense[];
  luanaExpenses: RawExpense[];
  wesleyReceivables: RawExpense[];
  luanaReceivables: RawExpense[];
  bills: Bill[];
  /** Repasses da Luana pelas faturas que o Wesley paga */
  transfers: Bill[];
}> {
  void url;
  void token;
  const cacheKey = `month:${month}`;
  const cached = getCached<{
    success: boolean;
    recurring: RawRecurringRule[];
    recurringReceivables: RawRecurringRule[];
    wesleyExpenses: RawExpense[];
    luanaExpenses: RawExpense[];
    wesleyReceivables: RawExpense[];
    luanaReceivables: RawExpense[];
    bills: Bill[];
    transfers: Bill[];
  }>(cacheKey);
  if (cached) return cached;

  try {
    const startDate = `${month}-01`;
    const [yStr, mStr] = month.split('-');
    const year = parseInt(yStr, 10);
    const mIndex = parseInt(mStr, 10);
    const lastDay = new Date(year, mIndex, 0).getDate();
    const endDate = `${month}-${String(lastDay).padStart(2, '0')}`;

    // Carrega os cartões cadastrados para respeitar o fechamento real de cada cartão
    const cardsRes = await getCreditCards();
    const activeCards = (cardsRes.cards || []).filter((c) => c.active);
    const defaultCard = activeCards[0] || DEFAULT_CREDIT_CARDS[0];

    const getCardFor = (paymentMethod: string) =>
      activeCards.find(
        (c) => c.payment_method === paymentMethod || (paymentMethod === 'Cartão Luana' && c.has_additional_luana)
      ) || defaultCard;

    const getCardRange = (paymentMethod: string) => {
      const matched = getCardFor(paymentMethod);
      return getInvoiceCycleRange(
        month,
        matched.closing_day ?? 26,
        matched.due_day ?? 10,
        Boolean(matched.anticipate_weekend_closing)
      );
    };

    const allCardRanges = (activeCards.length > 0 ? activeCards : [defaultCard]).map((c) =>
      getInvoiceCycleRange(month, c.closing_day ?? 26, c.due_day ?? 10, Boolean(c.anticipate_weekend_closing))
    );
    const minCardStart = allCardRanges.reduce((min, r) => (r.startDate < min ? r.startDate : min), startDate);
    const maxCardEnd = allCardRanges.reduce((max, r) => (r.endDate > max ? r.endDate : max), endDate);
    const queryStartDate = minCardStart < startDate ? minCardStart : startDate;
    const queryEndDate = maxCardEnd > endDate ? maxCardEnd : endDate;

    const [expensesRes, incomesRes, recurringRes] = await Promise.all([
      supabase
        .from('expenses')
        .select('*')
        .gte('date', queryStartDate)
        .lte('date', queryEndDate)
        .order('date', { ascending: false }),
      supabase
        .from('incomes')
        .select('*')
        .gte('date', startDate)
        .lte('date', endDate)
        .order('date', { ascending: false }),
      supabase
        .from('recurring_rules')
        .select('*')
        .eq('active', true)
    ]);

    if (expensesRes.error) throw expensesRes.error;
    if (incomesRes.error) throw incomesRes.error;
    if (recurringRes.error) throw recurringRes.error;

    const rawExpenses = (expensesRes.data || []) as DbExpense[];
    const allExpenses = rawExpenses.filter((e) => {
      if (isCardPaymentMethod(e.payment_method)) {
        const range = getCardRange(e.payment_method);
        return e.date >= range.startDate && e.date <= range.endDate;
      }
      return e.date >= startDate && e.date <= endDate;
    });
    const allIncomes = (incomesRes.data || []) as DbIncome[];
    const allRecurring = ((recurringRes.data || []) as DbRecurringRule[]).filter((r) => {
      const effectiveStart = resolveStartMonth(r.id, r.start_month);
      return !effectiveStart || month >= effectiveStart;
    });

    const purchaseDates = await getPurchaseDates(allExpenses);

    const mapExpenseToRaw = (e: DbExpense | DbIncome): RawExpense => {
      const exp = e as DbExpense;
      return {
        ID: exp.id,
        id: exp.id,
        Data: exp.date,
        data: exp.date,
        dataCompra: purchaseDates.get(exp.id) || exp.date,
        Descrição: exp.description,
        desc: exp.description,
        Valor: Number(exp.value),
        valor: Number(exp.value),
        Tag: exp.tag,
        tag: exp.tag,
        Compartilhado: exp.is_shared,
        'ID Parcelamento': exp.installment_group_id || '',
        'Meio de Pagamento': exp.payment_method || 'Pix',
        meioPagamento: exp.payment_method || 'Pix'
      };
    };

    const wesleyExpenses = allExpenses
      .filter((e) => e.user_owner === 'Wesley')
      .map(mapExpenseToRaw);

    const luanaExpenses = allExpenses
      .filter((e) => e.user_owner === 'Luana')
      .map(mapExpenseToRaw);

    const wesleyReceivables = allIncomes
      .filter((i) => i.user_owner === 'Wesley')
      .map(mapExpenseToRaw);

    const luanaReceivables = allIncomes
      .filter((i) => i.user_owner === 'Luana')
      .map(mapExpenseToRaw);

    const recurring: RawRecurringRule[] = allRecurring
      .filter((r) => r.rule_type === 'expense')
      .map((r) => ({
        ID: r.id,
        id: r.id,
        Descrição: r.description,
        desc: r.description,
        ValorEstimado: Number(r.estimated_value),
        'Valor Estimado': Number(r.estimated_value),
        DiaVencimento: Number(r.due_day),
        'Dia Vencimento': Number(r.due_day),
        Tipo: r.category_type || 'Fixo',
        tipo: r.category_type || 'Fixo',
        Dono: r.owner,
        dono: r.owner,
        Ativo: r.active,
        ativo: r.active,
        start_month: resolveStartMonth(r.id, r.start_month),
        notes: resolveNote(r.id, r.notes),
        skipped_months: resolveSkippedMonths(r.id, r.skipped_months)
      }));

    const recurringReceivables: RawRecurringRule[] = allRecurring
      .filter((r) => r.rule_type === 'income')
      .map((r) => ({
        ID: r.id,
        id: r.id,
        Descrição: r.description,
        desc: r.description,
        ValorEstimado: Number(r.estimated_value),
        'Valor Estimado': Number(r.estimated_value),
        DiaRecebimento: Number(r.due_day),
        'Dia Recebimento': Number(r.due_day),
        Dono: r.owner,
        dono: r.owner,
        Ativo: r.active,
        ativo: r.active,
        start_month: resolveStartMonth(r.id, r.start_month),
        notes: resolveNote(r.id, r.notes),
        skipped_months: resolveSkippedMonths(r.id, r.skipped_months)
      }));

    const invoices = new Map<CreditCardItem, DbExpense[]>();
    allExpenses.forEach((e) => {
      if (!isCardPaymentMethod(e.payment_method)) return;
      const card = getCardFor(e.payment_method);
      invoices.set(card, [...(invoices.get(card) || []), e]);
    });

    const unresolvedBills: Omit<Bill, 'payment'>[] = [
      ...Array.from(invoices, ([card, items]) => ({
        id: invoicePaymentId(card.id, month),
        kind: 'invoice' as const,
        expenseIds: items.map((e) => e.id),
        description: `Fatura ${card.name}`,
        value: Number(items.reduce((acc, e) => acc + Number(e.value), 0).toFixed(2)),
        dueDate: getCardRange(card.payment_method).dueDate,
        owner: card.has_additional_luana ? ('Compartilhado' as const) : card.owner
      })).filter((bill) => bill.value > 0),
      ...allExpenses.filter(isScheduledExpense).map((e) => ({
        id: `expense:${e.id}`,
        kind: 'expense' as const,
        expenseIds: [e.id],
        description: e.description,
        value: Number(e.value),
        dueDate: e.date,
        owner: e.is_shared ? ('Compartilhado' as const) : (e.user_owner as 'Wesley' | 'Luana')
      }))
    ];
    const unresolvedTransfers: Omit<Bill, 'payment'>[] = Array.from(invoices)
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
        dueDate: getCardRange(card.payment_method).dueDate,
        owner: 'Wesley' as const
      }))
      .filter((transfer) => transfer.value > 0);

    const payments = await getPayments([...unresolvedBills, ...unresolvedTransfers].map((bill) => bill.id));
    const resolve = (list: Omit<Bill, 'payment'>[]): Bill[] => list
      .map((bill) => ({ ...bill, payment: payments.get(bill.id) || null }))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const bills = resolve(unresolvedBills);
    const transfers = resolve(unresolvedTransfers);

    const result = {
      success: true,
      recurring,
      recurringReceivables,
      wesleyExpenses,
      luanaExpenses,
      wesleyReceivables,
      luanaReceivables,
      bills,
      transfers
    };
    setCached(cacheKey, result);
    return result;
  } catch (error) {
    console.error('Erro ao buscar dados do mês:', error);
    throw error;
  }
}

/**
 * Busca os itens de uma fatura de cartão pelo mês de vencimento (YYYY-MM),
 * respeitando o ciclo de fechamento e vencimento do cartão.
 * Aceita um único payment_method ou uma lista (ex: ['Cartão Wesley', 'Cartão Luana'] para cartão com adicional).
 */
export async function getCardInvoiceExpenses(
  dueMonth: string,
  paymentMethodOrList: string | string[],
  closingDay: number = 26,
  dueDay: number = 10,
  anticipateWeekend: boolean = false
): Promise<{
  success: boolean;
  wesleyExpenses: RawExpense[];
  luanaExpenses: RawExpense[];
}> {
  const methods = Array.isArray(paymentMethodOrList) ? paymentMethodOrList : [paymentMethodOrList];
  const cacheKey = `card:${dueMonth}:${methods.join('|')}:${closingDay}:${dueDay}:${anticipateWeekend}`;
  const cached = getCached<{
    success: boolean;
    wesleyExpenses: RawExpense[];
    luanaExpenses: RawExpense[];
  }>(cacheKey);
  if (cached) return cached;

  try {
    const { startDate, endDate } = getInvoiceCycleRange(dueMonth, closingDay, dueDay, anticipateWeekend);

    const { data, error } = await supabase
      .from('expenses')
      .select('*')
      .in('payment_method', methods)
      .gte('date', startDate)
      .lte('date', endDate)
      .order('date', { ascending: false });

    if (error) throw error;

    const allExpenses = (data || []) as DbExpense[];
    const purchaseDates = await getPurchaseDates(allExpenses);

    const mapExpenseToRaw = (exp: DbExpense): RawExpense => ({
      ID: exp.id,
      id: exp.id,
      Data: exp.date,
      data: exp.date,
      dataCompra: purchaseDates.get(exp.id) || exp.date,
      Descrição: exp.description,
      desc: exp.description,
      Valor: Number(exp.value),
      valor: Number(exp.value),
      Tag: exp.tag,
      tag: exp.tag,
      Compartilhado: exp.is_shared,
      'ID Parcelamento': exp.installment_group_id || '',
      'Meio de Pagamento': exp.payment_method || 'Pix',
      meioPagamento: exp.payment_method || 'Pix'
    });

    const result = {
      success: true,
      wesleyExpenses: allExpenses.filter((e) => e.user_owner === 'Wesley').map(mapExpenseToRaw),
      luanaExpenses: allExpenses.filter((e) => e.user_owner === 'Luana').map(mapExpenseToRaw)
    };
    setCached(cacheKey, result);
    return result;
  } catch (error) {
    console.error('Erro ao buscar fatura do cartão:', error);
    throw error;
  }
}

/**
 * Exclui uma despesa ou receita por ID
 */
export async function deleteExpense(
  url: string,
  token: string,
  tabName: string,
  id: string
): Promise<unknown> {
  void url;
  void token;
  try {
    const table = tabName.startsWith('Recebimentos') ? 'incomes' : 'expenses';
    const { error } = await supabase.from(table).delete().eq('id', id);
    if (error) throw error;
    clearApiCache();
    return { success: true };
  } catch (error) {
    console.error('Erro ao excluir:', error);
    throw error;
  }
}

/**
 * Atualiza os valores de uma despesa ou receita por ID
 */
export async function updateExpense(
  url: string,
  token: string,
  tabName: string,
  id: string,
  expense: unknown[]
): Promise<unknown> {
  void url;
  void token;
  try {
    const isReceivable = tabName.startsWith('Recebimentos');
    if (isReceivable) {
      // [id, date, description, value, tag]
      const { error } = await supabase.from('incomes').update({
        date: String(expense[1]),
        description: String(expense[2]),
        value: Number(expense[3]),
        tag: String(expense[4])
      }).eq('id', id);
      if (error) throw error;
    } else {
      // [id, date, description, value, tag, isShared, installmentGroupId, paymentMethod]
      const { error } = await supabase.from('expenses').update({
        date: String(expense[1]),
        description: String(expense[2]),
        value: Number(expense[3]),
        tag: String(expense[4]),
        is_shared: Boolean(expense[5]),
        installment_group_id: expense[6] ? String(expense[6]) : null,
        payment_method: String(expense[7] || 'Pix')
      }).eq('id', id);
      if (error) throw error;
    }
    clearApiCache();
    return { success: true };
  } catch (error) {
    console.error('Erro ao atualizar:', error);
    throw error;
  }
}

/**
 * Exclui em lote parcelas futuras vinculadas a um ID de parcelamento
 */
export async function deleteInstallments(
  url: string,
  token: string,
  tabName: string,
  installmentGroupId: string,
  baseDate: string
): Promise<unknown> {
  void url;
  void token;
  void tabName;
  try {
    const { error } = await supabase
      .from('expenses')
      .delete()
      .eq('installment_group_id', installmentGroupId)
      .gte('date', baseDate);

    if (error) throw error;
    clearApiCache();
    return { success: true };
  } catch (error) {
    console.error('Erro ao excluir parcelas:', error);
    throw error;
  }
}

/**
 * Atualiza em lote campos de parcelas futuras vinculadas a um ID de parcelamento
 */
export async function updateInstallments(
  url: string,
  token: string,
  tabName: string,
  installmentGroupId: string,
  baseDate: string,
  updatedFields: {
    Descrição?: string;
    Valor?: number;
    Tag?: string;
    Compartilhado?: boolean;
    ['Meio de Pagamento']?: string;
    meioPagamento?: string;
    ['Divisão Wesley (%)']?: number;
    divisaoWesley?: number;
  }
): Promise<unknown> {
  void url;
  void token;
  void tabName;
  try {
    const { data: rows, error: fetchErr } = await supabase
      .from('expenses')
      .select('*')
      .eq('installment_group_id', installmentGroupId)
      .gte('date', baseDate);

    if (fetchErr) throw fetchErr;

    const typedRows = (rows || []) as DbExpense[];
    const updates = typedRows.map(async (row) => {
      const payload: Partial<DbExpense> = {};
      if (updatedFields.Descrição !== undefined) {
        const match = String(row.description).match(/\((\d{2}\/\d{2})\)$/);
        payload.description = match
          ? `${updatedFields.Descrição} (${match[1]})`
          : updatedFields.Descrição;
      }
      if (updatedFields.Valor !== undefined) {
        payload.value = Number(updatedFields.Valor);
      }
      if (updatedFields.Tag !== undefined) {
        payload.tag = updatedFields.Tag;
      }
      if (updatedFields.Compartilhado !== undefined) {
        payload.is_shared = updatedFields.Compartilhado;
      }
      const payment = updatedFields['Meio de Pagamento'] || updatedFields.meioPagamento;
      if (payment !== undefined) {
        payload.payment_method = payment;
      }

      return supabase.from('expenses').update(payload).eq('id', row.id);
    });

    await Promise.all(updates);
    clearApiCache();
    return { success: true };
  } catch (error) {
    console.error('Erro ao atualizar parcelas:', error);
    throw error;
  }
}

/**
 * Lista categorias (tags) cadastradas no Supabase com fallback para as padrão
 */
export async function getCategories(): Promise<{
  success: boolean;
  categories: CategoryItem[];
  fromFallback?: boolean;
}> {
  const cacheKey = 'categories:all';
  const cached = getCached<{ success: boolean; categories: CategoryItem[]; fromFallback?: boolean }>(cacheKey);
  if (cached) return cached;

  try {
    const { data, error } = await supabase
      .from('categories')
      .select('*')
      .order('name', { ascending: true });

    if (error) throw error;

    const rows = (data || []) as CategoryItem[];
    if (rows.length === 0) {
      const fallback: CategoryItem[] = [
        ...DEFAULT_EXPENSE_TAGS.map((name, i) => ({
          id: `default_exp_${i}`,
          name,
          type: 'expense' as const,
          active: true
        })),
        ...DEFAULT_INCOME_TAGS.map((name, i) => ({
          id: `default_inc_${i}`,
          name,
          type: 'income' as const,
          active: true
        }))
      ];
      return { success: true, categories: fallback, fromFallback: true };
    }

    const result = { success: true, categories: rows, fromFallback: false };
    setCached(cacheKey, result);
    return result;
  } catch (error) {
    console.warn('Tabela categories indisponível no Supabase, usando categorias padrão:', error);
    const fallback: CategoryItem[] = [
      ...DEFAULT_EXPENSE_TAGS.map((name, i) => ({
        id: `default_exp_${i}`,
        name,
        type: 'expense' as const,
        active: true
      })),
      ...DEFAULT_INCOME_TAGS.map((name, i) => ({
        id: `default_inc_${i}`,
        name,
        type: 'income' as const,
        active: true
      }))
    ];
    return { success: false, categories: fallback, fromFallback: true };
  }
}

/**
 * Adiciona uma nova categoria (tag) no Supabase
 */
export async function addCategory(
  name: string,
  type: 'expense' | 'income'
): Promise<{ success: boolean; category?: CategoryItem }> {
  const cleanName = name.trim();
  const id = `cat_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const row: CategoryItem = {
    id,
    name: cleanName,
    type,
    active: true
  };
  const { error } = await supabase.from('categories').insert([row]);
  if (error) throw error;
  clearApiCache();
  return { success: true, category: row };
}

/**
 * Ativa ou inativa uma categoria (tag) no Supabase
 */
export async function toggleCategoryActive(
  id: string,
  active: boolean
): Promise<{ success: boolean }> {
  const { error } = await supabase
    .from('categories')
    .update({ active })
    .eq('id', id);
  if (error) throw error;
  clearApiCache();
  return { success: true };
}

/**
 * Renomeia uma categoria (tag) no Supabase
 */
export async function updateCategoryName(
  id: string,
  name: string
): Promise<{ success: boolean }> {
  const { error } = await supabase
    .from('categories')
    .update({ name: name.trim() })
    .eq('id', id);
  if (error) throw error;
  clearApiCache();
  return { success: true };
}

/**
 * Lista cartões de crédito cadastrados no Supabase com fallback para o cartão principal
 */
export async function getCreditCards(): Promise<{
  success: boolean;
  cards: CreditCardItem[];
  fromFallback?: boolean;
}> {
  const cacheKey = 'credit_cards:all';
  const cached = getCached<{ success: boolean; cards: CreditCardItem[]; fromFallback?: boolean }>(cacheKey);
  if (cached) return cached;

  try {
    const { data, error } = await supabase
      .from('credit_cards')
      .select('*')
      .order('created_at', { ascending: true });

    if (error) throw error;

    const rows = (data || []) as CreditCardItem[];
    if (rows.length === 0) {
      return { success: true, cards: DEFAULT_CREDIT_CARDS, fromFallback: true };
    }

    const result = { success: true, cards: rows, fromFallback: false };
    setCached(cacheKey, result);
    return result;
  } catch (error) {
    console.warn('Tabela credit_cards indisponível no Supabase, usando cartão padrão:', error);
    return { success: false, cards: DEFAULT_CREDIT_CARDS, fromFallback: true };
  }
}

/**
 * Cadastra um novo cartão de crédito no Supabase
 */
export async function addCreditCard(payload: {
  name: string;
  owner: 'Wesley' | 'Luana';
  closing_day: number;
  due_day: number;
  color: string;
  has_additional_luana?: boolean;
  anticipate_weekend_closing?: boolean;
}): Promise<{ success: boolean; card?: CreditCardItem }> {
  const cleanName = payload.name.trim();
  const id = `card_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const paymentMethod = cleanName.toLowerCase().startsWith('cartão') || cleanName.toLowerCase().startsWith('cartao')
    ? cleanName
    : `Cartão ${cleanName}`;

  const row: CreditCardItem = {
    id,
    name: cleanName,
    payment_method: paymentMethod,
    owner: payload.owner,
    closing_day: payload.closing_day,
    due_day: payload.due_day,
    color: payload.color || 'slate',
    has_additional_luana: Boolean(payload.has_additional_luana),
    anticipate_weekend_closing: Boolean(payload.anticipate_weekend_closing),
    active: true
  };

  const { error } = await supabase.from('credit_cards').insert([row]);
  if (error) throw error;
  clearApiCache();
  return { success: true, card: row };
}

/**
 * Atualiza configurações de um cartão de crédito
 */
export async function updateCreditCard(
  id: string,
  updates: Partial<Pick<CreditCardItem, 'name' | 'owner' | 'closing_day' | 'due_day' | 'color' | 'has_additional_luana' | 'anticipate_weekend_closing' | 'active'>>
): Promise<{ success: boolean }> {
  const { error } = await supabase
    .from('credit_cards')
    .update(updates)
    .eq('id', id);
  if (error) throw error;
  clearApiCache();
  return { success: true };
}

/**
 * Retorna a lista de opções de Meio de Pagamento disponíveis (Pix, Boleto + cartões ativos)
 */
export function buildPaymentMethodOptions(cards: CreditCardItem[]): string[] {
  const activeCards = cards.filter((c) => c.active);
  const methods: string[] = ['Pix'];
  activeCards.forEach((card) => {
    if (!methods.includes(card.payment_method)) {
      methods.push(card.payment_method);
    }
    if (card.has_additional_luana && !methods.includes('Cartão Luana')) {
      methods.push('Cartão Luana');
    }
  });
  methods.push('Boleto');
  return methods;
}

export interface ReserveSettings {
  id: string;
  name: string;
  initial_balance: number;
  target_goal: number;
  annual_yield: number;
}

const RESERVE_SETTINGS_LOCAL_KEY = 'finance_reserve_settings_v1';
const LEGACY_INITIAL_BALANCE_KEY = 'finance_investments_initial_balance_v1';

const DEFAULT_RESERVE_SETTINGS: ReserveSettings = {
  id: 'default',
  name: 'Reserva de Emergência',
  initial_balance: 0,
  target_goal: 0,
  annual_yield: 10
};

function readLocalReserveSettings(): ReserveSettings {
  try {
    const raw = localStorage.getItem(RESERVE_SETTINGS_LOCAL_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ReserveSettings>;
      return {
        id: 'default',
        name: parsed.name || DEFAULT_RESERVE_SETTINGS.name,
        initial_balance: Number(parsed.initial_balance) || 0,
        target_goal: Number(parsed.target_goal) || 0,
        annual_yield: parsed.annual_yield !== undefined ? Number(parsed.annual_yield) : 10
      };
    }
    const legacy = localStorage.getItem(LEGACY_INITIAL_BALANCE_KEY);
    if (legacy) {
      return {
        ...DEFAULT_RESERVE_SETTINGS,
        initial_balance: parseFloat(legacy) || 0
      };
    }
  } catch {
    // ignora erro de leitura local
  }
  return { ...DEFAULT_RESERVE_SETTINGS };
}

function writeLocalReserveSettings(settings: ReserveSettings): void {
  try {
    localStorage.setItem(RESERVE_SETTINGS_LOCAL_KEY, JSON.stringify(settings));
  } catch {
    // ignora erro de quota
  }
}

/**
 * Busca a configuração da Reserva (saldo inicial já acumulado, meta e rendimento padrão)
 * no Supabase, com fallback automático para localStorage caso a tabela ainda não exista.
 */
export async function getReserveSettings(): Promise<{
  success: boolean;
  settings: ReserveSettings;
  fromFallback: boolean;
}> {
  const cacheKey = 'reserve:settings';
  const cached = getCached<{ success: boolean; settings: ReserveSettings; fromFallback: boolean }>(cacheKey);
  if (cached) return cached;

  try {
    const { data, error } = await supabase
      .from('reserve_settings')
      .select('id, name, initial_balance, target_goal, annual_yield')
      .eq('id', 'default')
      .maybeSingle();

    if (error) throw error;

    if (data) {
      const settings: ReserveSettings = {
        id: 'default',
        name: String(data.name || DEFAULT_RESERVE_SETTINGS.name),
        initial_balance: Number(data.initial_balance) || 0,
        target_goal: Number(data.target_goal) || 0,
        annual_yield: data.annual_yield !== undefined && data.annual_yield !== null ? Number(data.annual_yield) : 10
      };
      writeLocalReserveSettings(settings);
      const res = { success: true, settings, fromFallback: false };
      setCached(cacheKey, res);
      return res;
    }

    const local = readLocalReserveSettings();
    const res = { success: true, settings: local, fromFallback: false };
    setCached(cacheKey, res);
    return res;
  } catch (error) {
    console.warn('Tabela reserve_settings indisponível no Supabase, usando fallback local:', error);
    return {
      success: false,
      settings: readLocalReserveSettings(),
      fromFallback: true
    };
  }
}

/**
 * Salva ou atualiza a configuração da Reserva no Supabase (e espelha no localStorage).
 */
export async function saveReserveSettings(
  updates: Partial<Omit<ReserveSettings, 'id'>>
): Promise<{ success: boolean; settings: ReserveSettings; syncedToCloud: boolean }> {
  const current = readLocalReserveSettings();
  const next: ReserveSettings = {
    id: 'default',
    name: updates.name !== undefined ? updates.name.trim() || DEFAULT_RESERVE_SETTINGS.name : current.name,
    initial_balance: updates.initial_balance !== undefined ? Math.max(0, Number(updates.initial_balance) || 0) : current.initial_balance,
    target_goal: updates.target_goal !== undefined ? Math.max(0, Number(updates.target_goal) || 0) : current.target_goal,
    annual_yield: updates.annual_yield !== undefined ? Math.max(0, Number(updates.annual_yield) || 0) : current.annual_yield
  };

  writeLocalReserveSettings(next);

  try {
    const { error } = await supabase
      .from('reserve_settings')
      .upsert(
        {
          id: 'default',
          name: next.name,
          initial_balance: next.initial_balance,
          target_goal: next.target_goal,
          annual_yield: next.annual_yield,
          updated_at: new Date().toISOString()
        },
        { onConflict: 'id' }
      );

    if (error) throw error;
    clearApiCache();
    return { success: true, settings: next, syncedToCloud: true };
  } catch (error) {
    console.warn('Não foi possível sincronizar reserve_settings no Supabase, salvo localmente:', error);
    clearApiCache();
    return { success: true, settings: next, syncedToCloud: false };
  }
}

export interface InvestmentMovement {
  id: string;
  date: string;
  description: string;
  value: number;
  kind: 'aporte' | 'resgate';
  owner: string;
  tag: string;
}

export interface RecurringReserveRule {
  id: string;
  description: string;
  estimated_value: number;
  due_day: number;
  owner: string;
}

/**
 * Busca todos os aportes (despesas com tag Investimentos/Reserva ou descrição Guardar) e resgates
 * + regras recorrentes de investimento/reserva para cálculo de acumulado, previsto e projeção.
 */
export async function getInvestmentsData(): Promise<{
  success: boolean;
  movements: InvestmentMovement[];
  recurringRules: RecurringReserveRule[];
  totalAportes: number;
  totalResgates: number;
  netAccumulated: number;
  monthlyAverageRealized: number;
  recurringMonthlyTarget: number;
}> {
  const cacheKey = 'investments:summary';
  const cached = getCached<{
    success: boolean;
    movements: InvestmentMovement[];
    recurringRules: RecurringReserveRule[];
    totalAportes: number;
    totalResgates: number;
    netAccumulated: number;
    monthlyAverageRealized: number;
    recurringMonthlyTarget: number;
  }>(cacheKey);
  if (cached) return cached;

  try {
    const [aportesRes, resgatesRes, rulesRes] = await Promise.all([
      supabase
        .from('expenses')
        .select('id, date, description, value, user_owner, tag')
        .or('tag.ilike.%Investimento%,tag.ilike.%Reserva%,description.ilike.%Guardar%')
        .order('date', { ascending: false }),
      supabase
        .from('incomes')
        .select('id, date, description, value, user_owner, tag')
        .ilike('tag', '%Resgate%')
        .order('date', { ascending: false }),
      supabase
        .from('recurring_rules')
        .select('id, description, estimated_value, due_day, owner, category_type, active')
        .eq('active', true)
        .eq('rule_type', 'expense')
    ]);

    if (aportesRes.error) throw aportesRes.error;
    if (resgatesRes.error) throw resgatesRes.error;
    if (rulesRes.error) throw rulesRes.error;

    const aportes: InvestmentMovement[] = (aportesRes.data || []).map((row) => ({
      id: String(row.id),
      date: String(row.date || ''),
      description: String(row.description || 'Aporte'),
      value: Math.abs(Number(row.value) || 0),
      kind: 'aporte',
      owner: String(row.user_owner || 'Wesley'),
      tag: String(row.tag || 'Investimentos')
    }));

    const resgates: InvestmentMovement[] = (resgatesRes.data || []).map((row) => ({
      id: String(row.id),
      date: String(row.date || ''),
      description: String(row.description || 'Resgate'),
      value: Math.abs(Number(row.value) || 0),
      kind: 'resgate',
      owner: String(row.user_owner || 'Wesley'),
      tag: String(row.tag || 'Resgate Investimento')
    }));

    const movements = [...aportes, ...resgates].sort((a, b) => b.date.localeCompare(a.date));
    const totalAportes = aportes.reduce((acc, m) => acc + m.value, 0);
    const totalResgates = resgates.reduce((acc, m) => acc + m.value, 0);
    const netAccumulated = totalAportes - totalResgates;

    // Média mensal líquida considerando os meses distintos que tiveram movimentação
    const distinctMonths = new Set(movements.map((m) => m.date.substring(0, 7)).filter(Boolean));
    const monthlyAverageRealized = distinctMonths.size > 0
      ? Math.max(0, netAccumulated / distinctMonths.size)
      : 0;

    const recurringRules: RecurringReserveRule[] = (rulesRes.data || [])
      .filter((r) => {
        const cat = String(r.category_type || '').toLowerCase();
        const desc = String(r.description || '').toLowerCase();
        return cat.includes('invest') || desc.includes('guardar') || desc.includes('reserva') || desc.includes('invest');
      })
      .map((r) => ({
        id: String(r.id),
        description: String(r.description || 'Guardar'),
        estimated_value: Number(r.estimated_value) || 0,
        due_day: Number(r.due_day) || 5,
        owner: String(r.owner || 'Compartilhado')
      }));

    const recurringMonthlyTarget = recurringRules.reduce((acc, r) => acc + r.estimated_value, 0);

    const result = {
      success: true,
      movements,
      recurringRules,
      totalAportes,
      totalResgates,
      netAccumulated,
      monthlyAverageRealized,
      recurringMonthlyTarget
    };
    setCached(cacheKey, result);
    return result;
  } catch (error) {
    console.error('Erro ao buscar dados de investimentos:', error);
    return {
      success: false,
      movements: [],
      recurringRules: [],
      totalAportes: 0,
      totalResgates: 0,
      netAccumulated: 0,
      monthlyAverageRealized: 0,
      recurringMonthlyTarget: 0
    };
  }
}

// ============================================================
// CUPOM FISCAL (NFC-e) & ITENS DE MERCADO
// ============================================================

export interface ParsedNfceItem {
  code: string;
  description: string;
  ncm: string | null;
  quantity: number;
  unit: string;
  unitPrice: number;
  totalPrice: number;
  itemCategory?: string;
}

export interface ParsedNfceReceipt {
  accessKey: string;
  storeName: string;
  storeCnpj: string;
  issuedDate: string;
  issuedAtLabel: string;
  grossTotal: number;
  discountTotal: number;
  netTotal: number;
  paymentLabel: string;
  itemCount: number;
  items: ParsedNfceItem[];
}

export interface MarketItemRecord {
  id: string;
  receipt_id: string;
  expense_id: string;
  purchased_at: string;
  store_name: string;
  store_origin: string;
  product_code: string;
  description: string;
  ncm: string | null;
  quantity: number;
  unit: string;
  unit_price: number;
  total_price: number;
  item_category: string;
}

export interface ReceiptRecord {
  id: string;
  expense_id: string;
  access_key: string;
  store_name: string;
  store_cnpj: string;
  store_origin: string;
  issued_at: string;
  gross_total: number;
  discount_total: number;
  net_total: number;
  item_count: number;
  raw_url: string;
}

const ITEM_MEMORY_LOCAL_KEY = 'finance_item_category_memory_v1';

/**
 * Consulta o endpoint /api/nfce para extrair dados e itens de um QR Code da SEFAZ.
 */
export async function fetchNfceFromQrUrl(qrUrl: string): Promise<{
  success: boolean;
  receipt?: ParsedNfceReceipt;
  error?: string;
}> {
  try {
    const resp = await fetch('/api/nfce', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: qrUrl.trim() })
    });
    const data = await resp.json() as {
      success: boolean;
      receipt?: ParsedNfceReceipt;
      error?: string;
    };
    if (!resp.ok || !data.success) {
      return { success: false, error: data.error || 'Não foi possível ler o cupom fiscal.' };
    }
    return data;
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Erro de conexão ao consultar cupom.'
    };
  }
}

/**
 * Carrega o mapa de aprendizado de categorias por produto (Supabase + fallback local).
 */
export async function getItemCategoryMemory(): Promise<Record<string, string>> {
  let localMap: Record<string, string> = {};
  try {
    const raw = localStorage.getItem(ITEM_MEMORY_LOCAL_KEY);
    if (raw) localMap = JSON.parse(raw) as Record<string, string>;
  } catch {
    // ignora
  }

  try {
    const { data, error } = await supabase
      .from('item_category_rules')
      .select('normalized_key, category');

    if (error) throw error;
    const merged: Record<string, string> = { ...localMap };
    (data || []).forEach((row) => {
      if (row.normalized_key && row.category) {
        merged[String(row.normalized_key)] = String(row.category);
      }
    });
    try {
      localStorage.setItem(ITEM_MEMORY_LOCAL_KEY, JSON.stringify(merged));
    } catch {
      // ignora
    }
    return merged;
  } catch {
    return localMap;
  }
}

/**
 * Salva regras aprendidas (produto normalizado -> categoria) no Supabase e localStorage.
 */
export async function saveItemCategoryRules(
  rules: { normalized_key: string; category: string }[]
): Promise<void> {
  if (rules.length === 0) return;

  try {
    const existing = await getItemCategoryMemory();
    rules.forEach((r) => {
      if (r.normalized_key) existing[r.normalized_key] = r.category;
    });
    localStorage.setItem(ITEM_MEMORY_LOCAL_KEY, JSON.stringify(existing));
  } catch {
    // ignora
  }

  try {
    const rows = rules
      .filter((r) => r.normalized_key && r.category)
      .map((r) => ({
        normalized_key: r.normalized_key,
        category: r.category,
        updated_at: new Date().toISOString()
      }));
    if (rows.length > 0) {
      await supabase
        .from('item_category_rules')
        .upsert(rows, { onConflict: 'normalized_key' });
    }
  } catch (err) {
    console.warn('Tabela item_category_rules indisponível no Supabase, mantido localmente:', err);
  }
}

/**
 * Verifica se a chave de 44 dígitos do cupom já foi escaneada antes.
 */
export async function checkReceiptExists(accessKey: string): Promise<boolean> {
  if (!accessKey) return false;
  try {
    const { data, error } = await supabase
      .from('receipts')
      .select('id')
      .eq('access_key', accessKey)
      .maybeSingle();
    if (error) return false;
    return Boolean(data);
  } catch {
    return false;
  }
}

/**
 * Salva 1 lançamento consolidado em `expenses` + cabeçalho em `receipts` + itens detalhados em `market_items`.
 */
export async function saveReceiptWithExpense(params: {
  currentUser: 'Wesley' | 'Luana';
  storeOrigin: string;
  expenseTag: string;
  paymentMethod: string;
  isShared: boolean;
  wesleySplit: number;
  rawUrl: string;
  receipt: ParsedNfceReceipt;
  classifiedItems: (ParsedNfceItem & { itemCategory: string })[];
  learnedRules: { normalized_key: string; category: string }[];
}): Promise<{ success: boolean; expenseId: string; receiptSaved: boolean }> {
  const {
    currentUser,
    storeOrigin,
    expenseTag,
    paymentMethod,
    isShared,
    wesleySplit,
    rawUrl,
    receipt,
    classifiedItems,
    learnedRules
  } = params;

  const expenseId = `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const receiptId = `rcpt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

  // 1. Grava 1 único lançamento consolidado em expenses
  await addExpenses('', '', `Despesas [${currentUser}]`, [[
    expenseId,
    receipt.issuedDate,
    receipt.storeName,
    receipt.netTotal,
    expenseTag,
    isShared,
    '',
    paymentMethod,
    isShared ? wesleySplit : ''
  ]]);

  // 2. Grava cabeçalho do cupom e itens detalhados na tabela de mercado
  let receiptSaved = false;
  try {
    const { error: rcptError } = await supabase.from('receipts').insert([{
      id: receiptId,
      expense_id: expenseId,
      access_key: receipt.accessKey || receiptId,
      store_name: receipt.storeName,
      store_cnpj: receipt.storeCnpj,
      store_origin: storeOrigin,
      issued_at: receipt.issuedDate,
      gross_total: receipt.grossTotal,
      discount_total: receipt.discountTotal,
      net_total: receipt.netTotal,
      item_count: classifiedItems.length,
      raw_url: rawUrl
    }]);

    if (rcptError) throw rcptError;

    const itemRows = classifiedItems.map((item, idx) => ({
      id: `mitem_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
      receipt_id: receiptId,
      expense_id: expenseId,
      purchased_at: receipt.issuedDate,
      store_name: receipt.storeName,
      store_origin: storeOrigin,
      product_code: item.code || '',
      description: item.description,
      ncm: item.ncm || null,
      quantity: item.quantity || 1,
      unit: item.unit || 'UN',
      unit_price: item.unitPrice || 0,
      total_price: item.totalPrice || 0,
      item_category: item.itemCategory || 'Outros'
    }));

    if (itemRows.length > 0) {
      const { error: itemsError } = await supabase.from('market_items').insert(itemRows);
      if (itemsError) throw itemsError;
    }

    receiptSaved = true;
  } catch (err) {
    console.warn('Tabelas receipts/market_items indisponíveis no Supabase (despesa principal foi salva):', err);
  }

  // 3. Salva regras aprendidas
  if (learnedRules.length > 0) {
    await saveItemCategoryRules(learnedRules);
  }

  clearApiCache();
  return { success: true, expenseId, receiptSaved };
}

/**
 * Busca os itens de mercado e cupons escaneados para análise de onde o gasto está pesando.
 */
export async function getMarketAnalytics(month?: string): Promise<{
  success: boolean;
  receipts: ReceiptRecord[];
  items: MarketItemRecord[];
  byCategory: { category: string; total: number; count: number; percentage: number }[];
  totalSpent: number;
  tableMissing?: boolean;
}> {
  const cacheKey = `market:analytics:${month || 'all'}`;
  const cached = getCached<{
    success: boolean;
    receipts: ReceiptRecord[];
    items: MarketItemRecord[];
    byCategory: { category: string; total: number; count: number; percentage: number }[];
    totalSpent: number;
    tableMissing?: boolean;
  }>(cacheKey);
  if (cached) return cached;

  try {
    let itemsQuery = supabase
      .from('market_items')
      .select('*')
      .order('purchased_at', { ascending: false });

    let receiptsQuery = supabase
      .from('receipts')
      .select('*')
      .order('issued_at', { ascending: false });

    if (month && /^\d{4}-\d{2}$/.test(month)) {
      const [y, m] = month.split('-').map(Number);
      const lastDay = new Date(y, m, 0).getDate();
      const startDate = `${month}-01`;
      const endDate = `${month}-${String(lastDay).padStart(2, '0')}`;
      itemsQuery = itemsQuery.gte('purchased_at', startDate).lte('purchased_at', endDate);
      receiptsQuery = receiptsQuery.gte('issued_at', startDate).lte('issued_at', endDate);
    }

    const [itemsRes, receiptsRes] = await Promise.all([itemsQuery, receiptsQuery]);
    if (itemsRes.error) throw itemsRes.error;
    if (receiptsRes.error) throw receiptsRes.error;

    const items = (itemsRes.data || []) as MarketItemRecord[];
    const receipts = (receiptsRes.data || []) as ReceiptRecord[];
    const totalSpent = items.reduce((acc, i) => acc + (Number(i.total_price) || 0), 0);

    const grouped = new Map<string, { total: number; count: number }>();
    items.forEach((item) => {
      const cat = item.item_category || 'Outros';
      const prev = grouped.get(cat) || { total: 0, count: 0 };
      grouped.set(cat, {
        total: prev.total + (Number(item.total_price) || 0),
        count: prev.count + 1
      });
    });

    const byCategory = Array.from(grouped.entries())
      .map(([category, info]) => ({
        category,
        total: Number(info.total.toFixed(2)),
        count: info.count,
        percentage: totalSpent > 0 ? Number(((info.total / totalSpent) * 100).toFixed(1)) : 0
      }))
      .sort((a, b) => b.total - a.total);

    const result = {
      success: true,
      receipts,
      items,
      byCategory,
      totalSpent: Number(totalSpent.toFixed(2)),
      tableMissing: false
    };
    setCached(cacheKey, result);
    return result;
  } catch (err) {
    console.warn('Tabelas market_items/receipts indisponíveis no Supabase:', err);
    return {
      success: false,
      receipts: [],
      items: [],
      byCategory: [],
      totalSpent: 0,
      tableMissing: true
    };
  }
}
