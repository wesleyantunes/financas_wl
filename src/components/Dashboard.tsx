import React, { useEffect, useMemo, useState } from 'react';
import { getMonthData } from '../services/api';
import type { Bill, RawExpense, RawRecurringRule } from '../services/api';
import type { AppTab } from '../App';
import { LoadingState } from './LoadingState';
import { findMatchingTransactionForRule } from '../utils/recurringMatch';
import { useEscape } from '../utils/useEscape';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  PiggyBank,
  Plus,
  QrCode,
  Target,
  Upload,
  X
} from 'lucide-react';

interface DashboardProps {
  url: string;
  token: string;
  selectedMonth: string;
  onNavigate: (tab: AppTab) => void;
  onSelectCategory: (category: string) => void;
  onOpenQuickAdd: () => void;
}

type MonthData = Awaited<ReturnType<typeof getMonthData>>;

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const formatBRL = (value: number) => brl.format(value);

const formatDay = (dateStr: string) => (dateStr ? dateStr.split('-').reverse().slice(0, 2).join('/') : '--/--');

const ruleValue = (rule: RawRecurringRule) => {
  const raw = rule.ValorEstimado || rule['Valor Estimado'] || 0;
  return typeof raw === 'number' ? raw : parseFloat(String(raw)) || 0;
};

const ruleDay = (rule: RawRecurringRule) =>
  Number(rule.DiaVencimento || rule['Dia Vencimento'] || rule.DiaRecebimento || rule['Dia Recebimento'] || 10);

const billDay = (bill: Bill) => Number(bill.dueDate.slice(8, 10));

const byDay = (a: RawRecurringRule, b: RawRecurringRule) => ruleDay(a) - ruleDay(b);

const sumRules = (rules: RawRecurringRule[]) => rules.reduce((acc, rule) => acc + ruleValue(rule), 0);

// Normalização de despesas
const parseExpenses = (rawList: RawExpense[], listOwner: 'Wesley' | 'Luana') => {
  return (rawList || []).map((exp) => {
    const valRaw = exp.Valor !== undefined ? exp.Valor : exp.valor;
    const valor = typeof valRaw === 'number' ? valRaw : parseFloat(String(valRaw || 0)) || 0;
    const isShared = exp.Compartilhado === true || String(exp.Compartilhado).toLowerCase() === 'true';
    const dateValRaw = exp.dataCompra || exp.Data || exp.data || '';
    const dateStr = typeof dateValRaw === 'string'
      ? dateValRaw.split('T')[0]
      : (dateValRaw instanceof Date ? dateValRaw.toISOString().split('T')[0] : '');

    const meioPagamento = String(exp['Meio de Pagamento'] || exp.meioPagamento || 'Pix');
    let paidBy: 'Wesley' | 'Luana' = listOwner;
    if (meioPagamento === 'Cartão Wesley') paidBy = 'Wesley';
    else if (meioPagamento === 'Cartão Luana') paidBy = 'Luana';

    return {
      id: exp.ID || exp.id || '',
      description: exp.Descrição || exp.desc || 'Sem descrição',
      value: valor,
      tag: exp.Tag || exp.tag || 'Outros',
      isShared,
      dateStr,
      paymentMethod: meioPagamento,
      paidBy,
      listOwner,
      installmentGroupId: String(exp['ID Parcelamento'] || '')
    };
  });
};

const parseReceivables = (rawList: RawExpense[], owner: 'Wesley' | 'Luana') => {
  return (rawList || []).map((rec) => {
    const valRaw = rec.Valor !== undefined ? rec.Valor : rec.valor;
    const valor = typeof valRaw === 'number' ? valRaw : parseFloat(String(valRaw || 0)) || 0;
    const dateValRaw = rec.Data || rec.data || '';
    const dateStr = typeof dateValRaw === 'string'
      ? dateValRaw.split('T')[0]
      : (dateValRaw instanceof Date ? dateValRaw.toISOString().split('T')[0] : '');
    return {
      id: rec.ID || rec.id || '',
      description: rec.Descrição || rec.desc || 'Sem descrição',
      value: valor,
      tag: rec.Tag || rec.tag || 'Outros',
      dateStr,
      owner
    };
  });
};

