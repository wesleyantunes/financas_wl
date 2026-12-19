import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  getCardInvoiceExpenses,
  getCreditCards,
  addCreditCard,
  updateCreditCard,
  getCategories,
  DEFAULT_EXPENSE_TAGS,
  DEFAULT_CREDIT_CARDS,
  addExpenses,
  deleteExpense,
  updateExpense,
  deleteInstallments,
  updateInstallments
} from '../services/api';
import type { RawExpense, CreditCardItem } from '../services/api';
import { getInvoiceCycleRange, getInvoiceDueMonthForPurchase } from '../utils/cardBilling';
import { LoadingState } from './LoadingState';
import { TagMultiSelect } from './TagMultiSelect';
import { parseTags, serializeTags } from '../utils/tags';
import {
  Calendar,
  CreditCard,
  Users,
  User,
  Trash2,
  Edit2,
  AlertCircle,
  CheckCircle2,
  Plus,
  Minus,
  X,
  Tag as TagIcon,
  FileText,
  Wifi,
  Settings2,
  Check
} from 'lucide-react';

interface CardInvoicePanelProps {
  url: string;
  token: string;
  currentUser: 'Wesley' | 'Luana';
  selectedMonth?: string;
  onMonthChange?: (month: string) => void;
}

interface NormalizedExpense {
  id: string;
  date: string;
  description: string;
  value: number;
  tag: string;
  isShared: boolean;
  installmentGroupId: string;
  owner: 'Wesley' | 'Luana';
  paymentMethod: string;
  raw: RawExpense;
}

const CARD_THEMES: Record<string, { label: string; gradient: string; accent: string }> = {
  emerald: {
    label: 'Verde',
    gradient: 'linear-gradient(135deg, #065F46 0%, #059669 55%, #10B981 100%)',
    accent: '#10B981'
  },
  purple: {
    label: 'Roxo',
    gradient: 'linear-gradient(135deg, #4C1D95 0%, #7C3AED 55%, #A855F7 100%)',
    accent: '#8B5CF6'
  },
  carbon: {
    label: 'Black',
    gradient: 'linear-gradient(135deg, #0F172A 0%, #1E293B 55%, #334155 100%)',
    accent: '#475569'
  },
  blue: {
    label: 'Azul',
    gradient: 'linear-gradient(135deg, #1E3A8A 0%, #2563EB 55%, #3B82F6 100%)',
    accent: '#3B82F6'
  },
  amber: {
    label: 'Laranja',
    gradient: 'linear-gradient(135deg, #9A3412 0%, #EA580C 55%, #F97316 100%)',
    accent: '#F97316'
  },
  rose: {
    label: 'Vinho',
    gradient: 'linear-gradient(135deg, #881337 0%, #BE123C 55%, #E11D48 100%)',
    accent: '#E11D48'
  }
};

const formatBRL = (val: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);

const getCardMethods = (card: CreditCardItem): string[] =>
  card.has_additional_luana ? [card.payment_method, 'Cartão Luana'] : [card.payment_method];

