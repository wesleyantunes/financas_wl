import React, { useState, useEffect, useCallback } from 'react';
import { getMonthData } from '../services/api';
import type { RawExpense, RawRecurringRule } from '../services/api';
import type { AppTab } from '../App';
import {
  TrendingUp,
  TrendingDown,
  AlertCircle,
  CalendarClock,
  Scale,
  ArrowRight,
  Plus,
  CheckCircle2,
  PieChart as PieChartIcon,
  ReceiptText
} from 'lucide-react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip
} from 'recharts';

interface DashboardProps {
  url: string;
  token: string;
  selectedMonth?: string;
  onMonthChange?: (month: string) => void;
  onNavigate?: (tab: AppTab) => void;
  onOpenQuickAdd?: () => void;
}

const COLORS = [
  '#059669',
  '#0284C7',
  '#7C3AED',
  '#D97706',
  '#DC2626',
  '#0D9488',
  '#4F46E5',
  '#DB2777',
  '#64748B'
];

const formatBRL = (value: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);

export const Dashboard: React.FC<DashboardProps> = ({
  url,
  token,
  selectedMonth: controlledMonth,
  onNavigate,
  onOpenQuickAdd
}) => {
  const [internalMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const selectedMonth = controlledMonth || internalMonth;

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState<{
    recurring: RawRecurringRule[];
    recurringReceivables: RawRecurringRule[];
    wesleyExpenses: RawExpense[];
    luanaExpenses: RawExpense[];
    wesleyReceivables: RawExpense[];
    luanaReceivables: RawExpense[];
  } | null>(null);

  const fetchDashboardData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getMonthData(url, token, selectedMonth);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar dados do mês.');
    } finally {
      setLoading(false);
    }
  }, [selectedMonth, url, token]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      await Promise.resolve();
      if (active) fetchDashboardData();
    };
    run();
    return () => {
      active = false;
    };
  }, [fetchDashboardData]);

  // Normalização de despesas
  const parseExpenses = (rawList: RawExpense[], listOwner: 'Wesley' | 'Luana') => {
    return (rawList || []).map((exp) => {
      const valRaw = exp.Valor !== undefined ? exp.Valor : exp.valor;
      const valor = typeof valRaw === 'number' ? valRaw : parseFloat(String(valRaw || 0)) || 0;
      const isShared = exp.Compartilhado === true || String(exp.Compartilhado).toLowerCase() === 'true';
      const dateValRaw = exp.Data || exp.data || '';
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
        listOwner
      };
    });
  };

  const parseReceivables = (rawList: RawExpense[]) => {
    return (rawList || []).map((rec) => {
      const valRaw = rec.Valor !== undefined ? rec.Valor : rec.valor;
      const valor = typeof valRaw === 'number' ? valRaw : parseFloat(String(valRaw || 0)) || 0;
      return {
        id: rec.ID || rec.id || '',
        description: rec.Descrição || rec.desc || 'Sem descrição',
        value: valor,
        tag: rec.Tag || rec.tag || 'Outros'
      };
    });
  };

  const wesleyList = parseExpenses(data?.wesleyExpenses || [], 'Wesley');
  const luanaList = parseExpenses(data?.luanaExpenses || [], 'Luana');
  const allExpenses = [...wesleyList, ...luanaList].sort((a, b) => b.dateStr.localeCompare(a.dateStr));

  const wesleyReceivablesList = parseReceivables(data?.wesleyReceivables || []);
  const luanaReceivablesList = parseReceivables(data?.luanaReceivables || []);
  const allReceivablesList = [...wesleyReceivablesList, ...luanaReceivablesList];

  // Totais realizados
  const wesleyPaid = allExpenses.reduce((acc, c) => acc + (c.paidBy === 'Wesley' ? c.value : 0), 0);
  const luanaPaid = allExpenses.reduce((acc, c) => acc + (c.paidBy === 'Luana' ? c.value : 0), 0);
  const totalPaid = wesleyPaid + luanaPaid;

  const wesleyIndividual = allExpenses.reduce((acc, c) => acc + (c.listOwner === 'Wesley' && !c.isShared ? c.value : 0), 0);
  const totalShared = allExpenses.reduce((acc, c) => acc + (c.isShared ? c.value : 0), 0);
  const wesleyFairShare = wesleyIndividual + totalShared / 2;
  const reconciliationDiff = wesleyPaid - wesleyFairShare;

  const totalIncome = allReceivablesList.reduce((acc, c) => acc + c.value, 0);

  // Recorrentes pendentes
  const matchedExpenseIds = new Set<string>();
  const pendingExpensesList = (data?.recurring || []).filter((rule) => {
    const ruleDesc = (rule.Descrição || rule.desc || '').toLowerCase().trim();
    if (!ruleDesc) return true;
    const matched = allExpenses.find((exp) => {
      if (matchedExpenseIds.has(exp.id)) return false;
      return exp.description.toLowerCase().trim().includes(ruleDesc);
    });
    if (matched) {
      matchedExpenseIds.add(matched.id);
      return false;
    }
    return true;
  });

  const pendingExpensesSum = pendingExpensesList.reduce((acc, rule) => {
    const valRaw = rule.ValorEstimado || rule['Valor Estimado'] || 0;
    return acc + (typeof valRaw === 'number' ? valRaw : parseFloat(String(valRaw)) || 0);
  }, 0);

  const matchedReceivableIds = new Set<string>();
  const pendingReceivablesList = (data?.recurringReceivables || []).filter((rule) => {
    const ruleDesc = (rule.Descrição || rule.desc || '').toLowerCase().trim();
    if (!ruleDesc) return true;
    const matched = allReceivablesList.find((rec) => {
      if (matchedReceivableIds.has(rec.id)) return false;
      return rec.description.toLowerCase().trim().includes(ruleDesc);
    });
    if (matched) {
      matchedReceivableIds.add(matched.id);
      return false;
    }
    return true;
  });

  const pendingReceivablesSum = pendingReceivablesList.reduce((acc, rule) => {
    const valRaw = rule.ValorEstimado || rule['Valor Estimado'] || 0;
    return acc + (typeof valRaw === 'number' ? valRaw : parseFloat(String(valRaw)) || 0);
  }, 0);

  const projectedIncome = totalIncome + pendingReceivablesSum;
  const projectedExpense = totalPaid + pendingExpensesSum;
  const projectedBalance = projectedIncome - projectedExpense;
  const committedPct = projectedIncome > 0 ? Math.min(100, Math.round((projectedExpense / projectedIncome) * 100)) : 0;

  // Gastos por Categoria
  const categoryMap: Record<string, number> = {};
  allExpenses.forEach((exp) => {
    categoryMap[exp.tag] = (categoryMap[exp.tag] || 0) + exp.value;
  });
  const pieData = Object.entries(categoryMap)
    .map(([name, value]) => ({ name, value: parseFloat(value.toFixed(2)) }))
    .sort((a, b) => b.value - a.value);

  const recentExpenses = allExpenses.slice(0, 5);

  if (loading && !data) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div className="shimmer" style={{ height: '190px', borderRadius: '16px' }} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
          <div className="shimmer" style={{ height: '100px', borderRadius: '16px' }} />
          <div className="shimmer" style={{ height: '100px', borderRadius: '16px' }} />
        </div>
        <div className="shimmer" style={{ height: '260px', borderRadius: '16px' }} />
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', width: '100%' }}>
      {error && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          background: 'var(--color-danger-glow)',
          border: '1px solid #FECACA',
          borderRadius: '12px',
          padding: '12px 16px',
          color: 'var(--color-danger)',
          fontSize: '0.9rem'
        }}>
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {/* Hero Summary Card */}
      <section className="glass-card" style={{ padding: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '20px' }}>
          <div>
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Saldo previsto do mês
            </span>
            <div style={{
              fontSize: '2.1rem',
              fontWeight: 800,
              fontFamily: 'var(--font-title)',
              color: projectedBalance >= 0 ? 'var(--text-title)' : 'var(--color-danger)',
              letterSpacing: '-0.03em',
              marginTop: '2px'
            }}>
              {formatBRL(projectedBalance)}
            </div>
            <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              Realizado até agora: <strong style={{ color: 'var(--text-main)' }}>{formatBRL(totalIncome - totalPaid)}</strong>
            </span>
          </div>

          {onOpenQuickAdd && (
            <button
              type="button"
              className="btn btn-primary desktop-only"
              onClick={onOpenQuickAdd}
              style={{ width: 'auto', padding: '10px 16px', fontSize: '0.88rem' }}
            >
              <Plus size={17} />
              Novo lançamento
            </button>
          )}
        </div>

        {/* Income vs Expense bar */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
          <div style={{
            background: 'var(--color-primary-soft)',
            borderRadius: '12px',
            padding: '14px 16px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-primary)' }}>
                <TrendingUp size={15} /> Receitas
              </div>
              <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-title)', marginTop: '4px' }}>
                {formatBRL(projectedIncome)}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                {formatBRL(totalIncome)} recebido · {formatBRL(pendingReceivablesSum)} previsto
              </div>
            </div>
          </div>

          <div style={{
            background: 'var(--color-danger-glow)',
            borderRadius: '12px',
            padding: '14px 16px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-danger)' }}>
                <TrendingDown size={15} /> Despesas
              </div>
              <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-title)', marginTop: '4px' }}>
                {formatBRL(projectedExpense)}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                {formatBRL(totalPaid)} pago · {formatBRL(pendingExpensesSum)} pendente
              </div>
            </div>
          </div>
        </div>

        {/* Commitment Progress */}
        {projectedIncome > 0 && (
          <div style={{ marginTop: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '6px' }}>
              <span>Comprometimento da receita</span>
              <strong style={{ color: committedPct > 90 ? 'var(--color-danger)' : 'var(--text-main)' }}>{committedPct}%</strong>
            </div>
            <div style={{ height: '7px', background: 'var(--bg-tertiary)', borderRadius: '999px', overflow: 'hidden' }}>
              <div style={{
                width: `${committedPct}%`,
                height: '100%',
                borderRadius: '999px',
                background: committedPct > 90 ? 'var(--color-danger)' : committedPct > 75 ? 'var(--color-warning)' : 'var(--color-primary)',
                transition: 'width 0.35s ease'
              }} />
            </div>
          </div>
        )}
      </section>

      {/* Quick Action Cards: Pending Recurring + Couple Balance */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
        {/* Pending Recurring */}
        <div
          className="glass-card"
          onClick={() => onNavigate && onNavigate('recurring')}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '14px',
            cursor: onNavigate ? 'pointer' : 'default',
            padding: '18px 20px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div style={{
              width: '42px',
              height: '42px',
              borderRadius: '12px',
              background: pendingExpensesList.length > 0 ? 'var(--color-warning-soft)' : 'var(--color-primary-soft)',
              color: pendingExpensesList.length > 0 ? 'var(--color-warning)' : 'var(--color-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              {pendingExpensesList.length > 0 ? <CalendarClock size={21} /> : <CheckCircle2 size={21} />}
            </div>
            <div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                Contas recorrentes
              </div>
              <div style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-title)' }}>
                {pendingExpensesList.length > 0
                  ? `${pendingExpensesList.length} pendente${pendingExpensesList.length > 1 ? 's' : ''} (${formatBRL(pendingExpensesSum)})`
                  : 'Tudo pago neste mês'}
              </div>
            </div>
          </div>
          {onNavigate && <ArrowRight size={18} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />}
        </div>

        {/* Couple Balance */}
        <div
          className="glass-card"
          onClick={() => onNavigate && onNavigate('settlement')}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '14px',
            cursor: onNavigate ? 'pointer' : 'default',
            padding: '18px 20px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div style={{
              width: '42px',
              height: '42px',
              borderRadius: '12px',
              background: 'var(--bg-tertiary)',
              color: 'var(--text-title)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              <Scale size={20} />
            </div>
            <div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                Acerto do casal
              </div>
              <div style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-title)' }}>
                {Math.abs(reconciliationDiff) < 0.01
                  ? 'Contas equilibradas'
                  : reconciliationDiff > 0
                    ? `Luana deve ${formatBRL(reconciliationDiff)}`
                    : `Wesley deve ${formatBRL(Math.abs(reconciliationDiff))}`}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Wesley {formatBRL(wesleyPaid)} · Luana {formatBRL(luanaPaid)}
              </div>
            </div>
          </div>
          {onNavigate && <ArrowRight size={18} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />}
        </div>
      </div>

      {/* Bottom Grid: Categories + Recent Transactions */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '16px' }}>
        {/* Categories */}
        <section className="glass-card" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
            <h3 style={{ fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <PieChartIcon size={18} style={{ color: 'var(--color-primary)' }} />
              Gastos por categoria
            </h3>
            {totalPaid > 0 && (
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                {formatBRL(totalPaid)}
              </span>
            )}
          </div>

          {pieData.length === 0 ? (
            <div style={{ padding: '32px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
              Nenhuma despesa lançada neste mês ainda.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ width: '100%', height: '180px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={76}
                      paddingAngle={3}
                      dataKey="value"
                    >
                      {pieData.map((_entry, index) => (
                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: unknown) => formatBRL(Number(val) || 0)}
                      contentStyle={{
                        backgroundColor: 'var(--bg-secondary)',
                        borderColor: 'var(--border-glass)',
                        color: 'var(--text-title)',
                        borderRadius: '10px',
                        boxShadow: 'var(--shadow-md)',
                        fontSize: '0.85rem'
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {pieData.slice(0, 6).map((item, idx) => {
                  const pct = totalPaid > 0 ? Math.round((item.value / totalPaid) * 100) : 0;
                  return (
                    <div key={item.name} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.86rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{
                          width: '10px',
                          height: '10px',
                          borderRadius: '3px',
                          background: COLORS[idx % COLORS.length],
                          flexShrink: 0
                        }} />
                        <span style={{ color: 'var(--text-main)', fontWeight: 500 }}>{item.name}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>{pct}%</span>
                        <strong style={{ color: 'var(--text-title)' }}>{formatBRL(item.value)}</strong>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Recent Transactions */}
        <section className="glass-card" style={{ padding: '20px', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
            <h3 style={{ fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <ReceiptText size={18} style={{ color: 'var(--color-primary)' }} />
              Últimos lançamentos
            </h3>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('history')}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--color-primary)',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                Ver tudo <ArrowRight size={14} />
              </button>
            )}
          </div>

          {recentExpenses.length === 0 ? (
            <div style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '28px 12px',
              gap: '12px',
              textAlign: 'center'
            }}>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                Nenhum lançamento registrado neste mês.
              </p>
              {onOpenQuickAdd && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={onOpenQuickAdd}
                  style={{ width: 'auto', padding: '8px 14px', fontSize: '0.85rem' }}
                >
                  <Plus size={15} /> Fazer primeiro lançamento
                </button>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {recentExpenses.map((exp) => {
                const formattedDate = exp.dateStr ? exp.dateStr.split('-').reverse().slice(0, 2).join('/') : '';
                return (
                  <div
                    key={exp.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      background: 'var(--bg-primary)',
                      gap: '12px'
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{
                        fontSize: '0.9rem',
                        fontWeight: 600,
                        color: 'var(--text-title)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis'
                      }}>
                        {exp.description}
                      </div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                        {formattedDate} · {exp.tag} · {exp.paymentMethod}
                      </div>
                    </div>
                    <strong style={{ color: 'var(--text-title)', fontSize: '0.92rem', flexShrink: 0 }}>
                      {formatBRL(exp.value)}
                    </strong>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
