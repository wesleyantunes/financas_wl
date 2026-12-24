import React, { useState, useEffect, useCallback } from 'react';
import { getMonthData } from '../services/api';
import type { RawExpense, RawRecurringRule } from '../services/api';
import type { AppTab } from '../App';
import { LoadingState } from './LoadingState';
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
  ReceiptText,
  ChevronRight,
  QrCode,
  X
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
  onSelectCategory?: (category: string) => void;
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
  onSelectCategory,
  onOpenQuickAdd
}) => {
  const [internalMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const selectedMonth = controlledMonth || internalMonth;

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [expandedBreakdown, setExpandedBreakdown] = useState<'income' | 'expense' | null>(null);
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

  const wesleyList = parseExpenses(data?.wesleyExpenses || [], 'Wesley');
  const luanaList = parseExpenses(data?.luanaExpenses || [], 'Luana');
  const allExpenses = [...wesleyList, ...luanaList].sort((a, b) => b.dateStr.localeCompare(a.dateStr));

  const wesleyReceivablesList = parseReceivables(data?.wesleyReceivables || [], 'Wesley');
  const luanaReceivablesList = parseReceivables(data?.luanaReceivables || [], 'Luana');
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

  // Gastos por Categoria (usa a categoria principal quando houver múltiplas tags e ignora créditos negativos na pizza)
  const categoryMap: Record<string, number> = {};
  allExpenses.forEach((exp) => {
    if (exp.value <= 0) return;
    const primaryTag = exp.tag.split(',')[0]?.trim() || 'Outros';
    categoryMap[primaryTag] = (categoryMap[primaryTag] || 0) + exp.value;
  });
  const pieData = Object.entries(categoryMap)
    .map(([name, value]) => ({ name, value: parseFloat(value.toFixed(2)) }))
    .sort((a, b) => b.value - a.value);

  const recentExpenses = allExpenses.slice(0, 5);

  if (loading && !data) {
    return <LoadingState message="Carregando resumo do mês..." />;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', width: '100%' }}>
      {loading && <LoadingState compact message="Atualizando dados..." />}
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

        {/* Income vs Expense bar (clicáveis para visão expandida) */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: '12px' }}>
          <button
            type="button"
            onClick={() => setExpandedBreakdown('income')}
            style={{
              background: 'var(--color-primary-soft)',
              borderRadius: '12px',
              padding: '14px 16px',
              border: '1px solid transparent',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              cursor: 'pointer',
              textAlign: 'left',
              width: '100%',
              transition: 'border-color 0.15s ease, transform 0.1s ease'
            }}
            onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'var(--color-primary)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'transparent'; }}
          >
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
            <ChevronRight size={18} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
          </button>

          <button
            type="button"
            onClick={() => setExpandedBreakdown('expense')}
            style={{
              background: 'var(--color-danger-glow)',
              borderRadius: '12px',
              padding: '14px 16px',
              border: '1px solid transparent',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              cursor: 'pointer',
              textAlign: 'left',
              width: '100%',
              transition: 'border-color 0.15s ease, transform 0.1s ease'
            }}
            onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'var(--color-danger)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'transparent'; }}
          >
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
            <ChevronRight size={18} style={{ color: 'var(--color-danger)', flexShrink: 0 }} />
          </button>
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

      {/* Quick Action Cards: Pending Recurring + Couple Balance + Investments */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: '12px' }}>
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

        {/* Investments Shortcut */}
        <div
          className="glass-card"
          onClick={() => onNavigate && onNavigate('investments')}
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
              background: 'var(--color-primary-soft)',
              color: 'var(--color-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              <TrendingUp size={20} />
            </div>
            <div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                Reserva &amp; Investimentos
              </div>
              <div style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-title)' }}>
                Gerenciar reserva
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Saldo atual, meta e projeção 1/5/10 anos
              </div>
            </div>
          </div>
          {onNavigate && <ArrowRight size={18} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />}
        </div>

        {/* QR Code Receipt Scanner Shortcut */}
        <div
          className="glass-card"
          onClick={() => onNavigate && onNavigate('scanner')}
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
              background: 'var(--color-primary-soft)',
              color: 'var(--color-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              <QrCode size={20} />
            </div>
            <div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                Cupom Fiscal
              </div>
              <div style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-title)' }}>
                Escanear QR Code
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Itens de mercado e gráficos
              </div>
            </div>
          </div>
          {onNavigate && <ArrowRight size={18} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />}
        </div>
      </div>

      {/* Bottom Grid: Categories + Recent Transactions */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: '14px' }}>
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
                      onClick={(entry: { name?: string }) => {
                        if (entry?.name && onSelectCategory) {
                          onSelectCategory(entry.name);
                        }
                      }}
                    >
                      {pieData.map((_entry, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={COLORS[index % COLORS.length]}
                          style={{ cursor: onSelectCategory ? 'pointer' : 'default' }}
                        />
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

              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {pieData.slice(0, 6).map((item, idx) => {
                  const pct = totalPaid > 0 ? Math.round((item.value / totalPaid) * 100) : 0;
                  return (
                    <button
                      key={item.name}
                      type="button"
                      onClick={() => onSelectCategory && onSelectCategory(item.name)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        fontSize: '0.86rem',
                        width: '100%',
                        padding: '6px 8px',
                        borderRadius: '8px',
                        border: 'none',
                        background: 'transparent',
                        cursor: onSelectCategory ? 'pointer' : 'default',
                        transition: 'background-color 0.15s ease'
                      }}
                      onMouseEnter={(e) => { if (onSelectCategory) e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                    >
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
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>{pct}%</span>
                        <strong style={{ color: 'var(--text-title)' }}>{formatBRL(item.value)}</strong>
                        {onSelectCategory && <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />}
                      </div>
                    </button>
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
                    <strong style={{ color: exp.value < 0 ? 'var(--color-primary)' : 'var(--text-title)', fontSize: '0.92rem', flexShrink: 0 }}>
                      {exp.value < 0 ? `- ${formatBRL(Math.abs(exp.value))}` : formatBRL(exp.value)}
                    </strong>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Modal: Visão Expandida de Receitas ou Despesas */}
      {expandedBreakdown && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setExpandedBreakdown(null);
          }}
        >
          <div className="modal-sheet" style={{ maxWidth: '640px', padding: '24px' }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '18px' }}>
              <div>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  color: expandedBreakdown === 'income' ? 'var(--color-primary)' : 'var(--color-danger)',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em'
                }}>
                  {expandedBreakdown === 'income' ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                  {expandedBreakdown === 'income' ? 'Detalhamento de Receitas' : 'Detalhamento de Despesas'}
                </div>
                <div style={{ fontSize: '1.7rem', fontWeight: 800, color: 'var(--text-title)', fontFamily: 'var(--font-title)', marginTop: '2px' }}>
                  {formatBRL(expandedBreakdown === 'income' ? projectedIncome : projectedExpense)}
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  {expandedBreakdown === 'income'
                    ? `${formatBRL(totalIncome)} recebido (${allReceivablesList.length}) · ${formatBRL(pendingReceivablesSum)} previsto (${pendingReceivablesList.length})`
                    : `${formatBRL(totalPaid)} pago/lançado (${allExpenses.length}) · ${formatBRL(pendingExpensesSum)} pendente (${pendingExpensesList.length})`}
                </div>
              </div>

              <button
                type="button"
                className="btn-ghost"
                onClick={() => setExpandedBreakdown(null)}
                aria-label="Fechar"
                style={{ width: '34px', height: '34px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>

            {expandedBreakdown === 'income' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                {/* Receitas Recebidas */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <h4 style={{ fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-primary)' }}>
                      Recebidos / Lançados ({allReceivablesList.length})
                    </h4>
                    <strong style={{ fontSize: '0.86rem', color: 'var(--color-primary)' }}>{formatBRL(totalIncome)}</strong>
                  </div>

                  {allReceivablesList.length === 0 ? (
                    <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', padding: '10px 0' }}>
                      Nenhum recebimento lançado neste mês.
                    </p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {allReceivablesList.map((rec) => {
                        const dt = rec.dateStr ? rec.dateStr.split('-').reverse().slice(0, 2).join('/') : '--/--';
                        return (
                          <div key={rec.id} style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '12px',
                            padding: '10px 12px',
                            borderRadius: '10px',
                            background: 'var(--bg-primary)',
                            border: '1px solid var(--border-glass)'
                          }}>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-title)', wordBreak: 'break-word' }}>
                                {rec.description}
                              </div>
                              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                                {dt} · {rec.tag} · {rec.owner}
                              </div>
                            </div>
                            <strong style={{ color: 'var(--color-primary)', fontSize: '0.92rem', whiteSpace: 'nowrap' }}>
                              {formatBRL(rec.value)}
                            </strong>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Receitas Previstas (Pendentes Recorrentes) */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <h4 style={{ fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-warning)' }}>
                      Previstos / Pendentes ({pendingReceivablesList.length})
                    </h4>
                    <strong style={{ fontSize: '0.86rem', color: 'var(--color-warning)' }}>{formatBRL(pendingReceivablesSum)}</strong>
                  </div>

                  {pendingReceivablesList.length === 0 ? (
                    <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', padding: '10px 0' }}>
                      Nenhum recebimento recorrente pendente.
                    </p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {pendingReceivablesList.map((rule) => {
                        const valRaw = rule.ValorEstimado || rule['Valor Estimado'] || 0;
                        const valNum = typeof valRaw === 'number' ? valRaw : parseFloat(String(valRaw)) || 0;
                        const dayVal = rule.DiaRecebimento || rule['Dia Recebimento'] || 10;
                        const owner = rule.Dono || rule.dono || 'Wesley';
                        return (
                          <div key={rule.ID || rule.id} style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '12px',
                            padding: '10px 12px',
                            borderRadius: '10px',
                            background: 'var(--bg-primary)',
                            border: '1px dashed var(--border-active)'
                          }}>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-title)', wordBreak: 'break-word' }}>
                                {rule.Descrição || rule.desc}
                              </div>
                              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                                Previsto dia {dayVal} · {owner}
                              </div>
                            </div>
                            <strong style={{ color: 'var(--text-main)', fontSize: '0.92rem', whiteSpace: 'nowrap' }}>
                              {formatBRL(valNum)}
                            </strong>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                {/* Despesas Pagas / Lançadas */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <h4 style={{ fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-danger)' }}>
                      Pagas / Lançadas ({allExpenses.length})
                    </h4>
                    <strong style={{ fontSize: '0.86rem', color: 'var(--color-danger)' }}>{formatBRL(totalPaid)}</strong>
                  </div>

                  {allExpenses.length === 0 ? (
                    <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', padding: '10px 0' }}>
                      Nenhuma despesa lançada neste mês.
                    </p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {allExpenses.map((exp) => {
                        const dt = exp.dateStr ? exp.dateStr.split('-').reverse().slice(0, 2).join('/') : '--/--';
                        return (
                          <div key={exp.id} style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '12px',
                            padding: '10px 12px',
                            borderRadius: '10px',
                            background: 'var(--bg-primary)',
                            border: '1px solid var(--border-glass)'
                          }}>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-title)', wordBreak: 'break-word' }}>
                                {exp.description}
                                {exp.value < 0 && (
                                  <span style={{
                                    marginLeft: '6px',
                                    fontSize: '0.7rem',
                                    fontWeight: 700,
                                    padding: '2px 6px',
                                    borderRadius: '999px',
                                    background: 'var(--color-primary-soft)',
                                    color: 'var(--color-primary)'
                                  }}>
                                    Crédito
                                  </span>
                                )}
                              </div>
                              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                                {dt} · {exp.tag} · {exp.paymentMethod} · {exp.listOwner}
                              </div>
                            </div>
                            <strong style={{
                              color: exp.value < 0 ? 'var(--color-primary)' : 'var(--text-title)',
                              fontSize: '0.92rem',
                              whiteSpace: 'nowrap'
                            }}>
                              {exp.value < 0 ? `- ${formatBRL(Math.abs(exp.value))}` : formatBRL(exp.value)}
                            </strong>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Despesas Pendentes (Recorrentes) */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <h4 style={{ fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-warning)' }}>
                      Recorrentes Pendentes ({pendingExpensesList.length})
                    </h4>
                    <strong style={{ fontSize: '0.86rem', color: 'var(--color-warning)' }}>{formatBRL(pendingExpensesSum)}</strong>
                  </div>

                  {pendingExpensesList.length === 0 ? (
                    <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', padding: '10px 0' }}>
                      Nenhuma conta recorrente pendente neste mês.
                    </p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {pendingExpensesList.map((rule) => {
                        const valRaw = rule.ValorEstimado || rule['Valor Estimado'] || 0;
                        const valNum = typeof valRaw === 'number' ? valRaw : parseFloat(String(valRaw)) || 0;
                        const dayVal = rule.DiaVencimento || rule['Dia Vencimento'] || 10;
                        const owner = rule.Dono || rule.dono || 'Compartilhado';
                        return (
                          <div key={rule.ID || rule.id} style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '12px',
                            padding: '10px 12px',
                            borderRadius: '10px',
                            background: 'var(--bg-primary)',
                            border: '1px dashed var(--border-active)'
                          }}>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-title)', wordBreak: 'break-word' }}>
                                {rule.Descrição || rule.desc}
                              </div>
                              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                                Vence dia {dayVal} · {owner}
                              </div>
                            </div>
                            <strong style={{ color: 'var(--text-main)', fontSize: '0.92rem', whiteSpace: 'nowrap' }}>
                              {formatBRL(valNum)}
                            </strong>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Footer Actions */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginTop: '20px', paddingTop: '14px', borderTop: '1px solid var(--border-glass)' }}>
              {onNavigate ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setExpandedBreakdown(null);
                    onNavigate('recurring');
                  }}
                  style={{ width: 'auto', padding: '8px 14px', fontSize: '0.84rem' }}
                >
                  Ir para Recorrentes
                </button>
              ) : <div />}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setExpandedBreakdown(null)}
                style={{ width: 'auto', padding: '8px 18px', fontSize: '0.84rem' }}
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
