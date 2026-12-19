import React, { useState, useEffect, useCallback } from 'react';
import {
  getMonthData,
  getCategories,
  getCreditCards,
  buildPaymentMethodOptions,
  DEFAULT_EXPENSE_TAGS,
  DEFAULT_INCOME_TAGS,
  DEFAULT_CREDIT_CARDS,
  deleteExpense,
  updateExpense,
  deleteInstallments,
  updateInstallments
} from '../services/api';
import type { RawExpense, CreditCardItem } from '../services/api';
import { LoadingState } from './LoadingState';
import { TagMultiSelect } from './TagMultiSelect';
import { parseTags, serializeTags } from '../utils/tags';
import { 
  Calendar, 
  ChevronLeft, 
  ChevronRight, 
  Search, 
  Trash2, 
  Edit2, 
  AlertCircle, 
  Users, 
  User, 
  X,
  Check
} from 'lucide-react';

interface HistoryPanelProps {
  url: string;
  token: string;
  currentUser: 'Wesley' | 'Luana';
  selectedMonth?: string;
  onMonthChange?: (month: string) => void;
  initialTagFilter?: string;
  onClearTagFilter?: () => void;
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
  wesleySplit: number;
  raw: RawExpense;
}

export const HistoryPanel: React.FC<HistoryPanelProps> = ({
  url,
  token,
  selectedMonth: controlledMonth,
  onMonthChange,
  initialTagFilter = '',
  onClearTagFilter
}) => {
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
  const [expenses, setExpenses] = useState<NormalizedExpense[]>([]);
  const [receivables, setReceivables] = useState<NormalizedExpense[]>([]);
  const [viewTab, setViewTab] = useState<'expenses' | 'receivables'>('expenses');
  const [expenseTags, setExpenseTags] = useState<string[]>(DEFAULT_EXPENSE_TAGS);
  const [incomeTags, setIncomeTags] = useState<string[]>(DEFAULT_INCOME_TAGS);
  const [creditCards, setCreditCards] = useState<CreditCardItem[]>(DEFAULT_CREDIT_CARDS);

  useEffect(() => {
    let active = true;
    Promise.all([getCategories(), getCreditCards()]).then(([res, cardsRes]) => {
      if (!active) return;
      const exp = res.categories.filter((c) => c.type === 'expense' && c.active).map((c) => c.name);
      const inc = res.categories.filter((c) => c.type === 'income' && c.active).map((c) => c.name);
      if (exp.length > 0) setExpenseTags(exp);
      if (inc.length > 0) setIncomeTags(inc);
      setCreditCards(cardsRes.cards);
    });
    return () => {
      active = false;
    };
  }, []);

  // Filter States
  const [ownerFilter, setOwnerFilter] = useState<'Todos' | 'Wesley' | 'Luana'>('Todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [localTagFilter, setLocalTagFilter] = useState(initialTagFilter);
  const tagFilter = initialTagFilter || localTagFilter;

  // Edit State
  const [editingExpense, setEditingExpense] = useState<NormalizedExpense | null>(null);
  const [editDescription, setEditDescription] = useState('');
  const [editValue, setEditValue] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editTag, setEditTag] = useState('');
  const [editIsShared, setEditIsShared] = useState(false);
  const [editWesleySplit, setEditWesleySplit] = useState(50);
  const [editPaymentMethod, setEditPaymentMethod] = useState<string>('Pix');
  const [editApplyFuture, setEditApplyFuture] = useState(false);
  const [saving, setSaving] = useState(false);

  // Delete State
  const [deletingExpense, setDeletingExpense] = useState<NormalizedExpense | null>(null);
  const [deleteOption, setDeleteOption] = useState<'single' | 'future' | null>(null);
  const [removing, setRemoving] = useState(false);

  const fetchExpenses = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getMonthData(url, token, selectedMonth);
      
      const parseList = (list: RawExpense[], owner: 'Wesley' | 'Luana', isExpenseType: boolean): NormalizedExpense[] => {
        return (list || []).map(exp => {
          const valRaw = exp.Valor !== undefined ? exp.Valor : exp.valor;
          const valor = typeof valRaw === 'number' ? valRaw : parseFloat(String(valRaw || 0)) || 0;
          
          const isShared = isExpenseType && (
                           exp.Compartilhado === true || 
                           exp.Compartilhado === 'true' || 
                           exp.Compartilhado === 'TRUE' || 
                           String(exp.Compartilhado).toLowerCase() === 'true');
                           
          const rawDate = exp.Data || exp.data || '';
          let dateStr = '';
          if (rawDate) {
            if (typeof rawDate === 'string') {
              dateStr = rawDate.split('T')[0];
            } else if (rawDate instanceof Date) {
              dateStr = rawDate.toISOString().split('T')[0];
            }
          }
          
          const meioPagamento = isExpenseType ? (exp['Meio de Pagamento'] || exp.meioPagamento || 'Pix') : '';
          const splitRaw = exp['Divisão Wesley (%)'] !== undefined ? exp['Divisão Wesley (%)'] : exp.divisaoWesley;
          const wesleySplit = splitRaw !== undefined && splitRaw !== '' ? (Number(splitRaw) || 50) : 50;

          return {
            id: exp.ID || exp.id || '',
            date: dateStr,
            description: exp.Descrição || exp.desc || 'Sem descrição',
            value: valor,
            tag: exp.Tag || exp.tag || 'Outros',
            isShared,
            installmentGroupId: isExpenseType ? (exp['ID Parcelamento'] || '') : '',
            owner,
            paymentMethod: meioPagamento,
            wesleySplit,
            raw: exp
          };
        });
      };

      const wesleyParsed = parseList(res.wesleyExpenses, 'Wesley', true);
      const luanaParsed = parseList(res.luanaExpenses, 'Luana', true);
      
      const wesleyRecParsed = parseList(res.wesleyReceivables || [], 'Wesley', false);
      const luanaRecParsed = parseList(res.luanaReceivables || [], 'Luana', false);
      
      // Ordenar por data decrescente (mais recente primeiro)
      const combinedExpenses = [...wesleyParsed, ...luanaParsed].sort((a, b) => b.date.localeCompare(a.date));
      const combinedReceivables = [...wesleyRecParsed, ...luanaRecParsed].sort((a, b) => b.date.localeCompare(a.date));
      
      setExpenses(combinedExpenses);
      setReceivables(combinedReceivables);

    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Erro ao carregar histórico.';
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
        fetchExpenses();
      }
    };
    run();
    return () => {
      active = false;
    };
  }, [fetchExpenses]);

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

  const getMonthName = (monthStr: string) => {
    const [y, m] = monthStr.split('-').map(Number);
    const date = new Date(y, m - 1, 1);
    return date.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  };

  // Open forms/modals
  const handleOpenEdit = (exp: NormalizedExpense) => {
    setEditingExpense(exp);
    setEditDescription(exp.description.replace(/\s*\(\d{2}\/\d{2}\)$/, '')); // Remove (XX/YY) se for parcelado ao preencher o form
    setEditValue(String(exp.value));
    setEditDate(exp.date);
    setEditTag(exp.tag);
    setEditIsShared(exp.isShared);
    setEditWesleySplit(exp.wesleySplit);
    setEditPaymentMethod((exp.paymentMethod || 'Pix') as 'Pix' | 'Cartão Wesley' | 'Cartão Luana' | 'Boleto');
    setEditApplyFuture(false);
  };

  const handleOpenDelete = (exp: NormalizedExpense) => {
    setDeletingExpense(exp);
    setDeleteOption(exp.installmentGroupId ? null : 'single');
  };

  // Save changes
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingExpense) return;

    const parsedVal = parseFloat(editValue);
    if (isNaN(parsedVal) || parsedVal <= 0) {
      alert('Por favor, digite um valor válido.');
      return;
    }

    setSaving(true);
    try {
      const isExpense = viewTab === 'expenses';
      const tabName = isExpense ? `Despesas [${editingExpense.owner}]` : `Recebimentos [${editingExpense.owner}]`;
      
      if (isExpense && editingExpense.installmentGroupId && editApplyFuture) {
        // Atualização futura/coletiva
        await updateInstallments(
          url,
          token,
          tabName,
          editingExpense.installmentGroupId,
          editingExpense.date, // a partir desta parcela inclusive
          {
            Descrição: editDescription.trim(),
            Valor: parsedVal,
            Tag: editTag,
            Compartilhado: editIsShared,
            ['Meio de Pagamento']: editPaymentMethod,
            meioPagamento: editPaymentMethod,
            ['Divisão Wesley (%)']: editIsShared ? editWesleySplit : 50
          }
        );
      } else {
        // Atualização individual
        let expenseArray: unknown[];
        if (isExpense) {
          // Formato da linha de Despesa: [id, date, description, value, tag, isShared, installmentGroupId, paymentMethod]
          const descriptionField = editingExpense.installmentGroupId 
            ? (editingExpense.description.match(/\((\d{2}\/\d{2})\)$/) 
                ? `${editDescription.trim()} (${editingExpense.description.match(/\((\d{2}\/\d{2})\)$/)?.[1]})`
                : editDescription.trim())
            : editDescription.trim();

          expenseArray = [
            editingExpense.id,
            editDate,
            descriptionField,
            parsedVal,
            editTag,
            editIsShared,
            editingExpense.installmentGroupId,
            editPaymentMethod,
            editIsShared ? editWesleySplit : ''
          ];
        } else {
          // Formato da linha de Recebimento: [id, date, description, value, tag]
          expenseArray = [
            editingExpense.id,
            editDate,
            editDescription.trim(),
            parsedVal,
            editTag
          ];
        }

        await updateExpense(url, token, tabName, editingExpense.id, expenseArray);
      }

      setEditingExpense(null);
      await fetchExpenses();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao atualizar lançamento.');
    } finally {
      setSaving(false);
    }
  };

  // Delete handler
  const handleDelete = async () => {
    if (!deletingExpense || !deleteOption) return;

    setRemoving(true);
    try {
      const isExpense = viewTab === 'expenses';
      const tabName = isExpense ? `Despesas [${deletingExpense.owner}]` : `Recebimentos [${deletingExpense.owner}]`;

      if (isExpense && deleteOption === 'future' && deletingExpense.installmentGroupId) {
        await deleteInstallments(
          url, 
          token, 
          tabName, 
          deletingExpense.installmentGroupId, 
          deletingExpense.date
        );
      } else {
        await deleteExpense(url, token, tabName, deletingExpense.id);
      }

      setDeletingExpense(null);
      await fetchExpenses();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao excluir lançamento.');
    } finally {
      setRemoving(false);
    }
  };

  // Apply filters
  const activeItems = viewTab === 'expenses' ? expenses : receivables;

  const filteredExpenses = activeItems.filter(exp => {
    // Owner
    if (ownerFilter !== 'Todos' && exp.owner !== ownerFilter) return false;

    // Category filter (from Dashboard click)
    if (tagFilter) {
      const expTags = exp.tag.split(',').map((t) => t.trim().toLowerCase());
      if (!expTags.includes(tagFilter.trim().toLowerCase())) return false;
    }
    
    // Search
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      const descMatch = exp.description.toLowerCase().includes(query);
      const tagMatch = exp.tag.toLowerCase().includes(query);
      return descMatch || tagMatch;
    }
    
    return true;
  });

  // Calculate stats for filtered view
  const stats = filteredExpenses.reduce(
    (acc, curr) => {
      if (curr.owner === 'Wesley') {
        acc.wesleyTotal += curr.value;
        if (curr.isShared) acc.wesleyShared += curr.value;
      } else {
        acc.luanaTotal += curr.value;
        if (curr.isShared) acc.luanaShared += curr.value;
      }
      return acc;
    },
    { wesleyTotal: 0, luanaTotal: 0, wesleyShared: 0, luanaShared: 0 }
  );

  return (
    <div style={{ width: '100%', maxWidth: '900px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      
      {/* Selector Despesas vs Recebimentos */}
      <div style={{
        display: 'flex',
        backgroundColor: 'var(--bg-secondary)',
        borderRadius: '8px',
        padding: '4px',
        border: '1px solid var(--border-glass)',
        width: '100%',
        maxWidth: '400px',
        margin: '0 auto'
      }}>
        <button
          type="button"
          onClick={() => {
            setViewTab('expenses');
            setOwnerFilter('Todos');
          }}
          style={{
            flex: 1,
            padding: '10px 16px',
            borderRadius: '6px',
            border: 'none',
            backgroundColor: viewTab === 'expenses' ? 'var(--color-primary)' : 'transparent',
            color: viewTab === 'expenses' ? 'var(--text-on-primary)' : 'var(--text-muted)',
            fontWeight: '600',
            fontSize: '0.9rem',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px'
          }}
        >
          Despesas
        </button>
        <button
          type="button"
          onClick={() => {
            setViewTab('receivables');
            setOwnerFilter('Todos');
          }}
          style={{
            flex: 1,
            padding: '10px 16px',
            borderRadius: '6px',
            border: 'none',
            backgroundColor: viewTab === 'receivables' ? 'var(--color-primary)' : 'transparent',
            color: viewTab === 'receivables' ? 'var(--text-on-primary)' : 'var(--text-muted)',
            fontWeight: '600',
            fontSize: '0.9rem',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px'
          }}
        >
          Recebimentos
        </button>
      </div>

      {/* Month Selector Card */}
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

      {/* Control Bar (Filters & Search) */}
      <div className="glass-card" style={{ padding: '16px 20px', display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'center', justifyContent: 'space-between' }}>
        
        {/* Owner segmented selector */}
        <div style={{
          display: 'flex',
          gap: '4px',
          background: 'var(--bg-primary)',
          border: '1px solid var(--border-glass)',
          borderRadius: '8px',
          padding: '4px'
        }}>
          {(['Todos', 'Wesley', 'Luana'] as const).map(opt => {
            const isActive = ownerFilter === opt;
            return (
              <button
                key={opt}
                onClick={() => setOwnerFilter(opt)}
                style={{
                  padding: '6px 16px',
                  borderRadius: '6px',
                  border: 'none',
                  background: isActive ? 'var(--color-primary)' : 'transparent',
                  color: isActive ? 'var(--text-on-primary)' : 'var(--text-muted)',
                  fontSize: '0.85rem',
                  fontWeight: isActive ? 'bold' : 'normal',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                {opt}
              </button>
            );
          })}
        </div>

        {/* Search bar */}
        <div style={{ position: 'relative', flex: '1', minWidth: '220px' }}>
          <Search size={18} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
          <input
            type="text"
            className="form-control"
            placeholder="Buscar por descrição ou tag..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ paddingLeft: '40px', fontSize: '0.9rem' }}
          />
        </div>
      </div>

      {/* Active Category Filter Pill */}
      {tagFilter && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          padding: '10px 14px',
          borderRadius: '12px',
          background: 'var(--color-primary-soft)',
          border: '1px solid var(--color-primary)',
          color: 'var(--color-primary)',
          fontSize: '0.86rem',
          fontWeight: 600
        }}>
          <span>Filtrando por categoria: <strong>{tagFilter}</strong></span>
          <button
            type="button"
            onClick={() => {
              setLocalTagFilter('');
              if (onClearTagFilter) onClearTagFilter();
            }}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--color-primary)',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '0.82rem',
              fontWeight: 700
            }}
          >
            Limpar <X size={15} />
          </button>
        </div>
      )}

      {/* Stats Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: '12px' }}>
        {/* Wesley Stats */}
        <div className="glass-card" style={{ padding: '16px', borderLeft: '4px solid hsl(200, 100%, 45%)' }}>
          <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <User size={14} style={{ color: 'hsl(200, 100%, 50%)' }} />
            <span>Total Wesley</span>
          </div>
          <strong style={{ fontSize: '1.4rem', color: 'var(--text-title)' }}>
            R$ {stats.wesleyTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
          </strong>
          {viewTab === 'expenses' && (
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
              Compartilhado: R$ {stats.wesleyShared.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </div>
          )}
        </div>

        {/* Luana Stats */}
        <div className="glass-card" style={{ padding: '16px', borderLeft: '4px solid hsl(330, 100%, 65%)' }}>
          <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <User size={14} style={{ color: 'hsl(330, 100%, 75%)' }} />
            <span>Total Luana</span>
          </div>
          <strong style={{ fontSize: '1.4rem', color: 'var(--text-title)' }}>
            R$ {stats.luanaTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
          </strong>
          {viewTab === 'expenses' && (
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
              Compartilhado: R$ {stats.luanaShared.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </div>
          )}
        </div>

        {/* Total General */}
        <div className="glass-card" style={{ padding: '16px', borderLeft: '4px solid var(--color-primary)' }}>
          <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Users size={14} style={{ color: 'var(--color-primary)' }} />
            <span>Total Filtrado</span>
          </div>
          <strong style={{ fontSize: '1.4rem', color: 'var(--text-title)' }}>
            R$ {(stats.wesleyTotal + stats.luanaTotal).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
          </strong>
          {viewTab === 'expenses' && (
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
              Total Compartilhado: R$ {(stats.wesleyShared + stats.luanaShared).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </div>
          )}
        </div>
      </div>

      {/* Main Expenses Table */}
      <div className="glass-card" style={{ padding: '16px 20px', overflowX: 'auto' }}>
        {loading ? (
          <div style={{ padding: '28px 0', display: 'flex', justifyContent: 'center' }}>
            <LoadingState compact message="Carregando extrato..." />
          </div>
        ) : filteredExpenses.length === 0 ? (
          <div style={{ padding: '40px 0', textAlign: 'center', color: 'var(--text-muted)' }}>
            {viewTab === 'expenses' ? 'Nenhuma despesa localizada com os filtros ativos.' : 'Nenhum recebimento localizado com os filtros ativos.'}
          </div>
        ) : (
          <>
          <div className="desktop-table-view" style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '600px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-glass)', textAlign: 'left' }}>
                <th style={{ padding: '12px 8px', color: 'var(--text-muted)', fontSize: '0.85rem', fontWeight: 600 }}>Data</th>
                <th style={{ padding: '12px 8px', color: 'var(--text-muted)', fontSize: '0.85rem', fontWeight: 600 }}>Dono</th>
                <th style={{ padding: '12px 8px', color: 'var(--text-muted)', fontSize: '0.85rem', fontWeight: 600 }}>Descrição</th>
                <th style={{ padding: '12px 8px', color: 'var(--text-muted)', fontSize: '0.85rem', fontWeight: 600 }}>Categoria</th>
                {viewTab === 'expenses' && <th style={{ padding: '12px 8px', color: 'var(--text-muted)', fontSize: '0.85rem', fontWeight: 600 }}>Pagamento</th>}
                {viewTab === 'expenses' && <th style={{ padding: '12px 8px', color: 'var(--text-muted)', fontSize: '0.85rem', fontWeight: 600 }}>Tipo</th>}
                <th style={{ padding: '12px 8px', color: 'var(--text-muted)', fontSize: '0.85rem', fontWeight: 600, textAlign: 'right' }}>Valor</th>
                <th style={{ padding: '12px 8px', color: 'var(--text-muted)', fontSize: '0.85rem', fontWeight: 600, textAlign: 'center', width: '100px' }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {filteredExpenses.map(exp => {
                const formattedDate = exp.date ? exp.date.split('-').reverse().join('/') : '---';
                
                return (
                  <tr key={exp.id} style={{ borderBottom: '1px solid var(--border-glass)' }}>
                    {/* Date */}
                    <td style={{ padding: '12px 8px', fontSize: '0.9rem', color: 'var(--text-main)' }}>{formattedDate}</td>
                    
                    {/* Owner */}
                    <td style={{ padding: '12px 8px' }}>
                      <span style={{ 
                        fontSize: '0.8rem', 
                        fontWeight: 600, 
                        color: exp.owner === 'Wesley' ? 'hsl(200, 100%, 75%)' : 'hsl(330, 100%, 75%)' 
                      }}>
                        {exp.owner}
                      </span>
                    </td>
                    
                    {/* Description */}
                    <td style={{ padding: '12px 8px', fontSize: '0.9rem', color: 'var(--text-title)', fontWeight: 500 }}>
                      {exp.description}
                      {exp.installmentGroupId && (
                        <span style={{ 
                          marginLeft: '6px', 
                          fontSize: '0.75rem', 
                          padding: '1px 6px', 
                          borderRadius: '4px', 
                          background: 'var(--bg-tertiary)', 
                          color: 'var(--color-warning)' 
                        }}>
                          Parcelado
                        </span>
                      )}
                    </td>
                    
                    {/* Category */}
                    <td style={{ padding: '12px 8px' }}>
                      <span className="badge badge-individual" style={{ backgroundColor: 'var(--bg-tertiary)', color: 'var(--text-muted)' }}>
                        {exp.tag}
                      </span>
                    </td>
                    
                    {/* Payment Method */}
                    {viewTab === 'expenses' && (
                      <td style={{ padding: '12px 8px', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                        {exp.paymentMethod || 'Pix'}
                      </td>
                    )}

                    {/* Shared vs Individual */}
                    {viewTab === 'expenses' && (
                      <td style={{ padding: '12px 8px' }}>
                        {exp.isShared ? (
                          <span className="badge badge-shared" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <Users size={10} /> Compartilhado
                          </span>
                        ) : (
                          <span className="badge badge-individual" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <User size={10} /> Individual
                          </span>
                        )}
                      </td>
                    )}
                    
                    {/* Value */}
                    <td style={{ padding: '12px 8px', fontSize: '0.95rem', fontWeight: 'bold', color: exp.value < 0 ? 'var(--color-primary)' : 'var(--text-title)', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {exp.value < 0 ? '- ' : ''}R$ {Math.abs(exp.value).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </td>
                    
                    {/* Actions */}
                    <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                      <div style={{ display: 'flex', gap: '8px', justifyContent: 'center' }}>
                        <button 
                          onClick={() => handleOpenEdit(exp)}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            color: 'var(--text-muted)',
                            padding: '4px',
                            transition: 'color 0.15s ease'
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.color = 'var(--color-primary)'}
                          onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
                          title="Editar lançamento"
                        >
                          <Edit2 size={16} />
                        </button>
                        <button 
                          onClick={() => handleOpenDelete(exp)}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            color: 'var(--text-muted)',
                            padding: '4px',
                            transition: 'color 0.15s ease'
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.color = 'var(--color-danger)'}
                          onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
                          title="Excluir lançamento"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>

          <div className="mobile-card-list">
            {filteredExpenses.map((exp) => {
              const formattedDate = exp.date ? exp.date.split('-').reverse().slice(0, 2).join('/') : '---';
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
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ color: 'var(--text-title)', fontSize: '0.92rem', wordBreak: 'break-word' }}>
                        {exp.description}
                      </strong>
                    </div>
                    <strong style={{ color: exp.value < 0 ? 'var(--color-primary)' : 'var(--text-title)', fontSize: '0.94rem', whiteSpace: 'nowrap' }}>
                      {exp.value < 0 ? '- ' : ''}R$ {Math.abs(exp.value).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </strong>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      <span>{formattedDate}</span>
                      <span>·</span>
                      <span style={{ padding: '2px 7px', borderRadius: '6px', background: 'var(--bg-tertiary)' }}>{exp.tag}</span>
                      <span style={{ color: exp.owner === 'Wesley' ? '#0284C7' : '#DB2777', fontWeight: 600 }}>{exp.owner}</span>
                      {viewTab === 'expenses' && <span>· {exp.paymentMethod || 'Pix'}</span>}
                      {viewTab === 'expenses' && exp.isShared && (
                        <span style={{ color: 'var(--color-primary)', fontWeight: 600 }}>Compartilhado</span>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(exp)}
                        style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-glass)', color: 'var(--text-main)', cursor: 'pointer', padding: '6px', borderRadius: '8px', display: 'flex' }}
                        title="Editar lançamento"
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenDelete(exp)}
                        style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-glass)', color: 'var(--color-danger)', cursor: 'pointer', padding: '6px', borderRadius: '8px', display: 'flex' }}
                        title="Excluir lançamento"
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

      {/* EDIT MODAL */}
      {editingExpense && (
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
          <div className="glass-card" style={{ width: '90%', maxWidth: '450px', padding: '24px', backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-active)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '1.2rem', margin: 0 }}>Editar {viewTab === 'expenses' ? 'Despesa' : 'Recebimento'} ({editingExpense.owner})</h3>
              <button 
                onClick={() => setEditingExpense(null)} 
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Descrição */}
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Descrição</label>
                <input
                  type="text"
                  className="form-control"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  disabled={saving}
                  required
                />
              </div>

              {/* Valor */}
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Valor (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="form-control"
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  disabled={saving}
                  required
                />
              </div>

              {/* Data */}
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Data</label>
                <input
                  type="date"
                  className="form-control"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  disabled={saving}
                  required
                />
              </div>

              {/* Categoria (múltipla seleção) */}
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Categorias / Tags</label>
                <TagMultiSelect
                  options={viewTab === 'expenses' ? expenseTags : incomeTags}
                  selected={parseTags(editTag)}
                  onChange={(next) => setEditTag(serializeTags(next))}
                  disabled={saving}
                />
              </div>

              {/* Meio de Pagamento (somente para despesas) */}
              {viewTab === 'expenses' && (
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Meio de Pagamento</label>
                  <select
                    className="form-control"
                    value={editPaymentMethod}
                    onChange={(e) => setEditPaymentMethod(e.target.value)}
                    disabled={saving}
                  >
                    {Array.from(new Set([...buildPaymentMethodOptions(creditCards), editPaymentMethod])).map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>
              )}

              {/* Compartilhado */}
              {viewTab === 'expenses' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 0' }}>
                  <input
                    type="checkbox"
                    id="editIsShared"
                    checked={editIsShared}
                    onChange={(e) => setEditIsShared(e.target.checked)}
                    disabled={saving}
                    style={{ width: '18px', height: '18px', cursor: 'pointer', accentColor: 'var(--color-primary)' }}
                  />
                  <label htmlFor="editIsShared" style={{ fontSize: '0.9rem', cursor: 'pointer', userSelect: 'none' }}>
                    Despesa Compartilhada
                  </label>
                </div>
              )}

              {/* Divisão da Despesa Compartilhada */}
              {viewTab === 'expenses' && editIsShared && (() => {
                const totalNumeric = parseFloat(editValue) || 0;
                const wesleyAmount = (totalNumeric * editWesleySplit) / 100;
                const luanaAmount = (totalNumeric * (100 - editWesleySplit)) / 100;
                const fmtBRL = (v: number) =>
                  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);

                return (
                  <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    padding: '12px 14px',
                    backgroundColor: 'var(--bg-primary)',
                    border: '1px solid var(--border-glass)',
                    borderRadius: '8px'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem', fontWeight: 500 }}>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                        <span style={{ color: '#00b4d8', fontWeight: 600 }}>Wesley {editWesleySplit}%</span>
                        <span style={{ fontSize: '0.8rem', color: 'var(--text-title)', fontWeight: 700 }}>
                          {fmtBRL(wesleyAmount)}
                        </span>
                      </div>
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>Divisão</span>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                        <span style={{ color: '#ff007f', fontWeight: 600 }}>Luana {100 - editWesleySplit}%</span>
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
                      value={editWesleySplit}
                      onChange={(e) => setEditWesleySplit(Number(e.target.value))}
                      disabled={saving}
                      style={{ width: '100%', accentColor: 'var(--color-primary)', cursor: 'pointer' }}
                    />
                  </div>
                );
              })()}

              {/* Future Installments Switch (Only for parcelled ones) */}
              {viewTab === 'expenses' && editingExpense.installmentGroupId && (
                <div style={{ 
                  display: 'flex', 
                  flexDirection: 'column', 
                  gap: '4px',
                  background: 'var(--bg-primary)', 
                  border: '1px solid var(--color-warning)', 
                  borderRadius: '8px', 
                  padding: '10px 12px' 
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <input
                      type="checkbox"
                      id="editApplyFuture"
                      checked={editApplyFuture}
                      onChange={(e) => setEditApplyFuture(e.target.checked)}
                      disabled={saving}
                      style={{ width: '18px', height: '18px', cursor: 'pointer', accentColor: 'var(--color-warning)' }}
                    />
                    <label htmlFor="editApplyFuture" style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--color-warning)', cursor: 'pointer', userSelect: 'none' }}>
                      Atualizar parcelas futuras
                    </label>
                  </div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginLeft: '26px' }}>
                    Aplica a alteração de Descrição, Valor, Categoria e Divisão nesta e em todas as parcelas subsequentes.
                  </span>
                </div>
              )}

              {/* Submit Buttons */}
              <div style={{ display: 'flex', gap: '12px', marginTop: '8px' }}>
                <button 
                  type="button" 
                  className="btn btn-secondary" 
                  onClick={() => setEditingExpense(null)}
                  disabled={saving}
                  style={{ flex: 1 }}
                >
                  Cancelar
                </button>
                <button 
                  type="submit" 
                  className="btn btn-primary" 
                  disabled={saving}
                  style={{ flex: 1.5 }}
                >
                  {saving ? 'Salvando...' : 'Salvar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE MODAL */}
      {deletingExpense && (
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
          <div className="glass-card" style={{ width: '90%', maxWidth: '420px', padding: '24px', backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--color-danger)' }}>
            <h3 style={{ fontSize: '1.2rem', marginBottom: '8px', color: 'var(--text-title)' }}>Excluir {viewTab === 'expenses' ? 'Despesa' : 'Recebimento'}</h3>
            
            {deletingExpense.installmentGroupId ? (
              // Parcelled flow
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                  A despesa <strong>{deletingExpense.description}</strong> é parcelada. Como deseja excluí-la?
                </p>
                
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <button
                    onClick={() => setDeleteOption('single')}
                    style={{
                      padding: '12px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-glass)',
                      background: deleteOption === 'single' ? 'var(--color-primary-glow)' : 'var(--bg-primary)',
                      color: deleteOption === 'single' ? 'var(--color-primary)' : 'var(--text-main)',
                      borderColor: deleteOption === 'single' ? 'var(--color-primary)' : 'var(--border-glass)',
                      textAlign: 'left',
                      cursor: 'pointer',
                      fontSize: '0.85rem',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between'
                    }}
                  >
                    <span>Excluir apenas esta parcela</span>
                    {deleteOption === 'single' && <Check size={16} />}
                  </button>
                  
                  <button
                    onClick={() => setDeleteOption('future')}
                    style={{
                      padding: '12px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-glass)',
                      background: deleteOption === 'future' ? 'var(--color-danger-glow)' : 'var(--bg-primary)',
                      color: deleteOption === 'future' ? 'var(--color-danger)' : 'var(--text-main)',
                      borderColor: deleteOption === 'future' ? 'var(--color-danger)' : 'var(--border-glass)',
                      textAlign: 'left',
                      cursor: 'pointer',
                      fontSize: '0.85rem',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between'
                    }}
                  >
                    <div>
                      <strong style={{ display: 'block' }}>Excluir esta e todas as futuras</strong>
                      <span style={{ fontSize: '0.75rem', opacity: 0.8 }}>Apaga esta e as próximas parcelas vinculadas</span>
                    </div>
                    {deleteOption === 'future' && <Check size={16} />}
                  </button>
                </div>

                <div style={{ display: 'flex', gap: '12px', marginTop: '8px' }}>
                  <button 
                    className="btn btn-secondary" 
                    onClick={() => setDeletingExpense(null)}
                    disabled={removing}
                    style={{ flex: 1 }}
                  >
                    Cancelar
                  </button>
                  <button 
                    className="btn btn-danger" 
                    onClick={handleDelete}
                    disabled={removing || !deleteOption}
                    style={{ flex: 1.5 }}
                  >
                    {removing ? 'Excluindo...' : 'Confirmar Exclusão'}
                  </button>
                </div>
              </div>
            ) : (
              // Standard flow
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                  Tem certeza que deseja excluir {viewTab === 'expenses' ? 'a despesa' : 'o recebimento'} <strong>{deletingExpense.description}</strong> no valor de <strong>R$ {deletingExpense.value.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong>?
                </p>
                
                <div style={{ display: 'flex', gap: '12px' }}>
                  <button 
                    className="btn btn-secondary" 
                    onClick={() => setDeletingExpense(null)}
                    disabled={removing}
                    style={{ flex: 1 }}
                  >
                    Cancelar
                  </button>
                  <button 
                    className="btn btn-danger" 
                    onClick={handleDelete}
                    disabled={removing}
                    style={{ flex: 1.5 }}
                  >
                    {removing ? 'Excluindo...' : 'Excluir'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  );
};
