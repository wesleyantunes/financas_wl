import React, { useState, useEffect } from 'react';
import {
  addExpenses,
  getCategories,
  getCreditCards,
  buildPaymentMethodOptions,
  DEFAULT_EXPENSE_TAGS,
  DEFAULT_INCOME_TAGS,
  DEFAULT_CREDIT_CARDS
} from '../services/api';
import type { CreditCardItem } from '../services/api';
import { getInvoiceDueMonthForPurchase, isCardPaymentMethod } from '../utils/cardBilling';
import { TagMultiSelect } from './TagMultiSelect';
import { parseTags, serializeTags } from '../utils/tags';
import { Landmark, Calendar, FileText, Tag, Users, RefreshCw, AlertCircle, CheckCircle2, CreditCard, X } from 'lucide-react';

interface ExpenseFormProps {
  url: string;
  token: string;
  currentUser: 'Wesley' | 'Luana';
  isModal?: boolean;
  defaultMonth?: string;
  onSaved?: () => void;
  onClose?: () => void;
}

const DRAFT_STORAGE_KEY = 'finance_expense_form_draft_v1';

interface ExpenseDraft {
  entryType?: 'expense' | 'receivable';
  description?: string;
  value?: string;
  date?: string;
  selectedTag?: string;
  isShared?: boolean;
  wesleySplit?: number;
  isInstallment?: boolean;
  isCardCredit?: boolean;
  installments?: string;
  paymentMethod?: string;
}

const loadDraft = (): ExpenseDraft | null => {
  try {
    const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ExpenseDraft) : null;
  } catch {
    return null;
  }
};

const getInitialDate = (defaultMonth?: string) => {
  const today = new Date().toISOString().split('T')[0];
  if (!defaultMonth || today.startsWith(defaultMonth)) return today;
  return `${defaultMonth}-01`;
};