/** Consolida o mês: realizado, previsto pelas contas recorrentes, acerto do casal e categorias. */
const summarize = (data: MonthData, selectedMonth: string) => {
  const wesleyList = parseExpenses(data.wesleyExpenses || [], 'Wesley');
  const luanaList = parseExpenses(data.luanaExpenses || [], 'Luana');
  const allExpenses = [...wesleyList, ...luanaList].sort((a, b) => b.dateStr.localeCompare(a.dateStr));

  const wesleyReceivablesList = parseReceivables(data.wesleyReceivables || [], 'Wesley');
  const luanaReceivablesList = parseReceivables(data.luanaReceivables || [], 'Luana');
  const allReceivablesList = [...wesleyReceivablesList, ...luanaReceivablesList].sort((a, b) =>
    b.dateStr.localeCompare(a.dateStr)
  );

  // Totais realizados
  const wesleyPaid = allExpenses.reduce((acc, c) => acc + (c.paidBy === 'Wesley' ? c.value : 0), 0);
  const luanaPaid = allExpenses.reduce((acc, c) => acc + (c.paidBy === 'Luana' ? c.value : 0), 0);
  const totalPaid = wesleyPaid + luanaPaid;

  const wesleyIndividual = allExpenses.reduce((acc, c) => acc + (c.listOwner === 'Wesley' && !c.isShared ? c.value : 0), 0);
  const totalShared = allExpenses.reduce((acc, c) => acc + (c.isShared ? c.value : 0), 0);
  const wesleyFairShare = wesleyIndividual + totalShared / 2;
  const reconciliationDiff = wesleyPaid - wesleyFairShare;

  // Repasses da Luana pelo cartão: previstos até o recebimento ser confirmado
  const pendingTransfers = data.transfers.filter((transfer) => !transfer.payment);
  const receivedTransfers = data.transfers.flatMap((transfer) => (transfer.payment ? [{
    key: transfer.id,
    title: transfer.description,
    meta: `${formatDay(transfer.payment.paid_at)} · ${transfer.owner}`,
    value: transfer.payment.amount
  }] : []));

  const totalIncome =
    allReceivablesList.reduce((acc, c) => acc + c.value, 0) +
    receivedTransfers.reduce((acc, c) => acc + c.value, 0);

  // Recorrentes pendentes (ignora regras marcadas como puladas/desconsideradas neste mês)
  const matchedExpenseIds = new Set<string>();
  const pendingExpensesList = (data.recurring || []).filter((rule) => {
    if (rule.skipped_months?.includes(selectedMonth)) return false;
    const matched = findMatchingTransactionForRule(rule, allExpenses, matchedExpenseIds);
    if (matched) {
      matchedExpenseIds.add(matched.id);
      return false;
    }
    return true;
  }).sort(byDay);

  // Faturas e contas avulsas ainda não confirmadas: já estão nos lançamentos, mas o dinheiro não saiu
  const pendingBills = data.bills.filter(
    (bill) => !bill.payment && !(bill.kind === 'expense' && matchedExpenseIds.has(bill.expenseIds[0]))
  );
  const pendingBillsSum = pendingBills.reduce((acc, bill) => acc + bill.value, 0);
  const unpaidIds = new Set(pendingBills.flatMap((bill) => bill.expenseIds));
  const paidExpenses = allExpenses.filter((exp) => !unpaidIds.has(exp.id));
  const totalSpent = totalPaid - pendingBillsSum;

  const pendingItems = [
    ...pendingExpensesList.map((rule) => ({
      key: String(rule.ID || rule.id),
      title: String(rule.Descrição || rule.desc),
      day: ruleDay(rule),
      owner: String(rule.Dono || rule.dono || 'Compartilhado'),
      value: ruleValue(rule)
    })),
    ...pendingBills.map((bill) => ({
      key: bill.id,
      title: bill.description,
      day: billDay(bill),
      owner: bill.owner,
      value: bill.value
    }))
  ].sort((a, b) => a.day - b.day);

  const pendingExpensesSum = sumRules(pendingExpensesList) + pendingBillsSum;

  const matchedReceivableIds = new Set<string>();
  const pendingReceivablesList = (data.recurringReceivables || []).filter((rule) => {
    if (rule.skipped_months?.includes(selectedMonth)) return false;
    const matched = findMatchingTransactionForRule(rule, allReceivablesList, matchedReceivableIds);
    if (matched) {
      matchedReceivableIds.add(matched.id);
      return false;
    }
    return true;
  }).sort(byDay);

  const pendingReceivablesSum =
    sumRules(pendingReceivablesList) + pendingTransfers.reduce((acc, transfer) => acc + transfer.value, 0);

  const projectedIncome = totalIncome + pendingReceivablesSum;
  const projectedExpense = totalSpent + pendingExpensesSum;
  const projectedBalance = projectedIncome - projectedExpense;
  const committedPct = projectedIncome > 0 ? Math.round((projectedExpense / projectedIncome) * 100) : 0;

  // Gastos por Categoria (usa a categoria principal quando houver múltiplas tags e ignora créditos negativos na pizza)
  const categoryMap: Record<string, number> = {};
  allExpenses.forEach((exp) => {
    if (exp.value <= 0) return;
    const primaryTag = exp.tag.split(',')[0]?.trim() || 'Outros';
    categoryMap[primaryTag] = (categoryMap[primaryTag] || 0) + exp.value;
  });
  const categories = Object.entries(categoryMap)
    .map(([name, value]) => ({ name, value: parseFloat(value.toFixed(2)) }))
    .sort((a, b) => b.value - a.value);

  return {
    allExpenses,
    allReceivablesList,
    paidExpenses,
    pendingItems,
    pendingTransfers,
    receivedTransfers,
    pendingReceivablesList,
    pendingExpensesSum,
    pendingReceivablesSum,
    totalSpent,
    totalIncome,
    wesleyPaid,
    luanaPaid,
    reconciliationDiff,
    projectedIncome,
    projectedExpense,
    projectedBalance,
    committedPct,
    categories
  };
};

