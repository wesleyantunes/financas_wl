import React, { useState, useEffect, useCallback } from 'react';
import {
  getMonthData,
  getCreditCards,
  buildPaymentMethodOptions,
  DEFAULT_CREDIT_CARDS,
  addExpenses,
  updateRecurringRule,
  deleteRecurringRule,
  toggleSkipRecurringMonth,
  confirmPayment,
  undoPayment
} from '../services/api';
import type { Bill, RawExpense, RawRecurringRule, CreditCardItem } from '../services/api';
import { getInvoiceDueMonthForPurchase, isCardPaymentMethod } from '../utils/cardBilling';
import { findMatchingTransactionForRule, rawExpenseToMatchable } from '../utils/recurringMatch';
import { RecurringConfig } from './RecurringConfig';
import { LoadingState } from './LoadingState';
import { Check, AlertCircle, ChevronLeft, Pencil, Trash2, EyeOff, RotateCcw, Plus } from 'lucide-react';
import { notify } from '../utils/notify';
import { useEscape } from '../utils/useEscape';
import { Segmented } from './Segmented';
import { useLatestRequest } from '../utils/useLatestRequest';

interface RecurringPanelProps {
  url: string;
  token: string;
  currentUser: 'Wesley' | 'Luana';
  selectedMonth: string;
}