export const ExpenseForm: React.FC<ExpenseFormProps> = ({ url, token, currentUser, isModal = false, defaultMonth, onSaved, onClose }) => {
  const initialDraft = loadDraft();
  const [entryType, setEntryType] = useState<'expense' | 'receivable'>(initialDraft?.entryType || 'expense');
  const [expenseTags, setExpenseTags] = useState<string[]>(DEFAULT_EXPENSE_TAGS);
  const [incomeTags, setIncomeTags] = useState<string[]>(DEFAULT_INCOME_TAGS);
  const [description, setDescription] = useState(initialDraft?.description || '');
  const [value, setValue] = useState(initialDraft?.value || '');
  const [date, setDate] = useState(() => initialDraft?.date || getInitialDate(defaultMonth));
  const [selectedTag, setSelectedTag] = useState(initialDraft?.selectedTag || DEFAULT_EXPENSE_TAGS[0]);
  const [isShared, setIsShared] = useState(Boolean(initialDraft?.isShared));
  const [wesleySplit, setWesleySplit] = useState(initialDraft?.wesleySplit ?? 50);
  const [isInstallment, setIsInstallment] = useState(Boolean(initialDraft?.isInstallment));
  const [isCardCredit, setIsCardCredit] = useState(Boolean(initialDraft?.isCardCredit));
  const [installments, setInstallments] = useState(initialDraft?.installments || '2');
  const [creditCards, setCreditCards] = useState<CreditCardItem[]>(DEFAULT_CREDIT_CARDS);
  const [paymentMethod, setPaymentMethod] = useState<string>(
    initialDraft?.paymentMethod || 'Pix'
  );
  const paymentMethodOptions = buildPaymentMethodOptions(creditCards);

  useEffect(() => {
    try {
      const draft: ExpenseDraft = {
        entryType,
        description,
        value,
        date,
        selectedTag,
        isShared,
        wesleySplit,
        isInstallment,
        isCardCredit,
        installments,
        paymentMethod
      };
      sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {
      // ignora erro de quota
    }
  }, [entryType, description, value, date, selectedTag, isShared, wesleySplit, isInstallment, isCardCredit, installments, paymentMethod]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [toastMessage, setToastMessage] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([getCategories(), getCreditCards()]).then(([res, cardsRes]) => {
      if (!active) return;
      const exp = res.categories.filter((c) => c.type === 'expense' && c.active).map((c) => c.name);
      const inc = res.categories.filter((c) => c.type === 'income' && c.active).map((c) => c.name);
      if (exp.length > 0) {
        setExpenseTags(exp);
        setSelectedTag((prev) => (entryType === 'expense' && !exp.includes(prev) ? exp[0] : prev));
      }
      if (inc.length > 0) {
        setIncomeTags(inc);
      }
      setCreditCards(cardsRes.cards);
    });
    return () => {
      active = false;
    };
  }, [entryType]);

  const tagsList = entryType === 'expense' ? expenseTags : incomeTags;

  const handleEntryTypeChange = (type: 'expense' | 'receivable') => {
    setEntryType(type);
    setSelectedTag(type === 'expense' ? (expenseTags[0] || 'Outros') : (incomeTags[0] || 'Outros'));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!description.trim()) {
      setError('Por favor, digite uma descrição.');
      return;
    }

    const parsedValue = parseFloat(value);
    if (isNaN(parsedValue) || parsedValue <= 0) {
      setError('Por favor, digite um valor válido maior que zero.');
      return;
    }

    if (!date) {
      setError('Por favor, insira uma data.');
      return;
    }

    const parsedInstallments = parseInt(installments);
    const isCardMethod = isCardPaymentMethod(paymentMethod);
    const applyCredit = entryType === 'expense' && isCardMethod && isCardCredit;
    if (!applyCredit && isInstallment) {
      if (isNaN(parsedInstallments) || parsedInstallments < 2) {
        setError('O número de parcelas deve ser no mínimo 2.');
        return;
      }
    }

    setSubmitting(true);

    try {
      const generatedExpenses: unknown[][] = [];
      const baseDate = new Date(date + 'T00:00:00'); // Carrega em Hora Local do Navegador

      const formatLocalDate = (d: Date): string => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
      };

      if (entryType === 'receivable' && isInstallment) {
        const installmentValue = parseFloat((parsedValue / parsedInstallments).toFixed(2));
        for (let i = 0; i < parsedInstallments; i++) {
          const targetDate = new Date(baseDate);
          targetDate.setMonth(baseDate.getMonth() + i);

          const formattedDate = formatLocalDate(targetDate);
          const id = `rec_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 7)}`;
          const desc = `${description.trim()} (${String(i + 1).padStart(2, '0')}/${String(parsedInstallments).padStart(2, '0')})`;

          generatedExpenses.push([
            id,
            formattedDate,
            desc,
            installmentValue,
            selectedTag
          ]);
        }
      } else if (entryType === 'receivable') {
        const id = `rec_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        generatedExpenses.push([
          id,
          date,
          description.trim(),
          parsedValue,
          selectedTag
        ]);
      } else if (!applyCredit && isInstallment) {
        const installmentValue = parseFloat((parsedValue / parsedInstallments).toFixed(2));
        const installmentGroupId = `inst_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

        for (let i = 0; i < parsedInstallments; i++) {
          const targetDate = new Date(baseDate);
          targetDate.setMonth(baseDate.getMonth() + i);

          const formattedDate = formatLocalDate(targetDate);
          const id = `tx_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 7)}`;
          const desc = `${description} (${String(i + 1).padStart(2, '0')}/${String(parsedInstallments).padStart(2, '0')})`;

          generatedExpenses.push([
            id,
            formattedDate,
            desc,
            installmentValue,
            selectedTag,
            isShared,
            installmentGroupId,
            paymentMethod,
            isShared ? wesleySplit : ''
          ]);
        }
      } else {
        const id = `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const finalVal = applyCredit ? -Math.abs(parsedValue) : Math.abs(parsedValue);
        generatedExpenses.push([
          id,
          date,
          description,
          finalVal,
          selectedTag,
          isShared,
          "", // Sem ID de parcelamento
          paymentMethod,
          isShared ? wesleySplit : ''
        ]);
      }

      const tabName = entryType === 'expense' ? `Despesas [${currentUser}]` : `Recebimentos [${currentUser}]`;
      await addExpenses(url, token, tabName, generatedExpenses);

      // Feedback de Sucesso
      setToastMessage(
        entryType === 'receivable'
          ? isInstallment
            ? `${parsedInstallments} parcelas de recebimento gravadas!`
            : 'Recebimento cadastrado com sucesso!'
          : applyCredit
            ? 'Crédito / Cashback lançado na fatura!'
            : isInstallment
              ? `${parsedInstallments} parcelas gravadas com sucesso!`
              : 'Despesa cadastrada com sucesso!'
      );

      // Limpeza do formulário e do rascunho
      try {
        sessionStorage.removeItem(DRAFT_STORAGE_KEY);
      } catch {
        // ignora
      }
      setDescription('');
      setValue('');
      setDate(getInitialDate(defaultMonth));
      setSelectedTag(entryType === 'expense' ? (expenseTags[0] || 'Outros') : (incomeTags[0] || 'Outros'));
      setIsShared(false);
      setWesleySplit(50);
      setIsInstallment(false);
      setIsCardCredit(false);
      setInstallments('2');
      setPaymentMethod('Pix');

      if (onSaved) {
        onSaved();
      }

      setTimeout(() => {
        setToastMessage('');
      }, 2500);

    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ocorreu um erro ao enviar o lançamento.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ position: 'relative', width: '100%', maxWidth: '520px', margin: '0 auto' }}>

      {/* Toast Alert */}
      {toastMessage && (
        <div style={{
          position: 'fixed',
          top: '24px',
          left: '50%',
          transform: 'translateX(-50%)',
          backgroundColor: 'var(--bg-secondary)',
          border: '1px solid var(--color-primary)',
          borderRadius: '12px',
          padding: '12px 20px',
          color: 'var(--color-primary)',
          boxShadow: 'var(--shadow-lg)',
          zIndex: 2000,
          display: 'flex',
          alignItems: 'center',
          gap: '10px'
        }}>
          <CheckCircle2 size={18} />
          <span style={{ fontWeight: '600', fontSize: '0.9rem' }}>{toastMessage}</span>
        </div>
      )}

      <div className={isModal ? '' : 'glass-card'} style={{ width: '100%', padding: isModal ? '24px' : undefined }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px' }}>
          <div>
            <h2 style={{ fontSize: '1.3rem', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Landmark size={20} style={{ color: 'var(--color-primary)' }} />
              Novo Lançamento
            </h2>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
              Lançando como <strong style={{ color: 'var(--text-title)' }}>{currentUser}</strong>
            </p>
          </div>
          {isModal && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="btn-ghost"
              aria-label="Fechar"
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '10px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer'
              }}
            >
              <X size={20} />
            </button>
          )}
        </div>

        {/* Switch Despesa/Recebimento */}
        <div style={{
          display: 'flex',
          backgroundColor: 'var(--bg-tertiary)',
          borderRadius: '12px',
          padding: '4px',
          marginBottom: '20px'
        }}>
          <button
            type="button"
            onClick={() => handleEntryTypeChange('expense')}
            style={{
              flex: 1,
              padding: '9px 14px',
              borderRadius: '9px',
              border: 'none',
              backgroundColor: entryType === 'expense' ? 'var(--color-primary)' : 'transparent',
              color: entryType === 'expense' ? 'var(--text-on-primary)' : 'var(--text-muted)',
              fontWeight: '600',
              fontSize: '0.9rem',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px'
            }}
          >
            Despesa
          </button>
          <button
            type="button"
            onClick={() => handleEntryTypeChange('receivable')}
            style={{
              flex: 1,
              padding: '9px 14px',
              borderRadius: '9px',
              border: 'none',
              backgroundColor: entryType === 'receivable' ? 'var(--color-primary)' : 'transparent',
              color: entryType === 'receivable' ? 'var(--text-on-primary)' : 'var(--text-muted)',
              fontWeight: '600',
              fontSize: '0.9rem',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px'
            }}
          >
            Recebimento
          </button>
        </div>

        {error && (
          <div style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '10px',
            backgroundColor: 'var(--color-danger-glow)',
            border: '1px solid var(--color-danger)',
            borderRadius: '8px',
            padding: '12px 16px',
            color: 'var(--color-danger)',
            fontSize: '0.9rem',
            textAlign: 'left',
            marginBottom: '20px'
          }}>
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>

          {/* Descrição */}
          <div className="form-group">
            <label className="form-label" htmlFor="expense-desc">
              <FileText size={14} style={{ marginRight: '6px', verticalAlign: 'middle' }} />
              Descrição
            </label>
            <input
              id="expense-desc"
              type="text"
              className="form-control"
              placeholder={entryType === 'expense' ? "Ex: Supermercado, Combustível, Aluguel" : "Ex: Salário, Freelance, Rendimentos"}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={submitting}
              autoComplete="off"
            />
          </div>

          {/* Valor */}
          <div className="form-group">
            <label className="form-label" htmlFor="expense-value">
              Valor (R$)
            </label>
            <input
              id="expense-value"
              type="number"
              step="0.01"
              min="0.01"
              className="form-control"
              placeholder="0,00"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              disabled={submitting}
              autoComplete="off"
            />
          </div>

          {/* Data */}
          <div className="form-group">
            <label className="form-label" htmlFor="expense-date">
              <Calendar size={14} style={{ marginRight: '6px', verticalAlign: 'middle' }} />
              Data {entryType === 'expense' ? 'de Vencimento / Compra' : 'do Recebimento'}
            </label>
            <input
              id="expense-date"
              type="date"
              className="form-control"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              disabled={submitting}
            />
          </div>

          {/* Categoria / Tag (múltipla seleção) */}
          <div className="form-group">
            <label className="form-label">
              <Tag size={14} style={{ marginRight: '6px', verticalAlign: 'middle' }} />
              Categorias (Tag)
            </label>
            <TagMultiSelect
              options={tagsList}
              selected={parseTags(selectedTag)}
              onChange={(next) => setSelectedTag(serializeTags(next))}
              disabled={submitting}
            />
          </div>

          {/* Meio de Pagamento (somente para despesas) */}
          {entryType === 'expense' && (
            <div className="form-group">
              <label className="form-label" htmlFor="expense-payment-method">
                <CreditCard size={14} style={{ marginRight: '6px', verticalAlign: 'middle' }} />
                Meio de Pagamento
              </label>
              <select
                id="expense-payment-method"
                className="form-control"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                disabled={submitting}
                style={{ cursor: 'pointer' }}
              >
                {Array.from(new Set([...paymentMethodOptions, paymentMethod])).map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
              {isCardPaymentMethod(paymentMethod) && (() => {
                const matchedCard = creditCards.find(
                  (c) => c.payment_method === paymentMethod || (paymentMethod === 'Cartão Luana' && c.has_additional_luana)
                );
                const invoiceInfo = getInvoiceDueMonthForPurchase(
                  date,
                  matchedCard?.closing_day ?? 26,
                  matchedCard?.due_day ?? 10,
                  Boolean(matchedCard?.anticipate_weekend_closing)
                );
                if (!invoiceInfo) return null;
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
                    Entrará na fatura de <strong>{invoiceInfo.monthLabel}</strong> (fecha dia {invoiceInfo.effectiveClosingDay} · vence {invoiceInfo.dueDateFormatted})
                  </div>
                );
              })()}
              {isCardPaymentMethod(paymentMethod) && (
                <label style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  marginTop: '10px',
                  fontSize: '0.84rem',
                  fontWeight: 500,
                  color: 'var(--text-main)',
                  cursor: 'pointer'
                }}>
                  <input
                    type="checkbox"
                    checked={isCardCredit}
                    onChange={(e) => {
                      setIsCardCredit(e.target.checked);
                      if (e.target.checked) setIsInstallment(false);
                    }}
                    disabled={submitting}
                    style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)', cursor: 'pointer' }}
                  />
                  <span>Crédito / Cashback na fatura (abate do total)</span>
                </label>
              )}
            </div>
          )}

          {/* Toggles (Compartilhado & Parcelado) */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: entryType === 'expense' ? '1fr 1fr' : '1fr',
            gap: '12px',
            backgroundColor: 'var(--bg-secondary)',
            padding: '14px',
            borderRadius: '8px',
            border: '1px solid var(--border-glass)'
          }}>
            {/* Compartilhado (somente para despesas) */}
            {entryType === 'expense' && (
              <label style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                cursor: 'pointer',
                fontSize: '0.9rem',
                fontWeight: '500'
              }}>
                <input
                  type="checkbox"
                  checked={isShared}
                  onChange={(e) => setIsShared(e.target.checked)}
                  disabled={submitting}
                  style={{
                    width: '16px',
                    height: '16px',
                    accentColor: 'var(--color-primary)',
                    cursor: 'pointer'
                  }}
                />
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Users size={14} style={{ color: 'var(--text-muted)' }} />
                  Compartilhado
                </span>
              </label>
            )}

            {/* Parcelado (despesa e recebimento) */}
            <label style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              cursor: 'pointer',
              fontSize: '0.9rem',
              fontWeight: '500'
            }}>
              <input
                type="checkbox"
                checked={isInstallment}
                onChange={(e) => setIsInstallment(e.target.checked)}
                disabled={submitting || (entryType === 'expense' && isCardCredit)}
                style={{
                  width: '16px',
                  height: '16px',
                  accentColor: 'var(--color-primary)',
                  cursor: 'pointer'
                }}
              />
              <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <RefreshCw size={14} style={{ color: 'var(--text-muted)' }} />
                {entryType === 'receivable' ? 'Recebimento Parcelado' : 'Parcelado'}
              </span>
            </label>
          </div>

          {/* Divisão da Despesa Compartilhada */}
          {entryType === 'expense' && isShared && (() => {
            const totalNumeric = parseFloat(value) || 0;
            const wesleyAmount = (totalNumeric * wesleySplit) / 100;
            const luanaAmount = (totalNumeric * (100 - wesleySplit)) / 100;
            const fmtBRL = (v: number) =>
              new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);

            return (
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                padding: '14px 16px',
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border-glass)',
                borderRadius: '8px',
                animation: 'fade-in 0.2s ease'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem', fontWeight: 500 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                    <span style={{ color: '#00b4d8', fontWeight: 600 }}>Wesley {wesleySplit}%</span>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-title)', fontWeight: 700 }}>
                      {fmtBRL(wesleyAmount)}
                    </span>
                  </div>
                  <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>Divisão</span>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                    <span style={{ color: '#ff007f', fontWeight: 600 }}>Luana {100 - wesleySplit}%</span>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-title)', fontWeight: 700 }}>
                      {fmtBRL(luanaAmount)}
                    </span>
                  </div>
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  value={wesleySplit}
                  onChange={(e) => setWesleySplit(Number(e.target.value))}
                  disabled={submitting}
                  style={{ width: '100%', accentColor: 'var(--color-primary)', cursor: 'pointer' }}
                />
              </div>
            );
          })()}

          {/* Campos Adicionais de Parcelamento */}
          {isInstallment && !(entryType === 'expense' && isCardCredit) && (
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              padding: '16px',
              backgroundColor: 'var(--bg-secondary)',
              border: '1px solid var(--border-glass)',
              borderRadius: '8px',
              animation: 'slide-down 0.2s ease',
              textAlign: 'left'
            }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="expense-installments">
                  Número de Parcelas
                </label>
                <input
                  id="expense-installments"
                  type="number"
                  min="2"
                  max="120"
                  className="form-control"
                  value={installments}
                  onChange={(e) => setInstallments(e.target.value)}
                  disabled={submitting}
                />
              </div>
              {value && !isNaN(parseFloat(value)) && (
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', display: 'flex', justifyContent: 'space-between', marginTop: '4px' }}>
                  <span>Valor estimado por parcela:</span>
                  <strong style={{ color: 'var(--color-primary)' }}>
                    R$ {(parseFloat(value) / (parseInt(installments) || 2)).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </strong>
                </div>
              )}
            </div>
          )}

          {/* Submit Buttons */}
          <div style={{ display: 'flex', gap: '12px', marginTop: '10px' }}>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
              style={{ flex: 2 }}
            >
              {submitting ? 'Gravando...' : 'Confirmar Lançamento'}
            </button>
          </div>

        </form>
      </div>
    </div>
  );
};