interface DetailRow {
  key: string;
  title: string;
  meta: string;
  value: number;
}

const DetailList: React.FC<{ title: string; total: number; rows: DetailRow[]; empty: string }> = ({ title, total, rows, empty }) => (
  <section>
    <div className="section-head" style={{ marginBottom: 0 }}>
      <h2>{title}</h2>
      <strong className="list-value">{formatBRL(total)}</strong>
    </div>
    {rows.length === 0 ? (
      <p className="list-meta" style={{ padding: '8px 0' }}>{empty}</p>
    ) : (
      rows.map((row) => (
        <div key={row.key} className="list-row">
          <div style={{ minWidth: 0 }}>
            <div className="list-title">{row.title}</div>
            <div className="list-meta">{row.meta}</div>
          </div>
          <span className="list-value" style={{ color: row.value < 0 ? 'var(--color-success)' : undefined }}>
            {formatBRL(row.value)}
          </span>
        </div>
      ))
    )}
  </section>
);

const ruleRows = (rules: RawRecurringRule[], verb: string, fallbackOwner: string): DetailRow[] =>
  rules.map((rule) => ({
    key: String(rule.ID || rule.id),
    title: String(rule.Descrição || rule.desc),
    meta: `${verb} dia ${ruleDay(rule)} · ${rule.Dono || rule.dono || fallbackOwner}`,
    value: ruleValue(rule)
  }));