export const RecurringPanel: React.FC<RecurringPanelProps> = ({
  url,
  token,
  currentUser,
  selectedMonth
}) => {
  const [recurringType, setRecurringType] = useState<'expense' | 'receivable'>('expense');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState<{
    recurring: RawRecurringRule[];
    recurringReceivables: RawRecurringRule[];
    wesleyExpenses: RawExpense[];
    luanaExpenses: RawExpense[];
    wesleyReceivables: RawExpense[];
    luanaReceivables: RawExpense[];
    bills: Bill[];
    transfers: Bill[];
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
      notify.error(err instanceof Error ? err.message : 'Erro ao atualizar mês da conta recorrente.');
    } finally {
      setSkippingId(null);
    }
  };

  const [payingId, setPayingId] = useState<string | null>(null);

  const handleTogglePaid = async (bill: Bill) => {
    setPayingId(bill.id);
    try {
      if (bill.payment) {
        await undoPayment(bill.id);
        notify.success(`${bill.description} voltou para pendente.`);
      } else {
        await confirmPayment(bill.id, bill.value);
        notify.success(`${bill.description}: ${bill.kind === 'transfer' ? 'recebimento' : 'pagamento'} confirmado!`);
      }
      await fetchMonthData();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Não foi possível salvar o pagamento.');
    } finally {
      setPayingId(null);
    }
  };

  const beginRequest = useLatestRequest();
  const fetchMonthData = useCallback(async () => {
    const isCurrent = beginRequest();
    setLoading(true);
    setError('');
    try {
      const res = await getMonthData(url, token, selectedMonth);
      if (!isCurrent()) return;
      setData(res);
    } catch (err) {
      if (!isCurrent()) return;
      const errMsg = err instanceof Error ? err.message : 'Erro ao carregar dados consolidados.';
      setError(errMsg);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [beginRequest, url, token, selectedMonth]);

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
      notify.error('Por favor, insira um valor válido.');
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
      notify.error(err instanceof Error ? err.message : 'Erro ao confirmar pagamento.');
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
      notify.error('Por favor, insira um valor previsto válido.');
      return;
    }

    const dayNum = parseInt(editDueDay, 10);
    if (isNaN(dayNum) || dayNum < 1 || dayNum > 31) {
      notify.error('O dia deve ser entre 1 e 31.');
      return;
    }

    const ruleId = showEditModal.ID || showEditModal.id;
    if (!ruleId) {
      notify.error('Identificador da regra não encontrado.');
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
      notify.error(err instanceof Error ? err.message : 'Erro ao atualizar regra recorrente.');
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
      notify.error(err instanceof Error ? err.message : 'Erro ao excluir regra recorrente.');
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

  // Faturas e contas avulsas (as que já baixaram uma conta recorrente aparecem nela)
  const bills = recurringType === 'expense'
    ? (data?.bills || []).filter((bill) => !(bill.kind === 'expense' && matchedExpenseIds.has(bill.expenseIds[0])))
    : (data?.transfers || []);
  const visibleBills = activeTab === 'Todos' ? bills : bills.filter((bill) => bill.owner === activeTab);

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
              <span style={{ fontSize: '0.8rem', padding: '2px 8px', borderRadius: '12px', background: 'var(--color-warning-soft)', color: 'var(--color-warning)', fontWeight: 600, whiteSpace: 'nowrap', fontFamily: 'var(--font-sans)', letterSpacing: 0 }}>
                {pending.length} pendente{pending.length > 1 ? 's' : ''}
              </span>
            )}
            {paid.length > 0 && (
              <span style={{ fontSize: '0.8rem', padding: '2px 8px', borderRadius: '12px', background: 'var(--color-success-soft)', color: 'var(--color-success)', fontWeight: 600, whiteSpace: 'nowrap', fontFamily: 'var(--font-sans)', letterSpacing: 0 }}>
                {paid.length} {recurringType === 'expense' ? 'paga' : 'recebida'}{paid.length > 1 ? 's' : ''}
              </span>
            )}
          </div>
        </h3>

        {/* Pendentes Subsection */}
        {pending.length > 0 && (
          <div style={{ marginBottom: paid.length > 0 ? '20px' : '0' }}>
            <h4 style={{ fontSize: '0.86rem', fontFamily: 'var(--font-sans)', fontWeight: 600, letterSpacing: 0, color: 'var(--text-muted)', marginBottom: '8px' }}>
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
                      <div className="recurring-buttons">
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
            <h4 style={{ fontSize: '0.86rem', fontFamily: 'var(--font-sans)', fontWeight: 600, letterSpacing: 0, color: 'var(--text-muted)', marginBottom: '8px' }}>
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
                  <div key={rule.ID || rule.id} className="recurring-row">
                    <div style={{ textAlign: 'left', minWidth: 0 }}>
                      <strong style={{ display: 'block', color: 'var(--text-title)', wordBreak: 'break-word' }}>
                        {ruleTitle}
                      </strong>
                      <span style={{ fontSize: '0.8rem', color: 'var(--color-success)', display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                        <Check size={12} /> {recurringType === 'expense' ? 'Pago em' : 'Recebido em'} {formattedDate}
                        {showMatchedRef && (
                          <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                            · {matchedDesc}
                          </span>
                        )}
                      </span>
                    </div>

                    <div className="recurring-row-actions">
                      <strong style={{ color: 'var(--color-success)', whiteSpace: 'nowrap' }}>
                        R$ {finalVal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </strong>
                      <button 
                        type="button"
                        className="btn btn-secondary" 
                        onClick={() => handleOpenEdit(rule)}
                        title="Editar valor previsto e regra"
                        style={{ width: 'auto', padding: '6px 10px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '4px' }}
                      >
                        <Pencil size={13} /> Editar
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
            <h4 style={{ fontSize: '0.86rem', fontFamily: 'var(--font-sans)', fontWeight: 600, letterSpacing: 0, color: 'var(--text-muted)', marginBottom: '8px' }}>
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

  const renderBills = (list: Bill[]) => (
    <div className="glass-card" style={{ padding: '20px' }}>
      <h3 style={{ fontSize: '1.1rem', marginBottom: '16px', borderBottom: '1px solid var(--border-glass)', paddingBottom: '8px' }}>
        {recurringType === 'expense' ? 'Faturas e contas avulsas' : 'Repasses do cartão'}
      </h3>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {list.map((bill) => (
          <div key={bill.id} className="recurring-row">
            <div style={{ textAlign: 'left', minWidth: 0 }}>
              <strong style={{ display: 'block', color: 'var(--text-title)', wordBreak: 'break-word' }}>{bill.description}</strong>
              {bill.payment ? (
                <span style={{ fontSize: '0.8rem', color: 'var(--color-success)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Check size={12} /> {bill.kind === 'transfer' ? 'Recebido' : 'Pago'} em {bill.payment.paid_at.split('-').reverse().join('/')}
                  {Math.abs(bill.payment.amount - bill.value) >= 0.01 && (
                    <span style={{ color: 'var(--color-warning)' }}>
                      · o valor agora é R$ {bill.value.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </span>
                  )}
                </span>
              ) : (
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  {bill.kind === 'transfer' ? 'Previsto para dia' : 'Vence dia'} {Number(bill.dueDate.slice(8, 10))} · {bill.owner === 'Compartilhado' ? 'Dos dois' : bill.owner}
                </span>
              )}
            </div>
            <div className="recurring-row-actions">
              <strong style={{ color: bill.payment ? 'var(--color-success)' : 'var(--text-title)', whiteSpace: 'nowrap' }}>
                R$ {(bill.payment?.amount ?? bill.value).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
              </strong>
              <button
                type="button"
                className={`btn ${bill.payment ? 'btn-secondary' : 'btn-primary'}`}
                onClick={() => void handleTogglePaid(bill)}
                disabled={payingId === bill.id}
                aria-label={`${bill.payment ? 'Desfazer' : 'Confirmar'} ${bill.kind === 'transfer' ? 'recebimento' : 'pagamento'} de ${bill.description}`}
                style={{ width: 'auto', padding: '6px 12px', fontSize: '0.82rem' }}
              >
                {bill.payment ? 'Desfazer' : 'Confirmar'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  useEscape(() => {
    setShowConfirmModal(null);
    setShowEditModal(null);
  });

  return (
    <div style={{ width: '100%', maxWidth: '720px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      
      {/* Outer Type Switcher (Despesas vs Recebimentos) */}
      <Segmented
        label="Tipo de conta"
        value={recurringType}
        onChange={(next) => {
          setRecurringType(next);
          setActiveTab('Todos');
        }}
        options={[{ value: 'expense', label: 'A pagar' }, { value: 'receivable', label: 'A receber' }]}
      />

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
          {showConfig ? <ChevronLeft size={16} /> : <Plus size={16} />}
          {showConfig ? 'Voltar às contas' : recurringType === 'expense' ? 'Nova conta recorrente' : 'Novo recebimento recorrente'}
        </button>
      </div>

      {/* Settings / Config Form */}
      {showConfig ? (
        <RecurringConfig key={recurringType} url={url} token={token} onRuleAdded={fetchMonthData} mode={recurringType} />
      ) : (
        <>
          {/* Tabs switch (shows only when not in settings) */}
          {!loading && (
            <Segmented
              label="Filtrar por pessoa"
              value={activeTab}
              onChange={setActiveTab}
              options={(recurringType === 'expense'
                ? (['Todos', 'Compartilhado', 'Wesley', 'Luana'] as const)
                : (['Todos', 'Wesley', 'Luana'] as const)
              ).map((tab) => ({
                value: tab,
                label: tab === 'Compartilhado' ? 'Dos dois' : tab,
                count: (tab === 'Todos'
                  ? pendingRules
                  : (tab === 'Wesley' ? rulesWesley : tab === 'Luana' ? rulesLuana : rulesShared).filter((r) => !r.isPaid && !r.isSkipped)
                ).length + bills.filter((bill) => !bill.payment && (tab === 'Todos' || bill.owner === tab)).length
              }))}
            />
          )}

          {/* loading state */}
          {loading ? (
            <LoadingState message="Carregando contas recorrentes..." />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              {activeTab === 'Todos' && conciliatedRules.length === 0 && bills.length === 0 && (
                <div className="glass-card" style={{ padding: '40px 20px', textAlign: 'center' }}>
                  <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem' }}>
                    {recurringType === 'expense'
                      ? 'Nenhuma conta recorrente cadastrada para este mês.'
                      : 'Nenhum recebimento recorrente cadastrado para este mês.'}
                  </p>
                </div>
              )}

              {visibleBills.length > 0 && renderBills(visibleBills)}

              {activeTab === 'Todos' && (
                <>
                  {recurringType === 'expense' && renderCategorySection('Contas dos dois', rulesShared, 'Nenhuma conta compartilhada registrada.')}
                  {renderCategorySection(recurringType === 'expense' ? 'Contas de Wesley' : 'Recebimentos de Wesley', rulesWesley, recurringType === 'expense' ? 'Nenhuma conta de Wesley registrada.' : 'Nenhum recebimento de Wesley registrado.')}
                  {renderCategorySection(recurringType === 'expense' ? 'Contas de Luana' : 'Recebimentos de Luana', rulesLuana, recurringType === 'expense' ? 'Nenhuma conta de Luana registrada.' : 'Nenhum recebimento de Luana registrado.')}
                </>
              )}

              {activeTab === 'Compartilhado' && recurringType === 'expense' && (
                renderCategorySection('Contas dos dois', rulesShared, 'Nenhuma conta compartilhada registrada.', true)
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
        <div className="modal-backdrop">
          <div className="modal-sheet" role="dialog" aria-modal="true" style={{ maxWidth: '420px', padding: '24px' }}>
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
        <div className="modal-backdrop">
          <div className="modal-sheet" role="dialog" aria-modal="true" style={{ maxWidth: '440px', padding: '24px' }}>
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
