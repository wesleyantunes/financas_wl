// Avisos de vencimento por push.
// GET  (cron diário da Vercel, em vercel.json): avisa cada aparelho sobre as contas da pessoa.
// POST (botão "Enviar teste"): manda um aviso de teste só para os aparelhos de quem pediu.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createClient } from '@supabase/supabase-js';
import { sendNotification, setVapidDetails } from 'web-push';
import type { Bill, CreditCardItem, PaymentRecord, RawRecurringRule } from '../src/types.js';
import {
  buildBills,
  buildPushMessage,
  getMonthQueryRange,
  getReminderMonths,
  isFor,
  listDueItems,
  selectMonthExpenses
} from '../src/utils/bills.js';
import type { DbExpense, DueItem } from '../src/utils/bills.js';
import { VAPID_PUBLIC_KEY } from '../src/utils/vapid.js';

const DAYS_AHEAD = 3;

interface Subscription {
  endpoint: string;
  p256dh: string;
  auth: string;
  user_email: string;
}

interface DbRule {
  id: string;
  description: string;
  estimated_value: number;
  due_day: number;
  owner: string;
  category_type?: string | null;
  start_month?: string | null;
  skipped_months?: string[] | null;
}

const requireEnv = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`Falta configurar ${name} na Vercel.`);
  return value;
};

const connect = () =>
  createClient(requireEnv('VITE_SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false }
  });

type Db = ReturnType<typeof connect>;

const unwrap = <T>({ data, error }: { data: unknown; error: { message: string } | null }): T => {
  if (error) throw new Error(error.message);
  return data as T;
};

async function getDueItems(db: Db, today: string): Promise<DueItem[]> {
  const cards = unwrap<CreditCardItem[]>(await db.from('credit_cards').select('*').eq('active', true).order('created_at'));
  if (cards.length === 0) return [];
  const rules = unwrap<DbRule[]>(
    await db.from('recurring_rules').select('*').eq('active', true).eq('rule_type', 'expense')
  );

  const months = await Promise.all(getReminderMonths(today, DAYS_AHEAD).map(async (month) => {
    const { queryStart, queryEnd } = getMonthQueryRange(month, cards);
    const rows = unwrap<DbExpense[]>(
      await db.from('expenses').select('*').gte('date', queryStart).lte('date', queryEnd).order('date', { ascending: false })
    );
    const expenses = selectMonthExpenses(rows, month, cards);
    const { bills } = buildBills(month, expenses, cards);
    const payments = bills.length === 0 ? [] : unwrap<PaymentRecord[]>(
      await db.from('payments').select('id, paid_at, amount').in('id', bills.map((bill) => bill.id))
    );
    const resolved: Bill[] = bills.map((bill) => ({ ...bill, payment: payments.find((p) => p.id === bill.id) || null }));
    const monthRules: RawRecurringRule[] = rules
      .filter((rule) => !rule.start_month || month >= rule.start_month)
      .map((rule) => ({
        id: rule.id,
        desc: rule.description,
        ValorEstimado: Number(rule.estimated_value),
        DiaVencimento: rule.due_day,
        Tipo: rule.category_type || 'Fixo',
        dono: rule.owner,
        skipped_months: rule.skipped_months || []
      }));
    return listDueItems(month, resolved, monthRules, expenses.map((e) => ({
      id: e.id,
      description: e.description,
      value: Number(e.value),
      installmentGroupId: e.installment_group_id || ''
    })));
  }));
  return months.flat();
}

/** Envia e devolve quantos aparelhos receberam. Inscrições que não existem mais são apagadas. */
async function send(db: Db, subscriptions: Subscription[], message: { title: string; body: string }): Promise<number> {
  const results = await Promise.all(subscriptions.map(async (sub) => {
    try {
      await sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(message),
        { TTL: 12 * 60 * 60 }
      );
      return true;
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await db.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
      } else {
        console.error('Falha ao enviar aviso:', status, (error as Error).message);
      }
      return false;
    }
  }));
  return results.filter(Boolean).length;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const reply = (status: number, body: object) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(body));
  };
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');

  try {
    if (req.method !== 'GET' && req.method !== 'POST') return reply(405, { error: 'Método não permitido.' });
    if (req.method === 'GET' && token !== requireEnv('CRON_SECRET')) return reply(401, { error: 'Não autorizado.' });
    if (!token) return reply(401, { error: 'Não autorizado.' });

    const db = connect();
    setVapidDetails(
      `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || req.headers.host}`,
      VAPID_PUBLIC_KEY,
      requireEnv('VAPID_PRIVATE_KEY')
    );
    const people = unwrap<{ email: string; name: string }[]>(await db.from('allowed_users').select('email, name'));
    const personOf = (email: string) => people.find((p) => p.email.trim().toLowerCase() === email.toLowerCase());
    const subscriptions = unwrap<Subscription[]>(await db.from('push_subscriptions').select('*'));

    if (req.method === 'POST') {
      const { data, error } = await db.auth.getUser(token);
      const email = data.user?.email?.toLowerCase();
      if (error || !email || !personOf(email)) return reply(401, { error: 'Não autorizado.' });
      const sent = await send(db, subscriptions.filter((s) => s.user_email === email), {
        title: 'Avisos ativados',
        body: 'Você será avisado aqui quando uma conta estiver para vencer.'
      });
      return reply(200, { sent });
    }

    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    const items = await getDueItems(db, today);
    let sent = 0;
    for (const email of new Set(subscriptions.map((s) => s.user_email))) {
      const person = personOf(email);
      if (!person) continue;
      const message = buildPushMessage(items.filter((item) => isFor(item, person.name)), today);
      if (message) sent += await send(db, subscriptions.filter((s) => s.user_email === email), message);
    }
    return reply(200, { sent });
  } catch (error) {
    console.error('Erro em /api/lembretes:', error);
    return reply(500, { error: req.method === 'POST' && error instanceof Error ? error.message : 'Erro interno.' });
  }
}