export const Dashboard: React.FC<DashboardProps> = ({
  url,
  token,
  selectedMonth,
  onNavigate,
  onSelectCategory,
  onOpenQuickAdd
}) => {
  const [error, setError] = useState('');
  const [breakdown, setBreakdown] = useState<'income' | 'expense' | null>(null);
  const [loaded, setLoaded] = useState<{ month: string; data: MonthData } | null>(null);

  useEffect(() => {
    // `active` descarta a resposta de um mês que o usuário já deixou para trás
    let active = true;
    getMonthData(url, token, selectedMonth)
      .then((data) => {
        if (!active) return;
        setError('');
        setLoaded({ month: selectedMonth, data });
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : 'Não foi possível carregar o mês. Verifique a conexão e tente de novo.');
      });
    return () => {
      active = false;
    };
  }, [url, token, selectedMonth]);

  useEscape(() => setBreakdown(null));

  const summary = useMemo(
    () => (loaded?.month === selectedMonth ? summarize(loaded.data, selectedMonth) : null),
    [loaded, selectedMonth]
  );

  if (error) {
    return (
      <div className="glass-card empty-state" role="alert">
        <AlertCircle size={24} style={{ color: 'var(--color-danger)' }} />
        {error}
      </div>
    );
  }

  if (!summary) return <LoadingState message="Carregando o mês..." />;

  const {
    allExpenses,
    allReceivablesList,
    paidExpenses,
    pendingItems,
    pendingTransfers,
    receivedTransfers,
    pendingReceivablesList,
    pendingExpensesSum,
    pendingReceivablesSum,
    totalSpent,
    totalIncome,
    wesleyPaid,
    luanaPaid,
    reconciliationDiff,
    projectedIncome,
    projectedExpense,
    projectedBalance,
    committedPct,
    categories
  } = summary;

  const categoryTotal = categories.reduce((acc, c) => acc + c.value, 0);
  const bothPaid = wesleyPaid + luanaPaid;
  const isIncome = breakdown === 'income';

  return (
    <div className="stack">
      <section className="hero">
        <div className="hero-label">{projectedBalance >= 0 ? 'Deve sobrar neste mês' : 'Deve faltar neste mês'}</div>
        <div className={`hero-value${projectedBalance < 0 ? ' is-negative' : ''}`}>{formatBRL(Math.abs(projectedBalance))}</div>
        <div className="hero-note">
          Realizado até agora:{' '}
          <span className={totalIncome - totalSpent < 0 ? 'is-negative' : undefined}>{formatBRL(totalIncome - totalSpent)}</span>
        </div>

        <div className="hero-flows">
          <button type="button" className="hero-flow" onClick={() => setBreakdown('income')}>
            <span>
              <span className="flow-label" style={{ color: 'var(--hero-in)' }}>
                <ArrowDownLeft size={16} /> Entradas
              </span>
              <strong>{formatBRL(projectedIncome)}</strong>
              <small>{pendingReceivablesSum > 0 ? `${formatBRL(pendingReceivablesSum)} a receber` : 'Tudo recebido'}</small>
            </span>
            <ChevronRight size={18} />
          </button>
          <button type="button" className="hero-flow" onClick={() => setBreakdown('expense')}>
            <span>
              <span className="flow-label" style={{ color: 'var(--hero-out)' }}>
                <ArrowUpRight size={16} /> Saídas
              </span>
              <strong>{formatBRL(projectedExpense)}</strong>
              <small>{pendingExpensesSum > 0 ? `${formatBRL(pendingExpensesSum)} a pagar` : 'Tudo pago'}</small>
            </span>
            <ChevronRight size={18} />
          </button>
        </div>

        {projectedIncome > 0 && (
          <div className="hero-meter">
            <div className="meter">
              <span
                style={{
                  width: `${Math.min(100, Math.max(0, committedPct))}%`,
                  background: committedPct > 90 ? 'var(--hero-out)' : '#FFFFFF'
                }}
              />
            </div>
            <span>{committedPct}% da renda comprometida</span>
          </div>
        )}
      </section>

      <div className="two-col">
        <section className="glass-card">
          <div className="section-head">
            <h2>Contas a pagar</h2>
            <button type="button" className="text-btn" onClick={() => onNavigate('recurring')}>
              {pendingItems.length > 3 ? `Ver as ${pendingItems.length}` : 'Ver contas'}
              <ChevronRight size={15} />
            </button>
          </div>
          {pendingItems.length === 0 ? (
            <div className="empty-state">
              <CheckCircle2 size={24} style={{ color: 'var(--color-success)' }} />
              Nenhuma conta pendente neste mês.
            </div>
          ) : (
            pendingItems.slice(0, 3).map((item) => (
              <div key={item.key} className="list-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                  <span className="day-chip">
                    <small>dia</small>
                    {item.day}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div className="list-title truncate">{item.title}</div>
                    <div className="list-meta">{item.owner}</div>
                  </div>
                </div>
                <span className="list-value">{formatBRL(item.value)}</span>
              </div>
            ))
          )}
        </section>

        <button type="button" className="glass-card card-link" onClick={() => onNavigate('settlement')}>
          <div className="section-head" style={{ width: '100%' }}>
            <h2>Acerto do casal</h2>
            <span className="text-btn">
              Ver acerto <ChevronRight size={15} />
            </span>
          </div>
          <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-title)', letterSpacing: '-0.02em' }}>
            {Math.abs(reconciliationDiff) < 0.01
              ? 'Vocês estão quites'
              : `${reconciliationDiff > 0 ? 'Luana' : 'Wesley'} deve ${formatBRL(Math.abs(reconciliationDiff))}`}
          </div>
          <div className="list-meta">Inclui gastos de um pagos no cartão do outro</div>

          <div style={{ width: '100%', marginTop: 'auto', paddingTop: '20px' }}>
            <div className="meter" style={{ height: '12px', gap: '2px' }}>
              {bothPaid > 0 && (
                <>
                  <span style={{ width: `${(wesleyPaid / bothPaid) * 100}%`, background: 'var(--brand-a)' }} />
                  <span style={{ flex: 1, background: 'var(--brand-b)' }} />
                </>
              )}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', marginTop: '10px' }}>
              <div>
                <div className="list-meta" style={{ color: 'var(--color-wesley)', fontWeight: 600 }}>Wesley pagou</div>
                <div className="list-title">{formatBRL(wesleyPaid)}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div className="list-meta" style={{ color: 'var(--color-luana)', fontWeight: 600 }}>Luana pagou</div>
                <div className="list-title">{formatBRL(luanaPaid)}</div>
              </div>
            </div>
          </div>
        </button>
      </div>

      <nav className="shortcuts" aria-label="Atalhos">
        <button type="button" className="shortcut" onClick={() => onNavigate('scanner')}>
          <QrCode size={18} /> Ler cupom
        </button>
        <button type="button" className="shortcut" onClick={() => onNavigate('import')}>
          <Upload size={18} /> Importar
        </button>
        <button type="button" className="shortcut" onClick={() => onNavigate('investments')}>
          <PiggyBank size={18} /> Reserva
        </button>
        <button type="button" className="shortcut" onClick={() => onNavigate('budget')}>
          <Target size={18} /> Orçamento
        </button>
      </nav>

      <div className="two-col">
        <section className="glass-card">
          <div className="section-head">
            <h2>Para onde foi</h2>
            {categoryTotal > 0 && <span className="list-meta">{formatBRL(categoryTotal)}</span>}
          </div>
          {categories.length === 0 ? (
            <div className="empty-state">As categorias aparecem aqui depois do primeiro gasto do mês.</div>
          ) : (
            categories.slice(0, 7).map((item) => (
              <button key={item.name} type="button" className="category-row" onClick={() => onSelectCategory(item.name)}>
                <span style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                  <span className="list-title truncate">{item.name}</span>
                  <span className="list-value">
                    <span className="list-meta" style={{ marginRight: '10px', fontWeight: 500 }}>
                      {Math.round((item.value / categoryTotal) * 100)}%
                    </span>
                    {formatBRL(item.value)}
                  </span>
                </span>
                <span className="meter">
                  <span
                    style={{
                      width: `${(item.value / categories[0].value) * 100}%`,
                      borderRadius: '999px',
                      background: 'var(--color-primary)'
                    }}
                  />
                </span>
              </button>
            ))
          )}
        </section>

        <section className="glass-card">
          <div className="section-head">
            <h2>Últimos lançamentos</h2>
            <button type="button" className="text-btn" onClick={() => onNavigate('history')}>
              Ver extrato <ChevronRight size={15} />
            </button>
          </div>
          {allExpenses.length === 0 ? (
            <div className="empty-state">
              Nenhum gasto lançado neste mês.
              <button type="button" className="btn btn-secondary" onClick={onOpenQuickAdd} style={{ width: 'auto' }}>
                <Plus size={16} /> Fazer o primeiro
              </button>
            </div>
          ) : (
            allExpenses.slice(0, 6).map((exp) => (
              <div key={exp.id} className="list-row">
                <div style={{ minWidth: 0 }}>
                  <div className="list-title truncate">{exp.description}</div>
                  <div className="list-meta truncate">
                    {formatDay(exp.dateStr)} · {exp.tag} · {exp.paymentMethod}
                  </div>
                </div>
                <span className="list-value" style={{ color: exp.value < 0 ? 'var(--color-success)' : undefined }}>
                  {formatBRL(exp.value)}
                </span>
              </div>
            ))
          )}
        </section>
      </div>

      {breakdown && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBreakdown(null);
          }}
        >
          <div
            className="modal-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={isIncome ? 'Entradas do mês' : 'Saídas do mês'}
            style={{ maxWidth: '600px', padding: '24px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '18px' }}>
              <div>
                <div className="flow-label" style={{ color: isIncome ? 'var(--color-success)' : 'var(--color-danger)' }}>
                  {isIncome ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                  {isIncome ? 'Entradas do mês' : 'Saídas do mês'}
                </div>
                <div style={{ fontSize: '1.9rem', fontWeight: 700, color: 'var(--text-title)', fontFamily: 'var(--font-title)', letterSpacing: '-0.03em' }}>
                  {formatBRL(isIncome ? projectedIncome : projectedExpense)}
                </div>
              </div>
              <button type="button" className="icon-btn" onClick={() => setBreakdown(null)} aria-label="Fechar">
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
              {isIncome ? (
                <>
                  <DetailList
                    title="A receber"
                    total={pendingReceivablesSum}
                    rows={[
                      ...pendingTransfers.map((transfer) => ({
                        key: transfer.id,
                        title: transfer.description,
                        meta: `Previsto dia ${billDay(transfer)} · ${transfer.owner}`,
                        value: transfer.value
                      })),
                      ...ruleRows(pendingReceivablesList, 'Previsto', 'Wesley')
                    ]}
                    empty="Nenhum recebimento pendente."
                  />
                  <DetailList
                    title="Recebido"
                    total={totalIncome}
                    rows={[...receivedTransfers, ...allReceivablesList.map((rec) => ({
                      key: rec.id,
                      title: rec.description,
                      meta: `${formatDay(rec.dateStr)} · ${rec.tag} · ${rec.owner}`,
                      value: rec.value
                    }))]}
                    empty="Nenhum recebimento lançado neste mês."
                  />
                </>
              ) : (
                <>
                  <DetailList
                    title="A pagar"
                    total={pendingExpensesSum}
                    rows={pendingItems.map((item) => ({
                      key: item.key,
                      title: item.title,
                      meta: `Vence dia ${item.day} · ${item.owner}`,
                      value: item.value
                    }))}
                    empty="Nenhuma conta pendente neste mês."
                  />
                  <DetailList
                    title="Pago"
                    total={totalSpent}
                    rows={paidExpenses.map((exp) => ({
                      key: exp.id,
                      title: exp.description,
                      meta: `${formatDay(exp.dateStr)} · ${exp.tag} · ${exp.paymentMethod} · ${exp.listOwner}`,
                      value: exp.value
                    }))}
                    empty="Nenhuma despesa lançada neste mês."
                  />
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
