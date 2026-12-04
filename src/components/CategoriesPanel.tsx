import React, { useState, useEffect, useCallback } from 'react';
import {
  getCategories,
  addCategory,
  toggleCategoryActive,
  updateCategoryName
} from '../services/api';
import type { CategoryItem } from '../services/api';
import { LoadingState } from './LoadingState';
import {
  Tag,
  Plus,
  Power,
  RotateCcw,
  Pencil,
  Check,
  X,
  AlertCircle,
  CheckCircle2
} from 'lucide-react';

export const CategoriesPanel: React.FC = () => {
  const [selectedType, setSelectedType] = useState<'expense' | 'income'>('expense');
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [fromFallback, setFromFallback] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  // Form nova categoria
  const [newName, setNewName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Estado de ação por item
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2600);
  };

  const fetchCategories = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getCategories();
      setCategories(res.categories);
      setFromFallback(Boolean(res.fromFallback));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar categorias.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      await Promise.resolve();
      if (active) fetchCategories();
    };
    run();
    return () => {
      active = false;
    };
  }, [fetchCategories]);

  const filtered = categories.filter((c) => c.type === selectedType);
  const activeList = filtered.filter((c) => c.active);
  const inactiveList = filtered.filter((c) => !c.active);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const clean = newName.trim();
    if (!clean) {
      setError('Digite um nome para a categoria.');
      return;
    }

    const exists = filtered.some((c) => c.name.trim().toLowerCase() === clean.toLowerCase());
    if (exists) {
      setError(`A categoria "${clean}" já existe em ${selectedType === 'expense' ? 'Despesas' : 'Recebimentos'}.`);
      return;
    }

    setSubmitting(true);
    try {
      await addCategory(clean, selectedType);
      setNewName('');
      showToast(`Categoria "${clean}" cadastrada!`);
      await fetchCategories();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cadastrar categoria. Verifique se a tabela categories foi criada no Supabase.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (cat: CategoryItem) => {
    setError('');
    setBusyId(cat.id);
    try {
      await toggleCategoryActive(cat.id, !cat.active);
      showToast(cat.active ? `"${cat.name}" inativada.` : `"${cat.name}" reativada!`);
      await fetchCategories();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao alterar status da categoria.');
    } finally {
      setBusyId(null);
    }
  };

  const handleStartEdit = (cat: CategoryItem) => {
    setEditingId(cat.id);
    setEditValue(cat.name);
    setError('');
  };

  const handleSaveEdit = async (cat: CategoryItem) => {
    const clean = editValue.trim();
    if (!clean) {
      setError('O nome da categoria não pode ficar vazio.');
      return;
    }
    if (clean === cat.name) {
      setEditingId(null);
      return;
    }
    const exists = filtered.some(
      (c) => c.id !== cat.id && c.name.trim().toLowerCase() === clean.toLowerCase()
    );
    if (exists) {
      setError(`Já existe uma categoria chamada "${clean}".`);
      return;
    }

    setBusyId(cat.id);
    try {
      await updateCategoryName(cat.id, clean);
      setEditingId(null);
      showToast('Categoria atualizada!');
      await fetchCategories();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao renomear categoria.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div style={{ width: '100%', maxWidth: '720px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Toast */}
      {toast && (
        <div style={{
          position: 'fixed',
          top: '24px',
          left: '50%',
          transform: 'translateX(-50%)',
          background: 'var(--bg-secondary)',
          border: '1px solid var(--color-primary)',
          color: 'var(--color-primary)',
          borderRadius: '12px',
          padding: '10px 18px',
          boxShadow: 'var(--shadow-lg)',
          zIndex: 2000,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          fontSize: '0.88rem',
          fontWeight: 600
        }}>
          <CheckCircle2 size={17} />
          <span>{toast}</span>
        </div>
      )}

      {/* Switch Despesas / Recebimentos */}
      <div style={{
        display: 'flex',
        background: 'var(--bg-tertiary)',
        borderRadius: '12px',
        padding: '4px',
        maxWidth: '340px'
      }}>
        <button
          type="button"
          onClick={() => {
            setSelectedType('expense');
            setError('');
            setEditingId(null);
          }}
          style={{
            flex: 1,
            padding: '9px 14px',
            borderRadius: '9px',
            border: 'none',
            background: selectedType === 'expense' ? 'var(--color-primary)' : 'transparent',
            color: selectedType === 'expense' ? 'var(--text-on-primary)' : 'var(--text-muted)',
            fontWeight: 600,
            fontSize: '0.88rem',
            cursor: 'pointer',
            transition: 'all 0.15s ease'
          }}
        >
          Despesas
        </button>
        <button
          type="button"
          onClick={() => {
            setSelectedType('income');
            setError('');
            setEditingId(null);
          }}
          style={{
            flex: 1,
            padding: '9px 14px',
            borderRadius: '9px',
            border: 'none',
            background: selectedType === 'income' ? 'var(--color-primary)' : 'transparent',
            color: selectedType === 'income' ? 'var(--text-on-primary)' : 'var(--text-muted)',
            fontWeight: 600,
            fontSize: '0.88rem',
            cursor: 'pointer',
            transition: 'all 0.15s ease'
          }}
        >
          Recebimentos
        </button>
      </div>

      {/* Aviso se a tabela ainda não foi criada no Supabase */}
      {fromFallback && !loading && (
        <div style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: '10px',
          background: 'var(--color-warning-soft)',
          border: '1px solid var(--color-warning)',
          borderRadius: '12px',
          padding: '12px 16px',
          color: 'var(--text-title)',
          fontSize: '0.85rem'
        }}>
          <AlertCircle size={18} style={{ color: 'var(--color-warning)', flexShrink: 0, marginTop: '2px' }} />
          <span>
            Exibindo categorias padrão. Para salvar novas categorias ou inativar existentes, crie a tabela <code>public.categories</code> no Supabase (SQL Editor).
          </span>
        </div>
      )}

      {/* Mensagem de erro */}
      {error && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          background: 'var(--color-danger-glow)',
          border: '1px solid var(--color-danger)',
          borderRadius: '12px',
          padding: '12px 16px',
          color: 'var(--color-danger)',
          fontSize: '0.88rem'
        }}>
          <AlertCircle size={17} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      {/* Formulário Nova Categoria */}
      <form onSubmit={handleAdd} className="glass-card" style={{ padding: '20px' }}>
        <label className="form-label" htmlFor="new-category-name" style={{ display: 'block', marginBottom: '10px' }}>
          Nova categoria de {selectedType === 'expense' ? 'Despesa' : 'Recebimento'}
        </label>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <input
            id="new-category-name"
            type="text"
            className="form-control"
            placeholder={selectedType === 'expense' ? 'Ex: Farmácia, Assinaturas, Viagem...' : 'Ex: Dividendos, Bônus, Reembolso...'}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            disabled={submitting}
            style={{ flex: 1, minWidth: '200px' }}
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={submitting || !newName.trim()}
            style={{ width: 'auto', padding: '10px 18px' }}
          >
            <Plus size={17} />
            {submitting ? 'Salvando...' : 'Adicionar'}
          </button>
        </div>
      </form>

      {loading ? (
        <LoadingState message="Carregando categorias..." />
      ) : (
        <>
          {/* Categorias Ativas */}
          <section className="glass-card" style={{ padding: '20px' }}>
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '14px',
              paddingBottom: '10px',
              borderBottom: '1px solid var(--border-glass)'
            }}>
              <h3 style={{ fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Tag size={17} style={{ color: 'var(--color-primary)' }} />
                Categorias ativas
              </h3>
              <span style={{
                fontSize: '0.78rem',
                fontWeight: 700,
                padding: '3px 10px',
                borderRadius: '999px',
                background: 'var(--color-primary-soft)',
                color: 'var(--color-primary)'
              }}>
                {activeList.length}
              </span>
            </div>

            {activeList.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem', textAlign: 'center', padding: '20px 0' }}>
                Nenhuma categoria ativa cadastrada.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {activeList.map((cat) => {
                  const isEditing = editingId === cat.id;
                  const isBusy = busyId === cat.id;

                  return (
                    <div
                      key={cat.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        padding: '10px 14px',
                        borderRadius: '12px',
                        background: 'var(--bg-primary)',
                        border: '1px solid var(--border-glass)'
                      }}
                    >
                      {isEditing ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1 }}>
                          <input
                            type="text"
                            className="form-control"
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveEdit(cat);
                              if (e.key === 'Escape') setEditingId(null);
                            }}
                            disabled={isBusy}
                            autoFocus
                            style={{ padding: '7px 10px', fontSize: '0.9rem' }}
                          />
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => handleSaveEdit(cat)}
                            disabled={isBusy}
                            style={{ width: 'auto', padding: '7px 10px' }}
                            title="Salvar"
                          >
                            <Check size={15} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => setEditingId(null)}
                            disabled={isBusy}
                            style={{ width: 'auto', padding: '7px 10px' }}
                            title="Cancelar"
                          >
                            <X size={15} />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                            <span style={{
                              width: '8px',
                              height: '8px',
                              borderRadius: '999px',
                              background: 'var(--color-primary)',
                              flexShrink: 0
                            }} />
                            <strong style={{ color: 'var(--text-title)', fontSize: '0.92rem' }}>
                              {cat.name}
                            </strong>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                            {!fromFallback && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  onClick={() => handleStartEdit(cat)}
                                  disabled={isBusy}
                                  title="Renomear categoria"
                                  style={{ width: 'auto', padding: '6px 10px', fontSize: '0.8rem' }}
                                >
                                  <Pencil size={13} />
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  onClick={() => handleToggleActive(cat)}
                                  disabled={isBusy}
                                  style={{
                                    width: 'auto',
                                    padding: '6px 12px',
                                    fontSize: '0.8rem',
                                    color: 'var(--color-danger)'
                                  }}
                                >
                                  <Power size={13} />
                                  {isBusy ? 'Salvando...' : 'Inativar'}
                                </button>
                              </>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Categorias Inativas */}
          {inactiveList.length > 0 && (
            <section className="glass-card" style={{ padding: '20px' }}>
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '14px',
                paddingBottom: '10px',
                borderBottom: '1px solid var(--border-glass)'
              }}>
                <h3 style={{ fontSize: '0.95rem', color: 'var(--text-muted)' }}>
                  Categorias inativas
                </h3>
                <span style={{
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  padding: '3px 10px',
                  borderRadius: '999px',
                  background: 'var(--bg-tertiary)',
                  color: 'var(--text-muted)'
                }}>
                  {inactiveList.length}
                </span>
              </div>

              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '12px' }}>
                Categorias inativas não aparecem em novos lançamentos, mas continuam preservadas no histórico antigo.
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {inactiveList.map((cat) => {
                  const isBusy = busyId === cat.id;
                  return (
                    <div
                      key={cat.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        padding: '10px 14px',
                        borderRadius: '12px',
                        background: 'var(--bg-primary)',
                        border: '1px solid var(--border-glass)',
                        opacity: 0.78
                      }}
                    >
                      <span style={{ color: 'var(--text-muted)', textDecoration: 'line-through', fontSize: '0.9rem' }}>
                        {cat.name}
                      </span>

                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => handleToggleActive(cat)}
                        disabled={isBusy}
                        style={{
                          width: 'auto',
                          padding: '6px 12px',
                          fontSize: '0.8rem',
                          color: 'var(--color-primary)'
                        }}
                      >
                        <RotateCcw size={13} />
                        {isBusy ? 'Ativando...' : 'Reativar'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};
