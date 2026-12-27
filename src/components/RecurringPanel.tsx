import React, { useState, useEffect, useCallback } from 'react';
import {
  getMonthData,
  getCreditCards,
  buildPaymentMethodOptions,
  DEFAULT_CREDIT_CARDS,
  addExpenses,
  updateRecurringRule,
  deleteRecurringRule,
  toggleSkipRecurringMonth
} from '../services/api';
import type { RawExpense, RawRecurringRule, CreditCardItem } from '../services/api';
import { getInvoiceDueMonthForPurchase, isCardPaymentMethod } from '../utils/cardBilling';
import { findMatchingTransactionForRule, rawExpenseToMatchable } from '../utils/recurringMatch';
import { RecurringConfig } from './RecurringConfig';
import { LoadingState } from './LoadingState';
import { Calendar, Check, AlertCircle, ChevronLeft, ChevronRight, Settings, Pencil, Trash2, EyeOff, RotateCcw } from 'lucide-react';

interface RecurringPanelProps {
  url: string;
  token: string;
  currentUser: 'Wesley' | 'Luana';
  selectedMonth?: string;
  onMonthChange?: (month: string) => void;
}

export const RecurringPanel: React.FC<RecurringPanelProps> = ({
  url,
  token,
  currentUser,
  selectedMonth: controlledMonth,
  onMonthChange
}) => {
  const [recurringType, setRecurringType] = useState<'expense' | 'receivable'>('expense');
  const [internalMonth, setInternalMonth] = useState(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  });
  const selectedMonth = controlledMonth || internalMonth;
  const setSelectedMonth = (next: string) => {
    if (onMonthChange) onMonthChange(next);
    else setInternalMonth(next);
  };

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

  // Modal and Config form toggles
  const [showConfig, setShowConfig] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState<RawRecurringRule | null>(null); // holds rule object when open
  const [confirmValue, setConfirmValue] = useState('');
  const [confirmDate, setConfirmDate] = useState('');
  const [confirmDescription, setConfirmDescription] = useState('');
  const [confirmNote, setConfirmNote] = useState('');
  const [confirmPaymentMethod, setConfirmPaymentMethod] = useState<string>('Pix');
  const [creditCards, setCreditCards] = useState<CreditCardItem[]>(DEFAULT_CREDIT_CARDS);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let active = true;
    getCreditCards().then((res) => {
      if (active) setCreditCards(res.cards);
    });
    return () => {
      active = false;
    };
  }, []);
  const [activeTab, setActiveTab] = useState<'Todos' | 'Wesley' | 'Luana' | 'Compartilhado'>('Todos');

  // Edit recurring rule modal states
  const [showEditModal, setShowEditModal] = useState<RawRecurringRule | null>(null);
  const [editDescription, setEditDescription] = useState('');
  const [editEstimatedValue, setEditEstimatedValue] = useState('');
  const [editDueDay, setEditDueDay] = useState('10');
  const [editStartMonth, setEditStartMonth] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editType, setEditType] = useState<'Fixo' | 'Variável'>('Fixo');
  const [editOwner, setEditOwner] = useState<'Wesley' | 'Luana' | 'Compartilhado'>('Compartilhado');
  const [savingEdit, setSavingEdit] = useState(false);
  const [skippingId, setSkippingId] = useState<string | null>(null);

  const handleToggleSkipMonth = async (rule: RawRecurringRule, skip: boolean) => {
    const ruleId = String(rule.ID || rule.id || '');
    if (!ruleId) return;
    setSkippingId(ruleId);
    try {
      await toggleSkipRecurringMonth(ruleId, selectedMonth, rule.skipped_months || [], skip);
      await fetchMonthData();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao atualizar mês da conta recorrente.');
    } finally {
      setSkippingId(null);
    }
  };

  const fetchMonthData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getMonthData(url, token, selectedMonth);
      setData(res);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Erro ao carregar dados consolidados.';
      setError(errMsg);
    } finally {
      setLoading(false);
    }
  }, [url, token, selectedMonth]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      await Promise.resolve();
      if (active) {
        fetchMonthData();
      }
    };
    run();
    return () => {
      active = false;
    };
  }, [fetchMonthData]);

  const handlePrevMonth = () => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const date = new Date(y, m - 2, 1);
    const ny = date.getFullYear();
    const nm = String(date.getMonth() + 1).padStart(2, '0');
    const next = `${ny}-${nm}`;
    if (next < '2027-01') return;
    setSelectedMonth(next);
  };

  const handleNextMonth = () => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const date = new Date(y, m, 1);
    const ny = date.getFullYear();
    const nm = String(date.getMonth() + 1).padStart(2, '0');
    setSelectedMonth(`${ny}-${nm}`);
  };

  const handleOpenConfirm = (rule: RawRecurringRule) => {
    const [year, monthStr] = selectedMonth.split('-');
    const dayStr = String(
      rule.DiaVencimento || 
      rule['Dia Vencimento'] || 
      rule.DiaRecebimento || 
      rule['Dia Recebimento'] || 
      10
    ).padStart(2, '0');
    
    setShowConfirmModal(rule);
    setConfirmValue(String(rule.ValorEstimado || rule['Valor Estimado'] || ''));
    setConfirmDescription(rule.Descrição || rule.desc || '');
    setConfirmNote(rule.notes || '');
    setConfirmDate(`${year}-${monthStr}-${dayStr}`);
    setConfirmPaymentMethod('Pix');
  };

  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showConfirmModal) return;

    const parsedValue = parseFloat(confirmValue);
    if (isNaN(parsedValue) || parsedValue <= 0) {
      alert('Por favor, insira um valor válido.');
      return;
    }

    setConfirming(true);

    try {
      const id = recurringType === 'expense'
        ? `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`
        : `rec_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const targetUser = showConfirmModal.Dono || showConfirmModal.dono || 'Compartilhado';
      const isShared = targetUser === 'Compartilhado';
      
      const tabName = recurringType === 'expense'
        ? `Despesas [${isShared ? currentUser : targetUser}]`
        : `Recebimentos [${targetUser}]`;
      const isReserveRule = /guardar|reserva|invest/i.test(confirmDescription);
      const ruleTag = recurringType === 'expense' && isReserveRule ? 'Investimentos' : 'Recorrentes';
      const finalDescription = confirmNote.trim()
        ? `${confirmDescription.trim()} — ${confirmNote.trim()}`
        : confirmDescription.trim();

      const row = recurringType === 'expense'
        ? [
            id,
            confirmDate,
            finalDescription,
            parsedValue,
            ruleTag,
            isShared,
            "", // Sem parcelamento
            confirmPaymentMethod // Meio de pagamento selecionado pelo usuário
          ]
        : [
            id,
            confirmDate,
            finalDescription,
            parsedValue,
            ruleTag
          ];

      await addExpenses(url, token, tabName, [row]);

      // Fechar modal e atualizar dados
      setShowConfirmModal(null);
      await fetchMonthData();

    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao confirmar pagamento.');
    } finally {
      setConfirming(false);
    }
  };

  const handleOpenEdit = (rule: RawRecurringRule) => {
    setShowEditModal(rule);
    setEditDescription(rule.Descrição || rule.desc || '');
    const val = rule.ValorEstimado !== undefined ? rule.ValorEstimado : (rule['Valor Estimado'] !== undefined ? rule['Valor Estimado'] : '');
    setEditEstimatedValue(String(val || ''));
    const day = rule.DiaVencimento || rule['Dia Vencimento'] || rule.DiaRecebimento || rule['Dia Recebimento'] || 10;
    setEditDueDay(String(day));
    setEditStartMonth(rule.start_month || '');
    setEditNotes(rule.notes || '');
    setEditType((rule.Tipo || rule.tipo) === 'Variável' ? 'Variável' : 'Fixo');
    const defaultOwner = recurringType === 'receivable' ? 'Wesley' : 'Compartilhado';
    setEditOwner((rule.Dono || rule.dono || defaultOwner) as 'Wesley' | 'Luana' | 'Compartilhado');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showEditModal) return;

    const valNum = parseFloat(editEstimatedValue);
    if (isNaN(valNum) || valNum <= 0) {
      alert('Por favor, insira um valor previsto válido.');
      return;
    }

    const dayNum = parseInt(editDueDay, 10);
    if (isNaN(dayNum) || dayNum < 1 || dayNum > 31) {
      alert('O dia deve ser entre 1 e 31.');
      return;
    }

    const ruleId = showEditModal.ID || showEditModal.id;
    if (!ruleId) {
      alert('Identificador da regra não encontrado.');
      return;
    }

    setSavingEdit(true);
    try {
      await updateRecurringRule(url, token, ruleId, {
        description: editDescription.trim(),
        estimated_value: valNum,
        due_day: dayNum,
        owner: editOwner,
        category_type: editType,
        start_month: editStartMonth || null,
        notes: editNotes.trim() || null
      });

      setShowEditModal(null);
      await fetchMonthData();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao atualizar regra recorrente.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteRule = async () => {
    if (!showEditModal) return;
    const ruleId = showEditModal.ID || showEditModal.id;
    if (!ruleId) return;

    if (!confirm(`Tem certeza que deseja excluir a regra "${editDescription}"?`)) {
      return;
    }

    setSavingEdit(true);
    try {
      await deleteRecurringRule(url, token, ruleId);
      setShowEditModal(null);
      await fetchMonthData();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao excluir regra recorrente.');
    } finally {
      setSavingEdit(false);
    }
  };

  // Conciliate local rules with actual month expenses/receivables
  const allExpenses = [
    ...(data?.wesleyExpenses || []),
    ...(data?.luanaExpenses || [])
  ];
  const allReceivables = [
    ...(data?.wesleyReceivables || []),
    ...(data?.luanaReceivables || [])
  ];

  const matchedExpenseIds = new Set<string>();
  const matchedReceivableIds = new Set<string>();

  const matchableExpenses = allExpenses.map((exp) => ({
    ...rawExpenseToMatchable(exp),
    raw: exp
  }));
  const matchableReceivables = allReceivables.map((rec) => ({
    ...rawExpenseToMatchable(rec),
    raw: rec
  }));

  const conciliatedRules = recurringType === 'expense'
    ? (data?.recurring || []).map(rule => {
        const isSkipped = Boolean(rule.skipped_months?.includes(selectedMonth));
        const matched = isSkipped ? undefined : findMatchingTransactionForRule(rule, matchableExpenses, matchedExpenseIds);

        if (matched) {
          matchedExpenseIds.add(matched.id);
        }

        return {
          rule,
          isPaid: !!matched,
          isSkipped,
          expense: matched?.raw
        };
      })
    : (data?.recurringReceivables || []).map(rule => {
        const isSkipped = Boolean(rule.skipped_months?.includes(selectedMonth));
        const matched = isSkipped ? undefined : findMatchingTransactionForRule(rule, matchableReceivables, matchedReceivableIds);

        if (matched) {
          matchedReceivableIds.add(matched.id);
        }

        return {
          rule,
          isPaid: !!matched,
          isSkipped,
          expense: matched?.raw
        };
      });

  const pendingRules = conciliatedRules.filter(r => !r.isPaid && !r.isSkipped);

  const rulesWesley = conciliatedRules.filter(r => (r.rule.Dono || r.rule.dono) === 'Wesley');
  const rulesLuana = conciliatedRules.filter(r => (r.rule.Dono || r.rule.dono) === 'Luana');
  const rulesShared = conciliatedRules.filter(r => (r.rule.Dono || r.rule.dono) === 'Compartilhado' || !(r.rule.Dono || r.rule.dono));

  const renderCategorySection = (
    title: string, 
    rules: typeof conciliatedRules, 
    emptyMessage: string, 
    showIfEmpty = false
  ) => {
    const pending = rules.filter(r => !r.isPaid && !r.isSkipped);
    const paid = rules.filter(r => r.isPaid);
    const skipped = rules.filter(r => r.isSkipped);

    if (rules.length === 0) {
      if (!showIfEmpty) return null;
      return (
        <div className="glass-card" style={{ padding: '20px', textAlign: 'center' }}>
          <h3 style={{ fontSize: '1.1rem', marginBottom: '12px', borderBottom: '1px solid var(--border-glass)', paddingBottom: '8px', color: 'var(--text-title)' }}>
            {title}
          </h3>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', padding: '20px 0' }}>
            {emptyMessage}
          </p>
        </div>
      );
    }

    return (
      <div className="glass-card" style={{ padding: '20px' }}>
        <h3 style={{
          fontSize: '1.1rem',
          marginBottom: '16px',
          borderBottom: '1px solid var(--border-glass)',
          paddingBottom: '8px',
          color: 'var(--text-title)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center'
        }}>
          <span>{title}</span>
          <div style={{ display: 'flex', gap: '8px' }}>
            {pending.length > 0 && (
              <span style={{ fontSize: '0.8rem', padding: '2px 8px', borderRadius: '12px', background: 'var(--color-danger-glow)', color: 'var(--color-danger)', fontWeight: 'bold' }}>
                {pending.length} pendente{pending.length > 1 ? 's' : ''}
              </span>
            )}
            {paid.length > 0 && (
              <span style={{ fontSize: '0.8rem', padding: '2px 8px', borderRadius: '12px', background: 'var(--color-primary-glow)', color: 'var(--color-primary)', fontWeight: 'bold' }}>
                {paid.length} {recurringType === 'expense' ? 'paga' : 'recebida'}{paid.length > 1 ? 's' : ''}
              </span>
            )}
          </div>
        </h3>

        {/* Pendentes Subsection */}
        {pending.length > 0 && (
          <div style={{ marginBottom: paid.length > 0 ? '20px' : '0' }}>
            <h4 style={{ fontSize: '0.8rem', color: 'var(--color-danger)', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Pendentes
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {pending.map(({ rule }) => {
                const estimatedVal = rule.ValorEstimado || rule['Valor Estimado'] || 0;
                const dayVal = rule.DiaVencimento || rule['Dia Vencimento'] || rule.DiaRecebimento || rule['Dia Recebimento'] || 10;
                const isVar = (rule.Tipo || rule.tipo) === 'Variável';

                return (
                  <div key={rule.ID || rule.id} className="recurring-row">
                    <div style={{ textAlign: 'left', minWidth: 0 }}>
                      <strong style={{ display: 'block', color: 'var(--text-title)', wordBreak: 'break-word' }}>{rule.Descrição || rule.desc}</strong>
                      <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                        {recurringType === 'expense' ? 'Vence dia' : 'Recebe dia'} {dayVal} {recurringType === 'expense' && isVar && <span style={{ color: 'var(--color-warning)' }}>(Variável)</span>}
                      </span>
                      {rule.notes && (
                        <span style={{ display: 'block', fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '2px', fontStyle: 'italic' }}>
                          {rule.notes}
                        </span>
                      )}
                    </div>

                    <div className="recurring-row-actions">
                      <strong style={{ color: 'var(--text-title)', whiteSpace: 'nowrap' }}>
                        R$ {estimatedVal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </strong>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => void handleToggleSkipMonth(rule, true)}
                          disabled={skippingId === String(rule.ID || rule.id)}
                          title="Desconsiderar esta conta apenas neste mês"
                          style={{ width: 'auto', padding: '6px 9px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--text-muted)' }}
                        >
                          <EyeOff size={13} /> Pular
                        </button>
                        <button 
                          type="button"
                          className="btn btn-secondary" 
                          onClick={() => handleOpenEdit(rule)}
                          title="Editar valor previsto e regra"
                          style={{ width: 'auto', padding: '6px 10px', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '5px' }}
                        >
                          <Pencil size={13} /> Editar
                        </button>
                        <button 
                          type="button"
                          className="btn btn-primary" 
                          onClick={() => handleOpenConfirm(rule)}
                          style={{ width: 'auto', padding: '6px 12px', fontSize: '0.82rem' }}
                        >
                          Confirmar
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Pagas/Recebidas Subsection */}
        {paid.length > 0 && (
          <div>
            <h4 style={{ fontSize: '0.8rem', color: 'var(--color-primary)', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              {recurringType === 'expense' ? 'Pagas' : 'Recebidos'}
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {paid.map(({ rule, expense }) => {
                const finalVal = expense ? (parseFloat(String(expense.Valor !== undefined ? expense.Valor : (expense.valor !== undefined ? expense.valor : 0))) || 0) : 0;
                const dateValRaw = expense ? (expense.Data || expense.data || '') : '';
                const dateStr = typeof dateValRaw === 'string' ? dateValRaw : (dateValRaw instanceof Date ? dateValRaw.toISOString() : '');
                const formattedDate = dateStr ? dateStr.split('T')[0].split('-').reverse().join('/') : 'Data desconhecida';

                const matchedDesc = expense ? String(expense.Descrição || expense.desc || '').trim() : '';
                const ruleTitle = String(rule.Descrição || rule.desc || '').trim();
                const showMatchedRef = matchedDesc && matchedDesc.toLowerCase() !== ruleTitle.toLowerCase();

                return (
                  <div key={rule.ID || rule.id} className="recurring-row" style={{ opacity: 0.85 }}>
                    <div style={{ textAlign: 'left', minWidth: 0 }}>
                      <strong style={{ display: 'block', color: 'var(--text-muted)', textDecoration: 'line-through', wordBreak: 'break-word' }}>
                        {ruleTitle}
                      </strong>
                      <span style={{ fontSize: '0.8rem', color: 'var(--color-primary)', display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                        <Check size={12} /> {recurringType === 'expense' ? 'Pago em' : 'Recebido em'} {formattedDate}
                        {showMatchedRef && (
                          <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                            · {matchedDesc}
                          </span>
                        )}
                      </span>
                    </div>

                    <div className="recurring-row-actions">
                      <strong style={{ color: 'var(--color-primary)', whiteSpace: 'nowrap' }}>
                        R$ {finalVal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </strong>
                      <button 
                        type="button"
                        className="btn btn-secondary" 
                        onClick={() => handleOpenEdit(rule)}
                        title="Editar valor previsto e regra"
                        style={{ width: 'auto', padding: '6px 10px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '4px' }}
                      >
                        <Pencil size={13} /> Editar Regra
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Desconsideradas neste mês */}
        {skipped.length > 0 && (
          <div style={{ marginTop: paid.length > 0 || pending.length > 0 ? '20px' : '0' }}>
            <h4 style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Desconsideradas neste mês ({skipped.length})
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {skipped.map(({ rule }) => {
                const ruleId = String(rule.ID || rule.id || '');
                const estimatedVal = rule.ValorEstimado || rule['Valor Estimado'] || 0;
                return (
                  <div key={ruleId} className="recurring-row" style={{ opacity: 0.65 }}>
                    <div style={{ textAlign: 'left', minWidth: 0 }}>
                      <strong style={{ display: 'block', color: 'var(--text-muted)', textDecoration: 'line-through', wordBreak: 'break-word' }}>
                        {rule.Descrição || rule.desc}
                      </strong>
                      <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <EyeOff size={12} /> Não será cobrada neste mês (R$ {estimatedVal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })})
                      </span>
                    </div>
                    <div className="recurring-row-actions">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => void handleToggleSkipMonth(rule, false)}
                        disabled={skippingId === ruleId}
                        style={{ width: 'auto', padding: '6px 10px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '5px' }}
                      >
                        <RotateCcw size={13} /> Restaurar
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  const getMonthName = (monthStr: string) => {
    const [y, m] = monthStr.split('-').map(Number);
    const date = new Date(y, m - 1, 1);
    return date.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  };

  return (
    <div style={{ width: '100%', maxWidth: '720px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      
      {/* Outer Type Switcher (Despesas vs Recebimentos) */}
      <div style={{
        display: 'flex',
        backgroundColor: 'var(--bg-secondary)',
        borderRadius: '8px',
        padding: '4px',
        border: '1px solid var(--border-glass)'
      }}>
        <button
          type="button"
          onClick={() => {
            setRecurringType('expense');
            setActiveTab('Todos');
          }}
          style={{
            flex: 1,
            padding: '10px 16px',
            borderRadius: '6px',
            border: 'none',
            backgroundColor: recurringType === 'expense' ? 'var(--color-primary)' : 'transparent',
            color: recurringType === 'expense' ? 'var(--text-on-primary)' : 'var(--text-muted)',
            fontWeight: '600',
            fontSize: '0.9rem',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            textAlign: 'center'
          }}
        >
          Despesas Recorrentes
        </button>
        <button
          type="button"
          onClick={() => {
            setRecurringType('receivable');
            setActiveTab('Todos');
          }}
          style={{
            flex: 1,
            padding: '10px 16px',
            borderRadius: '6px',
            border: 'none',
            backgroundColor: recurringType === 'receivable' ? 'var(--color-primary)' : 'transparent',
            color: recurringType === 'receivable' ? 'var(--text-on-primary)' : 'var(--text-muted)',
            fontWeight: '600',
            fontSize: '0.9rem',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            textAlign: 'center'
          }}
        >
          Recebimentos Recorrentes
        </button>
      </div>

      {/* Month Selector Header */}
      <div className="glass-card" style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '16px 20px',
        backgroundColor: 'var(--bg-secondary)'
      }}>
        <button className="btn btn-secondary" onClick={handlePrevMonth} style={{ width: 'auto', padding: '8px 12px' }}>
          <ChevronLeft size={18} />
        </button>
        <h2 style={{ fontSize: '1.2rem', textTransform: 'capitalize', margin: 0, flex: 1, textAlign: 'center' }}>
          <Calendar size={18} style={{ color: 'var(--color-primary)', marginRight: '8px', verticalAlign: 'middle' }} />
          {getMonthName(selectedMonth)}
        </h2>
        <button className="btn btn-secondary" onClick={handleNextMonth} style={{ width: 'auto', padding: '8px 12px' }}>
          <ChevronRight size={18} />
        </button>
      </div>

      {error && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          backgroundColor: 'var(--color-danger-glow)',
          border: '1px solid var(--color-danger)',
          borderRadius: '8px',
          padding: '12px 16px',
          color: 'var(--color-danger)',
          fontSize: '0.9rem',
          textAlign: 'left'
        }}>
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {/* Action Bar */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
        <button 
          className="btn btn-secondary" 
          onClick={() => setShowConfig(!showConfig)}
          style={{ width: 'auto', display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 16px' }}
        >
          {showConfig ? <Calendar size={16} /> : <Settings size={16} />}
          {showConfig ? 'Ver Pendências' : 'Configurar Contas'}
        </button>
      </div>

      {/* Settings / Config Form */}
      {showConfig ? (
        <RecurringConfig key={recurringType} url={url} token={token} onRuleAdded={fetchMonthData} mode={recurringType} />
      ) : (
        <>
          {/* Tabs switch (shows only when not in settings) */}
          {!loading && (
            <div style={{
              display: 'flex',
              gap: '8px',
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-glass)',
              borderRadius: '12px',
              padding: '6px',
              marginBottom: '8px'
            }}>
              {(recurringType === 'expense'
                ? (['Todos', 'Compartilhado', 'Wesley', 'Luana'] as const)
                : (['Todos', 'Wesley', 'Luana'] as const)
              ).map(tab => {
                const isActive = activeTab === tab;
                const count = tab === 'Todos'
                  ? pendingRules.length
                  : tab === 'Wesley'
                    ? rulesWesley.filter(r => !r.isPaid).length
                    : tab === 'Luana'
                      ? rulesLuana.filter(r => !r.isPaid).length
                      : rulesShared.filter(r => !r.isPaid).length;

                return (
                  <button
                    key={tab}
                    onClick={() => setActiveTab(tab)}
                    style={{
                      flex: 1,
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: 'none',
                      background: isActive ? 'var(--color-primary)' : 'transparent',
                      color: isActive ? 'var(--text-on-primary)' : 'var(--text-muted)',
                      fontWeight: isActive ? '700' : '500',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      transition: 'all 0.2s ease',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px'
                    }}
                  >
                    {tab}
                    {count > 0 && (
                      <span style={{
                        fontSize: '0.75rem',
                        padding: '2px 6px',
                        borderRadius: '10px',
                        background: isActive ? 'rgba(0, 0, 0, 0.15)' : 'var(--color-danger)',
                        color: isActive ? 'var(--text-on-primary)' : '#fff',
                        fontWeight: 'bold'
                      }}>
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* loading state */}
          {loading ? (
            <LoadingState message="Carregando contas recorrentes..." />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              {activeTab === 'Todos' && conciliatedRules.length === 0 && (
                <div className="glass-card" style={{ padding: '40px 20px', textAlign: 'center' }}>
                  <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem' }}>
                    {recurringType === 'expense'
                      ? 'Nenhuma conta recorrente cadastrada para este mês.'
                      : 'Nenhum recebimento recorrente cadastrado para este mês.'}
                  </p>
                </div>
              )}

              {activeTab === 'Todos' && (
                <>
                  {recurringType === 'expense' && renderCategorySection('Contas Compartilhadas', rulesShared, 'Nenhuma conta compartilhada registrada.')}
                  {renderCategorySection(recurringType === 'expense' ? 'Contas de Wesley' : 'Recebimentos de Wesley', rulesWesley, recurringType === 'expense' ? 'Nenhuma conta de Wesley registrada.' : 'Nenhum recebimento de Wesley registrado.')}
                  {renderCategorySection(recurringType === 'expense' ? 'Contas de Luana' : 'Recebimentos de Luana', rulesLuana, recurringType === 'expense' ? 'Nenhuma conta de Luana registrada.' : 'Nenhum recebimento de Luana registrado.')}
                </>
              )}

              {activeTab === 'Compartilhado' && recurringType === 'expense' && (
                renderCategorySection('Contas Compartilhadas', rulesShared, 'Nenhuma conta compartilhada registrada.', true)
              )}

              {activeTab === 'Wesley' && (
                renderCategorySection(recurringType === 'expense' ? 'Contas de Wesley' : 'Recebimentos de Wesley', rulesWesley, recurringType === 'expense' ? 'Nenhuma conta de Wesley registrada.' : 'Nenhum recebimento de Wesley registrado.', true)
              )}

              {activeTab === 'Luana' && (
                renderCategorySection(recurringType === 'expense' ? 'Contas de Luana' : 'Recebimentos de Luana', rulesLuana, recurringType === 'expense' ? 'Nenhuma conta de Luana registrada.' : 'Nenhum recebimento de Luana registrado.', true)
              )}
            </div>
          )}
        </>
      )}

      {/* Confirmation Modal */}
      {showConfirmModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          backgroundColor: 'rgba(15, 23, 42, 0.45)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 2000
        }}>
          <div className="glass-card" style={{ width: '90%', maxWidth: '420px', padding: '28px', backgroundColor: 'var(--bg-secondary)' }}>
            <h3 style={{ fontSize: '1.2rem', marginBottom: '8px' }}>
              {recurringType === 'expense' ? 'Confirmar Pagamento' : 'Confirmar Recebimento'}
            </h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '20px' }}>
              Ajuste os dados reais {recurringType === 'expense' ? 'da conta' : 'do recebimento'} <strong>{showConfirmModal.Descrição || showConfirmModal.desc}</strong>
            </p>

            <form onSubmit={handleConfirmPayment} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">Descrição Lançada</label>
                <input
                  type="text"
                  className="form-control"
                  value={confirmDescription}
                  onChange={(e) => setConfirmDescription(e.target.value)}
                  disabled={confirming}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">Observação / Parcela do mês (opcional)</label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="Ex: Parcela 03/12, Pix da mãe..."
                  value={confirmNote}
                  onChange={(e) => setConfirmNote(e.target.value)}
                  disabled={confirming}
                />
                <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                  Fica salvo junto ao lançamento no Extrato e em {recurringType === 'expense' ? 'Pagas' : 'Recebidos'}.
                </span>
              </div>

              <div className="form-group">
                <label className="form-label">
                  {recurringType === 'expense' ? 'Valor Real Pago (R$)' : 'Valor Real Recebido (R$)'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="form-control"
                  value={confirmValue}
                  onChange={(e) => setConfirmValue(e.target.value)}
                  disabled={confirming}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">
                  {recurringType === 'expense' ? 'Data de Pagamento' : 'Data de Recebimento'}
                </label>
                <input
                  type="date"
                  className="form-control"
                  value={confirmDate}
                  onChange={(e) => setConfirmDate(e.target.value)}
                  disabled={confirming}
                  required
                />
              </div>
 
              {recurringType === 'expense' && (
                <div className="form-group">
                  <label className="form-label">Meio de Pagamento</label>
                  <select
                    className="form-control"
                    value={confirmPaymentMethod}
                    onChange={(e) => setConfirmPaymentMethod(e.target.value)}
                    disabled={confirming}
                  >
                    {buildPaymentMethodOptions(creditCards).map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                  {isCardPaymentMethod(confirmPaymentMethod) && (() => {
                    const matchedCard = creditCards.find(
                      (c) => c.payment_method === confirmPaymentMethod || (confirmPaymentMethod === 'Cartão Luana' && c.has_additional_luana)
                    );
                    const info = getInvoiceDueMonthForPurchase(
                      confirmDate,
                      matchedCard?.closing_day ?? 26,
                      matchedCard?.due_day ?? 10,
                      Boolean(matchedCard?.anticipate_weekend_closing)
                    );
                    if (!info) return null;
                    return (
                      <div style={{
                        marginTop: '6px',
                        fontSize: '0.78rem',
                        color: 'var(--color-primary)',
                        background: 'var(--color-primary-soft)',
                        padding: '6px 10px',
                        borderRadius: '8px',
                        fontWeight: 500
                      }}>
                        Fatura e competência de <strong>{info.monthLabel}</strong> (vence {info.dueDateFormatted})
                      </div>
                    );
                  })()}
                </div>
              )}

              <div style={{ display: 'flex', gap: '12px', marginTop: '8px' }}>
                <button 
                  type="button" 
                  className="btn btn-secondary" 
                  onClick={() => setShowConfirmModal(null)}
                  disabled={confirming}
                  style={{ flex: 1 }}
                >
                  Cancelar
                </button>
                <button 
                  type="submit" 
                  className="btn btn-primary" 
                  disabled={confirming}
                  style={{ flex: 1.5 }}
                >
                  {confirming ? 'Registrando...' : 'Confirmar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Edição da Regra Recorrente */}
      {showEditModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          backgroundColor: 'rgba(15, 23, 42, 0.45)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 2000
        }}>
          <div className="glass-card" style={{ width: '90%', maxWidth: '440px', padding: '28px', backgroundColor: 'var(--bg-secondary)' }}>
            <h3 style={{ fontSize: '1.2rem', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Pencil size={18} style={{ color: 'var(--color-primary)' }} />
              {recurringType === 'expense' ? 'Editar Despesa Recorrente' : 'Editar Recebimento Recorrente'}
            </h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '20px' }}>
              Altere o valor previsto e as configurações da regra <strong>{showEditModal.Descrição || showEditModal.desc}</strong>
            </p>

            <form onSubmit={handleSaveEdit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">Descrição</label>
                <input
                  type="text"
                  className="form-control"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  disabled={savingEdit}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label" style={{ fontWeight: '600', color: 'var(--color-primary)' }}>
                  Valor Previsto / Estimado (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="form-control"
                  style={{ fontSize: '1.1rem', fontWeight: 'bold' }}
                  value={editEstimatedValue}
                  onChange={(e) => setEditEstimatedValue(e.target.value)}
                  disabled={savingEdit}
                  required
                  autoFocus
                />
              </div>

              <div className="form-group">
                <label className="form-label">
                  {recurringType === 'expense' ? 'Dia de Vencimento (1 a 31)' : 'Dia de Recebimento (1 a 31)'}
                </label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  className="form-control"
                  value={editDueDay}
                  onChange={(e) => setEditDueDay(e.target.value)}
                  disabled={savingEdit}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">Começa a partir do mês (opcional)</label>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input
                    type="month"
                    min="2027-01"
                    className="form-control"
                    value={editStartMonth}
                    onChange={(e) => setEditStartMonth(e.target.value)}
                    disabled={savingEdit}
                    style={{ flex: 1 }}
                  />
                  {editStartMonth && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setEditStartMonth('')}
                      disabled={savingEdit}
                      style={{ width: 'auto', padding: '8px 10px', fontSize: '0.78rem' }}
                    >
                      Limpar
                    </button>
                  )}
                </div>
                <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                  Meses anteriores a este não mostrarão nem somarão esta conta.
                </span>
              </div>

              <div className="form-group">
                <label className="form-label">Observação / Detalhe da regra (opcional)</label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="Ex: Parcela recebida da mãe (12x)..."
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  disabled={savingEdit}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Dono / Responsável</label>
                <select
                  className="form-control"
                  value={editOwner}
                  onChange={(e) => setEditOwner(e.target.value as 'Wesley' | 'Luana' | 'Compartilhado')}
                  disabled={savingEdit}
                >
                  {recurringType === 'expense' && <option value="Compartilhado">Compartilhado</option>}
                  <option value="Wesley">Wesley</option>
                  <option value="Luana">Luana</option>
                </select>
              </div>

              {recurringType === 'expense' && (
                <div className="form-group">
                  <label className="form-label">Tipo de Despesa</label>
                  <select
                    className="form-control"
                    value={editType}
                    onChange={(e) => setEditType(e.target.value as 'Fixo' | 'Variável')}
                    disabled={savingEdit}
                  >
                    <option value="Fixo">Fixo</option>
                    <option value="Variável">Variável</option>
                  </select>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '12px' }}>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={handleDeleteRule}
                  disabled={savingEdit}
                  style={{ width: 'auto', padding: '8px 14px', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Trash2 size={14} /> Excluir
                </button>

                <div style={{ display: 'flex', gap: '10px' }}>
                  <button 
                    type="button" 
                    className="btn btn-secondary" 
                    onClick={() => setShowEditModal(null)}
                    disabled={savingEdit}
                    style={{ width: 'auto', padding: '8px 16px' }}
                  >
                    Cancelar
                  </button>
                  <button 
                    type="submit" 
                    className="btn btn-primary" 
                    disabled={savingEdit}
                    style={{ width: 'auto', padding: '8px 20px' }}
                  >
                    {savingEdit ? 'Salvando...' : 'Salvar Alterações'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