export const CardInvoicePanel: React.FC<CardInvoicePanelProps> = ({
  url,
  token,
  currentUser,
  selectedMonth: controlledMonth
}) => {
  const [internalMonth] = useState(() => {
    const now = new Date();
    const cur = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return cur < '2027-01' ? '2027-01' : cur;
  });
  const selectedMonth = controlledMonth || internalMonth;

  // Cartões (Wallet)
  const [cards, setCards] = useState<CreditCardItem[]>(DEFAULT_CREDIT_CARDS);
  const [cardsFallback, setCardsFallback] = useState(false);
  const [selectedCardId, setSelectedCardId] = useState<string>(DEFAULT_CREDIT_CARDS[0].id);
  const [cardTotals, setCardTotals] = useState<Record<string, number>>({});

  // Transações do cartão selecionado
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [expenses, setExpenses] = useState<NormalizedExpense[]>([]);
  const [isFormOpen, setIsFormOpen] = useState(false);

  // Form nova compra / crédito
  const [availableTags, setAvailableTags] = useState<string[]>(DEFAULT_EXPENSE_TAGS);
  const [description, setDescription] = useState('');
  const [value, setValue] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [selectedTag, setSelectedTag] = useState(DEFAULT_EXPENSE_TAGS[0]);
  const [isShared, setIsShared] = useState(false);
  const [isCredit, setIsCredit] = useState(false);
  const [isInstallment, setIsInstallment] = useState(false);
  const [installments, setInstallments] = useState('2');
  const [subCardHolder, setSubCardHolder] = useState<'Wesley' | 'Luana'>(currentUser);
  const [submitting, setSubmitting] = useState(false);
  const [toastMessage, setToastMessage] = useState('');

  // Modal editar lançamento
  const [editingExpense, setEditingExpense] = useState<NormalizedExpense | null>(null);
  const [editDescription, setEditDescription] = useState('');
  const [editValue, setEditValue] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editTag, setEditTag] = useState('');
  const [editIsShared, setEditIsShared] = useState(false);
  const [editIsCredit, setEditIsCredit] = useState(false);
  const [editApplyFuture, setEditApplyFuture] = useState(false);
  const [saving, setSaving] = useState(false);

  // Modal excluir lançamento
  const [deletingExpense, setDeletingExpense] = useState<NormalizedExpense | null>(null);
  const [deleteOption, setDeleteOption] = useState<'single' | 'future' | null>(null);
  const [removing, setRemoving] = useState(false);

  // Modal cadastrar / editar cartão
  const [showCardModal, setShowCardModal] = useState(false);
  const [editingCard, setEditingCard] = useState<CreditCardItem | null>(null);
  const [cardName, setCardName] = useState('');
  const [cardOwner, setCardOwner] = useState<'Wesley' | 'Luana'>('Wesley');
  const [cardClosingDay, setCardClosingDay] = useState('26');
  const [cardDueDay, setCardDueDay] = useState('10');
  const [cardColor, setCardColor] = useState('purple');
  const [cardHasAdditional, setCardHasAdditional] = useState(false);
  const [cardAnticipateWeekend, setCardAnticipateWeekend] = useState(false);
  const [savingCard, setSavingCard] = useState(false);
  const [cardModalError, setCardModalError] = useState('');

  const activeCards = useMemo(() => cards.filter((c) => c.active), [cards]);
  const selectedCard = useMemo(
    () => activeCards.find((c) => c.id === selectedCardId) || activeCards[0] || DEFAULT_CREDIT_CARDS[0],
    [activeCards, selectedCardId]
  );

  // Carrega categorias e cartões
  const loadCardsAndTags = useCallback(async () => {
    const [cardsRes, catsRes] = await Promise.all([getCreditCards(), getCategories()]);
    const loadedCards = cardsRes.cards.filter((c) => c.active);
    setCards(cardsRes.cards);
    setCardsFallback(Boolean(cardsRes.fromFallback));
    if (loadedCards.length > 0) {
      setSelectedCardId((prev) => (loadedCards.some((c) => c.id === prev) ? prev : loadedCards[0].id));
    }

    const expTags = catsRes.categories.filter((c) => c.type === 'expense' && c.active).map((c) => c.name);
    if (expTags.length > 0) {
      setAvailableTags(expTags);
      setSelectedTag((prev) => (expTags.includes(prev) ? prev : expTags[0]));
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      await Promise.resolve();
      if (active) await loadCardsAndTags();
    };
    run();
    return () => {
      active = false;
    };
  }, [loadCardsAndTags]);

  // Carrega totais de todos os cartões ativos (visão geral na Wallet) + detalhes do cartão selecionado
  const fetchWalletData = useCallback(async () => {
    if (!selectedCard) return;
    setLoading(true);
    setError('');
    try {
      const parseList = (list: RawExpense[], owner: 'Wesley' | 'Luana'): NormalizedExpense[] =>
        (list || []).map((exp) => {
          const valRaw = exp.Valor !== undefined ? exp.Valor : exp.valor;
          const valor = typeof valRaw === 'number' ? valRaw : parseFloat(String(valRaw || 0)) || 0;
          const shared = exp.Compartilhado === true || String(exp.Compartilhado).toLowerCase() === 'true';
          const rawDate = exp.Data || exp.data || '';
          const dateStr = typeof rawDate === 'string'
            ? rawDate.split('T')[0]
            : (rawDate instanceof Date ? rawDate.toISOString().split('T')[0] : '');
          const meioPagamento = String(exp['Meio de Pagamento'] || exp.meioPagamento || 'Pix');

          return {
            id: exp.ID || exp.id || '',
            date: dateStr,
            description: exp.Descrição || exp.desc || 'Sem descrição',
            value: valor,
            tag: exp.Tag || exp.tag || 'Outros',
            isShared: shared,
            installmentGroupId: exp['ID Parcelamento'] || '',
            owner,
            paymentMethod: meioPagamento,
            raw: exp
          };
        });

      const results = await Promise.all(
        activeCards.map(async (card) => {
          const res = await getCardInvoiceExpenses(
            selectedMonth,
            getCardMethods(card),
            card.closing_day,
            card.due_day,
            Boolean(card.anticipate_weekend_closing)
          );
          const combined = [
            ...parseList(res.wesleyExpenses || [], 'Wesley'),
            ...parseList(res.luanaExpenses || [], 'Luana')
          ].sort((a, b) => b.date.localeCompare(a.date));

          const total = combined.reduce((acc, item) => acc + item.value, 0);
          return { cardId: card.id, combined, total };
        })
      );

      const totalsMap: Record<string, number> = {};
      results.forEach((r) => {
        totalsMap[r.cardId] = r.total;
      });
      setCardTotals(totalsMap);

      const currentResult = results.find((r) => r.cardId === selectedCard.id);
      setExpenses(currentResult ? currentResult.combined : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar faturas de cartões.');
    } finally {
      setLoading(false);
    }
  }, [activeCards, selectedCard, selectedMonth]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      await Promise.resolve();
      if (active) await fetchWalletData();
    };
    run();
    return () => {
      active = false;
    };
  }, [fetchWalletData]);

  // Handlers de cadastro / edição de cartão
  const handleOpenNewCard = () => {
    setEditingCard(null);
    setCardName('');
    setCardOwner(currentUser);
    setCardClosingDay('26');
    setCardDueDay('10');
    setCardColor('purple');
    setCardHasAdditional(false);
    setCardAnticipateWeekend(false);
    setCardModalError('');
    setShowCardModal(true);
  };

  const handleOpenEditCard = (card: CreditCardItem) => {
    setEditingCard(card);
    setCardName(card.name);
    setCardOwner(card.owner);
    setCardClosingDay(String(card.closing_day));
    setCardDueDay(String(card.due_day));
    setCardColor(card.color || 'emerald');
    setCardHasAdditional(Boolean(card.has_additional_luana));
    setCardAnticipateWeekend(Boolean(card.anticipate_weekend_closing));
    setCardModalError('');
    setShowCardModal(true);
  };

  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    setCardModalError('');
    const clean = cardName.trim();
    const closeNum = parseInt(cardClosingDay, 10);
    const dueNum = parseInt(cardDueDay, 10);

    if (!clean) {
      setCardModalError('Digite o nome do cartão.');
      return;
    }
    if (isNaN(closeNum) || closeNum < 1 || closeNum > 31 || isNaN(dueNum) || dueNum < 1 || dueNum > 31) {
      setCardModalError('Os dias de fechamento e vencimento devem estar entre 1 e 31.');
      return;
    }

    setSavingCard(true);
    try {
      if (editingCard) {
        await updateCreditCard(editingCard.id, {
          name: clean,
          owner: cardOwner,
          closing_day: closeNum,
          due_day: dueNum,
          color: cardColor,
          has_additional_luana: cardHasAdditional,
          anticipate_weekend_closing: cardAnticipateWeekend
        });
        setToastMessage(`Cartão "${clean}" atualizado!`);
      } else {
        const created = await addCreditCard({
          name: clean,
          owner: cardOwner,
          closing_day: closeNum,
          due_day: dueNum,
          color: cardColor,
          has_additional_luana: cardHasAdditional,
          anticipate_weekend_closing: cardAnticipateWeekend
        });
        if (created.card) {
          setSelectedCardId(created.card.id);
        }
        setToastMessage(`Cartão "${clean}" cadastrado!`);
      }
      setShowCardModal(false);
      setTimeout(() => setToastMessage(''), 3000);
      await loadCardsAndTags();
    } catch (err) {
      setCardModalError(
        err instanceof Error
          ? err.message
          : 'Erro ao salvar cartão. Verifique se a tabela public.credit_cards foi criada no Supabase.'
      );
    } finally {
      setSavingCard(false);
    }
  };

  const handleDeactivateCard = async () => {
    if (!editingCard) return;
    if (activeCards.length <= 1) {
      setCardModalError('Você precisa manter pelo menos um cartão ativo.');
      return;
    }
    if (!confirm(`Deseja inativar o cartão "${editingCard.name}"? Os lançamentos antigos continuarão preservados.`)) {
      return;
    }
    setSavingCard(true);
    try {
      await updateCreditCard(editingCard.id, { active: false });
      setShowCardModal(false);
      setToastMessage(`Cartão "${editingCard.name}" inativado.`);
      setTimeout(() => setToastMessage(''), 3000);
      await loadCardsAndTags();
    } catch (err) {
      setCardModalError(err instanceof Error ? err.message : 'Erro ao inativar cartão.');
    } finally {
      setSavingCard(false);
    }
  };

  // Handlers de lançamentos
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) {
      alert('Por favor, digite uma descrição.');
      return;
    }
    const parsedValue = parseFloat(value);
    if (isNaN(parsedValue) || parsedValue <= 0) {
      alert('Por favor, digite um valor válido.');
      return;
    }
    if (!date) {
      alert('Por favor, insira uma data.');
      return;
    }
    const parsedInstallments = parseInt(installments, 10);
    if (!isCredit && isInstallment && (isNaN(parsedInstallments) || parsedInstallments < 2)) {
      alert('O número de parcelas deve ser no mínimo 2.');
      return;
    }

    setSubmitting(true);
    try {
      const targetPaymentMethod = selectedCard.has_additional_luana
        ? (subCardHolder === 'Luana' ? 'Cartão Luana' : selectedCard.payment_method)
        : selectedCard.payment_method;
      const targetOwner: 'Wesley' | 'Luana' = selectedCard.has_additional_luana
        ? subCardHolder
        : selectedCard.owner;

      const generatedExpenses: unknown[][] = [];
      const baseDate = new Date(date + 'T00:00:00');
      const formatLocalDate = (d: Date): string => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
      };

      if (!isCredit && isInstallment) {
        const installmentValue = parseFloat((parsedValue / parsedInstallments).toFixed(2));
        const installmentGroupId = `inst_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

        for (let i = 0; i < parsedInstallments; i++) {
          const targetDate = new Date(baseDate);
          targetDate.setMonth(baseDate.getMonth() + i);
          const id = `tx_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 7)}`;
          const desc = `${description.trim()} (${String(i + 1).padStart(2, '0')}/${String(parsedInstallments).padStart(2, '0')})`;
          generatedExpenses.push([
            id,
            formatLocalDate(targetDate),
            desc,
            installmentValue,
            selectedTag,
            isShared,
            installmentGroupId,
            targetPaymentMethod
          ]);
        }
      } else {
        const id = `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const finalValue = isCredit ? -Math.abs(parsedValue) : Math.abs(parsedValue);
        generatedExpenses.push([
          id,
          date,
          description.trim(),
          finalValue,
          selectedTag,
          isShared,
          '',
          targetPaymentMethod
        ]);
      }

      await addExpenses(url, token, `Despesas [${targetOwner}]`, generatedExpenses);

      setToastMessage(
        isCredit
          ? 'Crédito / Cashback lançado na fatura!'
          : isInstallment
            ? `${parsedInstallments} parcelas gravadas!`
            : 'Compra lançada com sucesso!'
      );

      setDescription('');
      setValue('');
      setDate(new Date().toISOString().split('T')[0]);
      setSelectedTag(availableTags[0] || 'Outros');
      setIsShared(false);
      setIsCredit(false);
      setIsInstallment(false);
      setInstallments('2');
      setIsFormOpen(false);
      setTimeout(() => setToastMessage(''), 3000);
      await fetchWalletData();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao cadastrar lançamento.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenEdit = (exp: NormalizedExpense) => {
    setEditingExpense(exp);
    setEditDescription(exp.description.replace(/\s*\(\d{2}\/\d{2}\)$/, ''));
    setEditIsCredit(exp.value < 0);
    setEditValue(String(Math.abs(exp.value)));
    setEditDate(exp.date);
    setEditTag(exp.tag);
    setEditIsShared(exp.isShared);
    setEditApplyFuture(false);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingExpense) return;
    const parsedVal = parseFloat(editValue);
    if (isNaN(parsedVal) || parsedVal <= 0) {
      alert('Por favor, digite um valor válido.');
      return;
    }
    const finalEditVal = editIsCredit ? -Math.abs(parsedVal) : Math.abs(parsedVal);

    setSaving(true);
    try {
      const tabName = `Despesas [${editingExpense.owner}]`;
      if (editingExpense.installmentGroupId && editApplyFuture) {
        await updateInstallments(
          url,
          token,
          tabName,
          editingExpense.installmentGroupId,
          editingExpense.date,
          {
            Descrição: editDescription.trim(),
            Valor: finalEditVal,
            Tag: editTag,
            Compartilhado: editIsShared,
            ['Meio de Pagamento']: editingExpense.paymentMethod,
            meioPagamento: editingExpense.paymentMethod
          }
        );
      } else {
        const match = editingExpense.description.match(/\((\d{2}\/\d{2})\)$/);
        const descriptionField = editingExpense.installmentGroupId && match
          ? `${editDescription.trim()} (${match[1]})`
          : editDescription.trim();

        await updateExpense(url, token, tabName, editingExpense.id, [
          editingExpense.id,
          editDate,
          descriptionField,
          finalEditVal,
          editTag,
          editIsShared,
          editingExpense.installmentGroupId,
          editingExpense.paymentMethod
        ]);
      }

      setEditingExpense(null);
      setToastMessage('Lançamento atualizado!');
      setTimeout(() => setToastMessage(''), 3000);
      await fetchWalletData();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao atualizar lançamento.');
    } finally {
      setSaving(false);
    }
  };

  const handleOpenDelete = (exp: NormalizedExpense) => {
    setDeletingExpense(exp);
    setDeleteOption(exp.installmentGroupId ? null : 'single');
  };

  const handleConfirmDelete = async () => {
    if (!deletingExpense) return;
    setRemoving(true);
    try {
      const tabName = `Despesas [${deletingExpense.owner}]`;
      if (deleteOption === 'future' && deletingExpense.installmentGroupId) {
        await deleteInstallments(url, token, tabName, deletingExpense.installmentGroupId, deletingExpense.date);
      } else {
        await deleteExpense(url, token, tabName, deletingExpense.id);
      }
      setDeletingExpense(null);
      setToastMessage('Lançamento excluído!');
      setTimeout(() => setToastMessage(''), 3000);
      await fetchWalletData();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao excluir lançamento.');
    } finally {
      setRemoving(false);
    }
  };

  // KPIs
  const walletGrandTotal = Object.values(cardTotals).reduce((acc, v) => acc + v, 0);
  const totalInvoice = expenses.reduce((acc, c) => acc + c.value, 0);
  const wesleySpent = expenses
    .filter((e) => e.paymentMethod !== 'Cartão Luana' && e.owner === 'Wesley')
    .reduce((acc, c) => acc + c.value, 0);
  const luanaSpent = expenses
    .filter((e) => e.paymentMethod === 'Cartão Luana' || e.owner === 'Luana')
    .reduce((acc, c) => acc + c.value, 0);
  const sharedSpent = expenses.filter((e) => e.isShared).reduce((acc, c) => acc + c.value, 0);

  const cycleInfo = getInvoiceCycleRange(
    selectedMonth,
    selectedCard.closing_day,
    selectedCard.due_day,
    Boolean(selectedCard.anticipate_weekend_closing)
  );
  const purchaseDuePreview = getInvoiceDueMonthForPurchase(
    date,
    selectedCard.closing_day,
    selectedCard.due_day,
    Boolean(selectedCard.anticipate_weekend_closing)
  );

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Toast */}
      {toastMessage && (
        <div style={{
          position: 'fixed',
          top: '24px',
          left: '50%',
          transform: 'translateX(-50%)',
          backgroundColor: 'var(--bg-secondary)',
          border: '1px solid var(--color-primary)',
          borderRadius: '12px',
          padding: '10px 18px',
          color: 'var(--color-primary)',
          boxShadow: 'var(--shadow-lg)',
          zIndex: 2000,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          fontSize: '0.88rem',
          fontWeight: 600
        }}>
          <CheckCircle2 size={17} />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Cabeçalho da Wallet + Total Geral */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <span style={{ fontSize: '0.78rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)' }}>
            Visão Geral · Todas as Faturas
          </span>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: 'var(--text-title)', fontFamily: 'var(--font-title)' }}>
            {formatBRL(walletGrandTotal)}
          </div>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={handleOpenNewCard}
          style={{ width: 'auto', padding: '8px 14px', fontSize: '0.84rem' }}
        >
          <Plus size={15} />
          Novo Cartão
        </button>
      </div>

      {/* Apple Wallet Horizontal Deck */}
      <div style={{
        display: 'flex',
        gap: '14px',
        overflowX: 'auto',
        padding: '6px 2px 12px',
        scrollSnapType: 'x mandatory',
        WebkitOverflowScrolling: 'touch'
      }}>
        {activeCards.map((card) => {
          const isSelected = card.id === selectedCard.id;
          const theme = CARD_THEMES[card.color] || CARD_THEMES.emerald;
          const cardSum = cardTotals[card.id] ?? 0;

          return (
            <button
              key={card.id}
              type="button"
              onClick={() => setSelectedCardId(card.id)}
              style={{
                flex: '0 0 auto',
                width: '264px',
                height: '158px',
                borderRadius: '18px',
                padding: '18px',
                border: isSelected ? '2px solid var(--text-title)' : '2px solid transparent',
                background: theme.gradient,
                color: '#FFFFFF',
                cursor: 'pointer',
                textAlign: 'left',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                position: 'relative',
                scrollSnapAlign: 'start',
                transform: isSelected ? 'translateY(-4px)' : 'translateY(0)',
                boxShadow: isSelected
                  ? '0 14px 28px -8px rgba(15, 23, 42, 0.35)'
                  : '0 4px 12px rgba(15, 23, 42, 0.14)',
                opacity: isSelected ? 1 : 0.84,
                transition: 'all 0.2s ease'
              }}
            >
              {/* Top row */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.96rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {card.name}
                  </div>
                  {card.has_additional_luana && (
                    <span style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      marginTop: '3px',
                      fontSize: '0.68rem',
                      fontWeight: 600,
                      padding: '2px 7px',
                      borderRadius: '999px',
                      background: 'rgba(255, 255, 255, 0.2)'
                    }}>
                      <Users size={10} /> Adicional Luana
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                  {isSelected && (
                    <span style={{
                      width: '20px',
                      height: '20px',
                      borderRadius: '999px',
                      background: '#FFFFFF',
                      color: '#0F172A',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}>
                      <Check size={12} strokeWidth={3} />
                    </span>
                  )}
                  <Wifi size={16} style={{ transform: 'rotate(90deg)', opacity: 0.75 }} />
                </div>
              </div>

              {/* Center: Fatura Total */}
              <div>
                <div style={{ fontSize: '0.7rem', opacity: 0.8, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Fatura do mês
                </div>
                <div style={{ fontSize: '1.35rem', fontWeight: 800, letterSpacing: '-0.02em' }}>
                  {formatBRL(cardSum)}
                </div>
              </div>

              {/* Footer */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.74rem', opacity: 0.88 }}>
                <span>{card.has_additional_luana ? 'Wesley + Luana' : card.owner}</span>
                <span>Fecha {card.closing_day} · Vence {card.due_day}</span>
              </div>
            </button>
          );
        })}

        {/* Card "+ Novo Cartão" */}
        <button
          type="button"
          onClick={handleOpenNewCard}
          style={{
            flex: '0 0 auto',
            width: '170px',
            height: '158px',
            borderRadius: '18px',
            border: '2px dashed var(--border-active)',
            background: 'var(--bg-secondary)',
            color: 'var(--text-muted)',
            cursor: 'pointer',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            scrollSnapAlign: 'start',
            transition: 'all 0.15s ease'
          }}
        >
          <div style={{
            width: '38px',
            height: '38px',
            borderRadius: '12px',
            background: 'var(--color-primary-soft)',
            color: 'var(--color-primary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}>
            <Plus size={20} />
          </div>
          <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-main)' }}>Novo Cartão</span>
        </button>
      </div>

      {/* Cabeçalho do Cartão Selecionado */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '10px',
        padding: '12px 16px',
        borderRadius: '14px',
        background: 'var(--bg-secondary)',
        border: '1px solid var(--border-glass)'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CreditCard size={18} style={{ color: 'var(--color-primary)' }} />
            <h2 style={{ fontSize: '1.05rem', margin: 0 }}>{selectedCard.name}</h2>
            {selectedCard.has_additional_luana && (
              <span style={{
                fontSize: '0.72rem',
                fontWeight: 600,
                padding: '2px 8px',
                borderRadius: '999px',
                background: 'var(--color-primary-soft)',
                color: 'var(--color-primary)'
              }}>
                Fatura agrupada (Wesley + Luana)
              </span>
            )}
          </div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '3px' }}>
            {cycleInfo.cycleLabel}
          </div>
        </div>

        {!cardsFallback && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => handleOpenEditCard(selectedCard)}
            style={{ width: 'auto', padding: '7px 12px', fontSize: '0.8rem' }}
          >
            <Settings2 size={14} />
            Editar cartão
          </button>
        )}
      </div>

      {/* KPIs do Cartão Selecionado */}
      {selectedCard.has_additional_luana ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 145px), 1fr))', gap: '12px' }}>
          <div className="glass-card" style={{ padding: '16px' }}>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Total da Fatura</span>
            <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--color-primary)', marginTop: '4px' }}>
              {formatBRL(totalInvoice)}
            </div>
          </div>
          <div className="glass-card" style={{ padding: '16px' }}>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <User size={13} style={{ color: '#0284C7' }} /> Wesley
            </span>
            <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-title)', marginTop: '4px' }}>
              {formatBRL(wesleySpent)}
            </div>
          </div>
          <div className="glass-card" style={{ padding: '16px' }}>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <User size={13} style={{ color: '#DB2777' }} /> Luana
            </span>
            <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-title)', marginTop: '4px' }}>
              {formatBRL(luanaSpent)}
            </div>
          </div>
          <div className="glass-card" style={{ padding: '16px' }}>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <Users size={13} style={{ color: 'var(--color-primary)' }} /> Compartilhado
            </span>
            <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-title)', marginTop: '4px' }}>
              {formatBRL(sharedSpent)}
            </div>
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: '12px' }}>
          <div className="glass-card" style={{ padding: '16px' }}>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Total da Fatura</span>
            <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--color-primary)', marginTop: '4px' }}>
              {formatBRL(totalInvoice)}
            </div>
          </div>
          <div className="glass-card" style={{ padding: '16px' }}>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Lançamentos</span>
            <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-title)', marginTop: '4px' }}>
              {expenses.length} {expenses.length === 1 ? 'item' : 'itens'}
            </div>
          </div>
          <div className="glass-card" style={{ padding: '16px' }}>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Titular</span>
            <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-title)', marginTop: '4px' }}>
              {selectedCard.owner}
            </div>
          </div>
        </div>
      )}

      {/* Formulário retrátil: Lançar Compra ou Crédito/Cashback */}
      <div className="glass-card" style={{ padding: 0, overflow: 'hidden' }}>
        <button
          type="button"
          onClick={() => setIsFormOpen(!isFormOpen)}
          style={{
            width: '100%',
            padding: '16px 20px',
            background: 'transparent',
            border: 'none',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            cursor: 'pointer',
            color: 'var(--text-title)',
            fontFamily: 'var(--font-title)',
            fontSize: '0.96rem',
            fontWeight: 700
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Plus size={18} style={{ color: 'var(--color-primary)' }} />
            Lançar em {selectedCard.name}
          </span>
          {isFormOpen ? <Minus size={18} /> : <Plus size={18} />}
        </button>

        {isFormOpen && (
          <form onSubmit={handleSubmit} style={{ padding: '0 20px 20px', borderTop: '1px solid var(--border-glass)' }}>
            {/* Tipo: Compra vs Crédito/Cashback */}
            <div style={{
              display: 'flex',
              background: 'var(--bg-tertiary)',
              borderRadius: '10px',
              padding: '4px',
              marginTop: '16px',
              maxWidth: '380px'
            }}>
              <button
                type="button"
                onClick={() => setIsCredit(false)}
                style={{
                  flex: 1,
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: 'none',
                  background: !isCredit ? 'var(--color-primary)' : 'transparent',
                  color: !isCredit ? 'var(--text-on-primary)' : 'var(--text-muted)',
                  fontWeight: 600,
                  fontSize: '0.85rem',
                  cursor: 'pointer'
                }}
              >
                Compra
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsCredit(true);
                  setIsInstallment(false);
                }}
                style={{
                  flex: 1,
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: 'none',
                  background: isCredit ? 'var(--color-primary)' : 'transparent',
                  color: isCredit ? 'var(--text-on-primary)' : 'var(--text-muted)',
                  fontWeight: 600,
                  fontSize: '0.85rem',
                  cursor: 'pointer'
                }}
              >
                Crédito / Cashback
              </button>
            </div>

            {isCredit && (
              <div style={{
                marginTop: '12px',
                padding: '8px 12px',
                borderRadius: '8px',
                background: 'var(--color-primary-soft)',
                color: 'var(--color-primary)',
                fontSize: '0.82rem',
                fontWeight: 500
              }}>
                Este valor será lançado como <strong>crédito na fatura</strong> e abatido do total a pagar.
              </div>
            )}

            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))',
              gap: '14px',
              marginTop: '14px'
            }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <FileText size={14} /> Descrição
                </label>
                <input
                  type="text"
                  className="form-control"
                  placeholder={isCredit ? 'Ex: Cashback troca de pontos, Estorno' : 'Ex: Supermercado, Farmácia'}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  required
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">{isCredit ? 'Valor do Crédito (R$)' : 'Valor Total (R$)'}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="form-control"
                  placeholder="0,00"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  required
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Calendar size={14} /> Data
                </label>
                <input
                  type="date"
                  className="form-control"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                />
                {purchaseDuePreview && (
                  <span style={{ fontSize: '0.75rem', color: 'var(--color-primary)', fontWeight: 500 }}>
                    Fatura de {purchaseDuePreview.monthLabel} (vence {purchaseDuePreview.dueDateFormatted})
                  </span>
                )}
              </div>

              {selectedCard.has_additional_luana && (
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Quem usou o cartão?</label>
                  <select
                    className="form-control"
                    value={subCardHolder}
                    onChange={(e) => setSubCardHolder(e.target.value as 'Wesley' | 'Luana')}
                  >
                    <option value="Wesley">Wesley (Titular)</option>
                    <option value="Luana">Luana (Adicional)</option>
                  </select>
                </div>
              )}

              <div className="form-group" style={{ gridColumn: '1 / -1', marginBottom: 0 }}>
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <TagIcon size={14} /> Categorias
                </label>
                <TagMultiSelect
                  options={availableTags}
                  selected={parseTags(selectedTag)}
                  onChange={(next) => setSelectedTag(serializeTags(next))}
                  disabled={submitting}
                />
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '20px', margin: '16px 0', alignItems: 'center' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.88rem' }}>
                <input
                  type="checkbox"
                  checked={isShared}
                  onChange={(e) => setIsShared(e.target.checked)}
                  style={{ accentColor: 'var(--color-primary)', width: '16px', height: '16px' }}
                />
                Compartilhado (50/50)
              </label>

              {!isCredit && (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.88rem' }}>
                  <input
                    type="checkbox"
                    checked={isInstallment}
                    onChange={(e) => setIsInstallment(e.target.checked)}
                    style={{ accentColor: 'var(--color-primary)', width: '16px', height: '16px' }}
                  />
                  Parcelar compra
                </label>
              )}

              {!isCredit && isInstallment && (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Parcelas:</span>
                  <input
                    type="number"
                    min="2"
                    max="48"
                    className="form-control"
                    value={installments}
                    onChange={(e) => setInstallments(e.target.value)}
                    style={{ width: '74px', padding: '6px 10px' }}
                  />
                </div>
              )}
            </div>

            <button type="submit" className="btn btn-primary" disabled={submitting} style={{ maxWidth: '280px' }}>
              {submitting ? 'Salvando...' : isCredit ? 'Salvar Crédito na Fatura' : 'Salvar Compra'}
            </button>
          </form>
        )}
      </div>

      {/* Itens da Fatura */}
      <div className="glass-card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '18px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-glass)' }}>
          <h3 style={{ fontSize: '1rem', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CreditCard size={18} style={{ color: 'var(--color-primary)' }} />
            Itens da Fatura
          </h3>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>
            {expenses.length} {expenses.length === 1 ? 'lançamento' : 'lançamentos'}
          </span>
        </div>

        {loading ? (
          <div style={{ padding: '24px 0', display: 'flex', justifyContent: 'center' }}>
            <LoadingState compact message="Carregando fatura..." />
          </div>
        ) : error ? (
          <div style={{ padding: '16px', margin: '16px', border: '1px solid var(--color-danger)', borderRadius: '10px', color: 'var(--color-danger)', display: 'flex', gap: '8px', alignItems: 'center', background: 'var(--color-danger-glow)' }}>
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
        ) : expenses.length === 0 ? (
          <div style={{ padding: '36px 20px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            Nenhum lançamento nesta fatura para o mês selecionado.
          </div>
        ) : (
          <>
            <div className="desktop-table-view" style={{ overflowX: 'auto', width: '100%' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border-glass)' }}>
                    <th style={{ padding: '12px 18px', color: 'var(--text-muted)', fontSize: '0.82rem', fontWeight: 600 }}>Data</th>
                    <th style={{ padding: '12px 18px', color: 'var(--text-muted)', fontSize: '0.82rem', fontWeight: 600 }}>Descrição</th>
                    <th style={{ padding: '12px 18px', color: 'var(--text-muted)', fontSize: '0.82rem', fontWeight: 600 }}>Categoria</th>
                    {selectedCard.has_additional_luana && (
                      <th style={{ padding: '12px 18px', color: 'var(--text-muted)', fontSize: '0.82rem', fontWeight: 600 }}>Cartão</th>
                    )}
                    <th style={{ padding: '12px 18px', color: 'var(--text-muted)', fontSize: '0.82rem', fontWeight: 600 }}>Divisão</th>
                    <th style={{ padding: '12px 18px', color: 'var(--text-muted)', fontSize: '0.82rem', fontWeight: 600, textAlign: 'right' }}>Valor</th>
                    <th style={{ padding: '12px 18px', color: 'var(--text-muted)', fontSize: '0.82rem', fontWeight: 600, textAlign: 'center' }}>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {expenses.map((exp) => {
                    const parts = exp.date.split('-');
                    const shortDate = parts.length >= 3 ? `${parts[2]}/${parts[1]}` : exp.date;
                    const isLuanaItem = exp.paymentMethod === 'Cartão Luana' || exp.owner === 'Luana';
                    return (
                      <tr key={exp.id} style={{ borderBottom: '1px solid var(--border-glass)' }}>
                        <td style={{ padding: '14px 18px', whiteSpace: 'nowrap', fontSize: '0.88rem' }}>{shortDate}</td>
                        <td style={{ padding: '14px 18px', fontWeight: 500, color: 'var(--text-title)', fontSize: '0.9rem' }}>
                          {exp.description}
                          {exp.value < 0 && (
                            <span style={{
                              marginLeft: '8px',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              padding: '2px 7px',
                              borderRadius: '999px',
                              background: 'var(--color-primary-soft)',
                              color: 'var(--color-primary)'
                            }}>
                              Crédito
                            </span>
                          )}
                        </td>
                        <td style={{ padding: '14px 18px', fontSize: '0.82rem' }}>
                          <span style={{ padding: '3px 8px', borderRadius: '6px', background: 'var(--bg-tertiary)', color: 'var(--text-muted)', fontWeight: 500 }}>
                            {exp.tag}
                          </span>
                        </td>
                        {selectedCard.has_additional_luana && (
                          <td style={{ padding: '14px 18px', fontSize: '0.82rem', fontWeight: 600, color: isLuanaItem ? '#DB2777' : '#0284C7' }}>
                            {isLuanaItem ? 'Luana' : 'Wesley'}
                          </td>
                        )}
                        <td style={{ padding: '14px 18px', fontSize: '0.82rem' }}>
                          {exp.isShared ? (
                            <span style={{ color: 'var(--color-primary)', fontWeight: 500 }}>Compartilhado</span>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>Individual</span>
                          )}
                        </td>
                        <td style={{ padding: '14px 18px', textAlign: 'right', fontWeight: 700, color: exp.value < 0 ? 'var(--color-primary)' : 'var(--text-title)', whiteSpace: 'nowrap' }}>
                          {exp.value < 0 ? `- ${formatBRL(Math.abs(exp.value))}` : formatBRL(exp.value)}
                        </td>
                        <td style={{ padding: '14px 18px', textAlign: 'center' }}>
                          <div style={{ display: 'inline-flex', gap: '8px' }}>
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(exp)}
                              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px' }}
                              title="Editar"
                            >
                              <Edit2 size={15} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenDelete(exp)}
                              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px' }}
                              title="Excluir"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mobile-card-list" style={{ padding: '12px' }}>
              {expenses.map((exp) => {
                const parts = exp.date.split('-');
                const shortDate = parts.length >= 3 ? `${parts[2]}/${parts[1]}` : exp.date;
                const isLuanaItem = exp.paymentMethod === 'Cartão Luana' || exp.owner === 'Luana';
                return (
                  <div
                    key={exp.id}
                    style={{
                      padding: '12px 14px',
                      borderRadius: '12px',
                      background: 'var(--bg-primary)',
                      border: '1px solid var(--border-glass)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                      <strong style={{ color: 'var(--text-title)', fontSize: '0.92rem', wordBreak: 'break-word' }}>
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
                      </strong>
                      <strong style={{ color: exp.value < 0 ? 'var(--color-primary)' : 'var(--text-title)', fontSize: '0.94rem', whiteSpace: 'nowrap' }}>
                        {exp.value < 0 ? `- ${formatBRL(Math.abs(exp.value))}` : formatBRL(exp.value)}
                      </strong>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        <span>{shortDate}</span>
                        <span>·</span>
                        <span style={{ padding: '2px 7px', borderRadius: '6px', background: 'var(--bg-tertiary)' }}>{exp.tag}</span>
                        {selectedCard.has_additional_luana && (
                          <span style={{ color: isLuanaItem ? '#DB2777' : '#0284C7', fontWeight: 600 }}>
                            {isLuanaItem ? 'Luana' : 'Wesley'}
                          </span>
                        )}
                        {exp.isShared && <span style={{ color: 'var(--color-primary)', fontWeight: 600 }}>Compartilhado</span>}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(exp)}
                          style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-glass)', color: 'var(--text-main)', cursor: 'pointer', padding: '6px', borderRadius: '8px', display: 'flex' }}
                        >
                          <Edit2 size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenDelete(exp)}
                          style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-glass)', color: 'var(--color-danger)', cursor: 'pointer', padding: '6px', borderRadius: '8px', display: 'flex' }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Modal: Cadastrar / Editar Cartão */}
      {showCardModal && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingCard) setShowCardModal(false);
          }}
        >
          <div className="modal-sheet" style={{ padding: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '1.15rem', margin: 0 }}>
                {editingCard ? 'Editar Cartão' : 'Cadastrar Novo Cartão'}
              </h3>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setShowCardModal(false)}
                disabled={savingCard}
                style={{ width: '32px', height: '32px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            {cardModalError && (
              <div style={{
                marginBottom: '14px',
                padding: '10px 12px',
                borderRadius: '10px',
                background: 'var(--color-danger-glow)',
                border: '1px solid var(--color-danger)',
                color: 'var(--color-danger)',
                fontSize: '0.84rem'
              }}>
                {cardModalError}
              </div>
            )}

            <form onSubmit={handleSaveCard} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Nome do Cartão</label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="Ex: Nubank, Inter, XP Visa..."
                  value={cardName}
                  onChange={(e) => setCardName(e.target.value)}
                  disabled={savingCard}
                  required
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Dia de Fechamento</label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    className="form-control"
                    value={cardClosingDay}
                    onChange={(e) => setCardClosingDay(e.target.value)}
                    disabled={savingCard}
                    required
                  />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Dia de Vencimento</label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    className="form-control"
                    value={cardDueDay}
                    onChange={(e) => setCardDueDay(e.target.value)}
                    disabled={savingCard}
                    required
                  />
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Titular</label>
                <select
                  className="form-control"
                  value={cardOwner}
                  onChange={(e) => setCardOwner(e.target.value as 'Wesley' | 'Luana')}
                  disabled={savingCard}
                >
                  <option value="Wesley">Wesley</option>
                  <option value="Luana">Luana</option>
                </select>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Cor na Carteira</label>
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  {Object.entries(CARD_THEMES).map(([key, theme]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setCardColor(key)}
                      title={theme.label}
                      style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '10px',
                        background: theme.gradient,
                        border: cardColor === key ? '2px solid var(--text-title)' : '2px solid transparent',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#FFFFFF'
                      }}
                    >
                      {cardColor === key && <Check size={16} strokeWidth={3} />}
                    </button>
                  ))}
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem', color: 'var(--text-main)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={cardHasAdditional}
                  onChange={(e) => setCardHasAdditional(e.target.checked)}
                  disabled={savingCard}
                  style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)' }}
                />
                <span>Possui adicional da Luana (agrupa faturas Wesley + Luana)</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem', color: 'var(--text-main)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={cardAnticipateWeekend}
                  onChange={(e) => setCardAnticipateWeekend(e.target.checked)}
                  disabled={savingCard}
                  style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)' }}
                />
                <span>Adiantar fechamento se cair no final de semana (sáb/dom → sexta)</span>
              </label>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginTop: '8px' }}>
                {editingCard && activeCards.length > 1 ? (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleDeactivateCard}
                    disabled={savingCard}
                    style={{ width: 'auto', padding: '9px 14px', color: 'var(--color-danger)' }}
                  >
                    Inativar
                  </button>
                ) : (
                  <div />
                )}

                <div style={{ display: 'flex', gap: '10px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setShowCardModal(false)}
                    disabled={savingCard}
                    style={{ width: 'auto', padding: '9px 16px' }}
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={savingCard}
                    style={{ width: 'auto', padding: '9px 18px' }}
                  >
                    {savingCard ? 'Salvando...' : editingCard ? 'Salvar' : 'Cadastrar'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Editar Lançamento */}
      {editingExpense && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setEditingExpense(null);
          }}
        >
          <div className="modal-sheet" style={{ padding: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '1.1rem', margin: 0 }}>
                {editIsCredit ? 'Editar Crédito na Fatura' : 'Editar Compra'}
              </h3>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setEditingExpense(null)}
                style={{ width: '32px', height: '32px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Descrição</label>
                <input
                  type="text"
                  className="form-control"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  required
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">{editIsCredit ? 'Valor do Crédito (R$)' : 'Valor (R$)'}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="form-control"
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  required
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Data</label>
                <input
                  type="date"
                  className="form-control"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  required
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Categorias</label>
                <TagMultiSelect
                  options={availableTags}
                  selected={parseTags(editTag)}
                  onChange={(next) => setEditTag(serializeTags(next))}
                  disabled={saving}
                />
              </div>

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={editIsShared}
                  onChange={(e) => setEditIsShared(e.target.checked)}
                  style={{ accentColor: 'var(--color-primary)', width: '16px', height: '16px' }}
                />
                Compartilhado (50/50)
              </label>

              {editingExpense.installmentGroupId && (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={editApplyFuture}
                    onChange={(e) => setEditApplyFuture(e.target.checked)}
                    style={{ accentColor: 'var(--color-primary)', width: '16px', height: '16px' }}
                  />
                  Aplicar também às parcelas futuras
                </label>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setEditingExpense(null)} style={{ width: 'auto' }}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving} style={{ width: 'auto' }}>
                  {saving ? 'Salvando...' : 'Salvar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Excluir Lançamento */}
      {deletingExpense && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !removing) setDeletingExpense(null);
          }}
        >
          <div className="modal-sheet" style={{ padding: '24px', maxWidth: '420px' }}>
            <h3 style={{ fontSize: '1.1rem', marginBottom: '10px' }}>Excluir lançamento</h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem', marginBottom: '16px' }}>
              Deseja excluir <strong>{deletingExpense.description}</strong> ({formatBRL(Math.abs(deletingExpense.value))})?
            </p>

            {deletingExpense.installmentGroupId && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.86rem', cursor: 'pointer' }}>
                  <input type="radio" checked={deleteOption === 'single'} onChange={() => setDeleteOption('single')} />
                  Apenas esta parcela
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.86rem', cursor: 'pointer' }}>
                  <input type="radio" checked={deleteOption === 'future'} onChange={() => setDeleteOption('future')} />
                  Esta e todas as parcelas futuras
                </label>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setDeletingExpense(null)} disabled={removing} style={{ width: 'auto' }}>
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleConfirmDelete}
                disabled={removing || (Boolean(deletingExpense.installmentGroupId) && !deleteOption)}
                style={{ width: 'auto' }}
              >
                {removing ? 'Excluindo...' : 'Excluir'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
