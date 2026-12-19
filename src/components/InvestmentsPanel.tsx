import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { getInvestmentsData, addExpenses } from '../services/api';
import type { InvestmentMovement } from '../services/api';
import { LoadingState } from './LoadingState';
import {
  PiggyBank,
  TrendingUp,
  ArrowUpRight,
  ArrowDownLeft,
  Plus,
  Minus,
  Sparkles,
  CheckCircle2,
  X
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from 'recharts';

interface InvestmentsPanelProps {
  currentUser: 'Wesley' | 'Luana';
}

const INITIAL_BALANCE_KEY = 'finance_investments_initial_balance_v1';

const formatBRL = (v: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);

/**
 * Calcula juros compostos com aportes mensais regulares.
 * Retorna o total acumulado, total aportado e total de rendimentos após `months` meses.
 */
function simulateCompound(
  startingBalance: number,
  monthlyContribution: number,
  annualRatePct: number,
  months: number
) {
  const monthlyRate = annualRatePct > 0 ? Math.pow(1 + annualRatePct / 100, 1 / 12) - 1 : 0;
  let balance = Math.max(0, startingBalance);
  let contributed = Math.max(0, startingBalance);

  for (let m = 1; m <= months; m++) {
    balance = balance * (1 + monthlyRate) + monthlyContribution;
    contributed += monthlyContribution;
  }

  return {
    total: balance,
    contributed,
    earnings: Math.max(0, balance - contributed)
  };
}

export const InvestmentsPanel: React.FC<InvestmentsPanelProps> = ({ currentUser }) => {
  const [loading, setLoading] = useState(true);
  const [movements, setMovements] = useState<InvestmentMovement[]>([]);
  const [totalAportes, setTotalAportes] = useState(0);
  const [totalResgates, setTotalResgates] = useState(0);
  const [netAccumulated, setNetAccumulated] = useState(0);
  const [monthlyAverageRealized, setMonthlyAverageRealized] = useState(0);
  const [recurringMonthlyTarget, setRecurringMonthlyTarget] = useState(0);

  // Saldo inicial opcional (o que o casal já tinha guardado antes de 2027)
  const [initialBalance, setInitialBalance] = useState<number>(() => {
    const saved = localStorage.getItem(INITIAL_BALANCE_KEY);
    return saved ? parseFloat(saved) || 0 : 0;
  });
  const [editingInitial, setEditingInitial] = useState(false);
  const [initialInput, setInitialInput] = useState('');

  // Parâmetros da projeção
  const [horizonYears, setHorizonYears] = useState<1 | 5 | 10>(5);
  const [annualRate, setAnnualRate] = useState<number>(10);
  const [customMonthly, setCustomMonthly] = useState<number | null>(null);

  // Modal de Aporte ou Resgate rápido
  const [movementModal, setMovementModal] = useState<'aporte' | 'resgate' | null>(null);
  const [movDesc, setMovDesc] = useState('');
  const [movVal, setMovVal] = useState('');
  const [movDate, setMovDate] = useState(() => {
    const today = new Date().toISOString().split('T')[0];
    return today < '2027-01-01' ? '2027-01-05' : today;
  });
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState('');

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getInvestmentsData();
      setMovements(res.movements);
      setTotalAportes(res.totalAportes);
      setTotalResgates(res.totalResgates);
      setNetAccumulated(res.netAccumulated);
      setMonthlyAverageRealized(res.monthlyAverageRealized);
      setRecurringMonthlyTarget(res.recurringMonthlyTarget);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      await Promise.resolve();
      if (active) await fetchData();
    };
    run();
    return () => {
      active = false;
    };
  }, [fetchData]);

  const currentTotalInvested = Math.max(0, initialBalance + netAccumulated);
  const baseMonthlyRate = monthlyAverageRealized > 0
    ? monthlyAverageRealized
    : (recurringMonthlyTarget > 0 ? recurringMonthlyTarget : 2000);
  const effectiveMonthly = customMonthly !== null ? customMonthly : baseMonthlyRate;

  const proj1y = useMemo(
    () => simulateCompound(currentTotalInvested, effectiveMonthly, annualRate, 12),
    [currentTotalInvested, effectiveMonthly, annualRate]
  );
  const proj5y = useMemo(
    () => simulateCompound(currentTotalInvested, effectiveMonthly, annualRate, 60),
    [currentTotalInvested, effectiveMonthly, annualRate]
  );
  const proj10y = useMemo(
    () => simulateCompound(currentTotalInvested, effectiveMonthly, annualRate, 120),
    [currentTotalInvested, effectiveMonthly, annualRate]
  );

  // Série para o gráfico
  const chartData = useMemo(() => {
    const points: { label: string; total: number; aportado: number }[] = [];
    if (horizonYears === 1) {
      for (let m = 0; m <= 12; m++) {
        const sim = simulateCompound(currentTotalInvested, effectiveMonthly, annualRate, m);
        points.push({
          label: m === 0 ? 'Hoje' : `Mês ${m}`,
          total: parseFloat(sim.total.toFixed(2)),
          aportado: parseFloat(sim.contributed.toFixed(2))
        });
      }
    } else {
      for (let y = 0; y <= horizonYears; y++) {
        const sim = simulateCompound(currentTotalInvested, effectiveMonthly, annualRate, y * 12);
        points.push({
          label: y === 0 ? 'Hoje' : `${y} ano${y > 1 ? 's' : ''}`,
          total: parseFloat(sim.total.toFixed(2)),
          aportado: parseFloat(sim.contributed.toFixed(2))
        });
      }
    }
    return points;
  }, [currentTotalInvested, effectiveMonthly, annualRate, horizonYears]);

  const handleSaveInitialBalance = () => {
    const num = Math.max(0, parseFloat(initialInput) || 0);
    setInitialBalance(num);
    localStorage.setItem(INITIAL_BALANCE_KEY, String(num));
    setEditingInitial(false);
    setToast('Saldo inicial atualizado!');
    setTimeout(() => setToast(''), 2500);
  };

  const handleSaveMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!movementModal) return;
    const valNum = parseFloat(movVal);
    if (isNaN(valNum) || valNum <= 0) {
      alert('Digite um valor válido.');
      return;
    }

    setSubmitting(true);
    try {
      if (movementModal === 'aporte') {
        const id = `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        await addExpenses('', '', `Despesas [${currentUser}]`, [[
          id,
          movDate,
          movDesc.trim() || 'Aporte em Investimentos',
          valNum,
          'Investimentos',
          false,
          '',
          'Pix'
        ]]);
        setToast('Aporte registrado com sucesso!');
      } else {
        const id = `rec_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        await addExpenses('', '', `Recebimentos [${currentUser}]`, [[
          id,
          movDate,
          movDesc.trim() || 'Resgate de Investimento',
          valNum,
          'Resgate Investimento'
        ]]);
        setToast('Resgate registrado e abatido do acumulado!');
      }
      setMovementModal(null);
      setMovDesc('');
      setMovVal('');
      setTimeout(() => setToast(''), 2800);
      await fetchData();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao registrar movimentação.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && movements.length === 0) {
    return <LoadingState message="Calculando patrimônio e projeções..." />;
  }

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '18px' }}>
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

      {/* Hero: Patrimônio Acumulado */}
      <section className="glass-card" style={{ padding: '22px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '14px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-primary)' }}>
              <PiggyBank size={16} /> Patrimônio Investido Acumulado
            </div>
            <div style={{ fontSize: '2.1rem', fontWeight: 800, color: 'var(--text-title)', fontFamily: 'var(--font-title)', marginTop: '4px' }}>
              {formatBRL(currentTotalInvested)}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '2px', display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
              <span>Aportes: <strong style={{ color: 'var(--color-primary)' }}>+{formatBRL(totalAportes)}</strong></span>
              <span>·</span>
              <span>Resgates: <strong style={{ color: 'var(--color-danger)' }}>-{formatBRL(totalResgates)}</strong></span>
              <span>·</span>
              {editingInitial ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="form-control"
                    value={initialInput}
                    onChange={(e) => setInitialInput(e.target.value)}
                    placeholder="Saldo anterior"
                    style={{ width: '120px', padding: '4px 8px', fontSize: '0.8rem' }}
                  />
                  <button type="button" className="btn btn-primary" onClick={handleSaveInitialBalance} style={{ width: 'auto', padding: '4px 10px', fontSize: '0.78rem' }}>
                    OK
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setInitialInput(String(initialBalance));
                    setEditingInitial(true);
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--color-primary)',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textDecoration: 'underline'
                  }}
                >
                  Saldo anterior: {formatBRL(initialBalance)} (editar)
                </button>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setMovementModal('aporte');
                setMovDesc('Guardar');
                setMovVal('');
              }}
              style={{ width: 'auto', padding: '9px 14px', fontSize: '0.84rem' }}
            >
              <Plus size={16} /> Novo Aporte
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setMovementModal('resgate');
                setMovDesc('Resgate Investimento');
                setMovVal('');
              }}
              style={{ width: 'auto', padding: '9px 14px', fontSize: '0.84rem', color: 'var(--color-danger)' }}
            >
              <Minus size={16} /> Registrar Resgate
            </button>
          </div>
        </div>
      </section>

      {/* Projeção 1, 5 e 10 Anos */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: '12px' }}>
        {[
          { years: 1 as const, label: 'Em 1 ano (Próx. ano)', data: proj1y },
          { years: 5 as const, label: 'Em 5 anos', data: proj5y },
          { years: 10 as const, label: 'Em 10 anos', data: proj10y }
        ].map((item) => {
          const isSelected = horizonYears === item.years;
          return (
            <button
              key={item.years}
              type="button"
              onClick={() => setHorizonYears(item.years)}
              className="glass-card"
              style={{
                padding: '18px',
                textAlign: 'left',
                cursor: 'pointer',
                borderColor: isSelected ? 'var(--color-primary)' : 'var(--border-glass)',
                background: isSelected ? 'var(--color-primary-soft)' : 'var(--bg-glass-card)'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: isSelected ? 'var(--color-primary)' : 'var(--text-muted)' }}>
                  {item.label}
                </span>
                <Sparkles size={15} style={{ color: 'var(--color-primary)' }} />
              </div>
              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--text-title)', marginTop: '6px' }}>
                {formatBRL(item.data.total)}
              </div>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                Aportado: {formatBRL(item.data.contributed)}
                {item.data.earnings > 0 && (
                  <> · <span style={{ color: 'var(--color-primary)', fontWeight: 600 }}>+{formatBRL(item.data.earnings)} juros</span></>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Controles da Simulação + Gráfico */}
      <section className="glass-card" style={{ padding: '20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
          <div>
            <h3 style={{ fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
              <TrendingUp size={18} style={{ color: 'var(--color-primary)' }} />
              Perspectiva Patrimonial ({horizonYears} {horizonYears === 1 ? 'ano' : 'anos'})
            </h3>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {monthlyAverageRealized > 0
                ? `Baseado na sua média real de ${formatBRL(monthlyAverageRealized)}/mês`
                : `Baseado na sua meta recorrente de ${formatBRL(baseMonthlyRate)}/mês`}
            </span>
          </div>

          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {[0, 8, 10, 12].map((rate) => (
              <button
                key={rate}
                type="button"
                onClick={() => setAnnualRate(rate)}
                style={{
                  padding: '5px 10px',
                  borderRadius: '999px',
                  border: `1px solid ${annualRate === rate ? 'var(--color-primary)' : 'var(--border-glass)'}`,
                  background: annualRate === rate ? 'var(--color-primary-soft)' : 'var(--bg-primary)',
                  color: annualRate === rate ? 'var(--color-primary)' : 'var(--text-muted)',
                  fontSize: '0.76rem',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                {rate === 0 ? 'Sem juros' : `${rate}% a.a.`}
              </button>
            ))}
          </div>
        </div>

        {/* Slider para simular aporte mensal */}
        <div style={{
          padding: '12px 14px',
          borderRadius: '12px',
          background: 'var(--bg-primary)',
          border: '1px solid var(--border-glass)',
          marginBottom: '18px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.84rem', marginBottom: '6px' }}>
            <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>Aporte mensal simulado</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <strong style={{ color: 'var(--color-primary)', fontSize: '0.95rem' }}>{formatBRL(effectiveMonthly)}/mês</strong>
              {customMonthly !== null && (
                <button
                  type="button"
                  onClick={() => setCustomMonthly(null)}
                  style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', fontSize: '0.74rem', cursor: 'pointer', textDecoration: 'underline' }}
                >
                  usar média
                </button>
              )}
            </div>
          </div>
          <input
            type="range"
            min="200"
            max="10000"
            step="100"
            value={Math.min(10000, Math.max(200, Math.round(effectiveMonthly)))}
            onChange={(e) => setCustomMonthly(Number(e.target.value))}
            style={{ width: '100%', accentColor: 'var(--color-primary)', cursor: 'pointer' }}
          />
        </div>

        {/* Gráfico */}
        <div style={{ width: '100%', height: '240px' }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="invTotalGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10B981" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-glass)" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
              <YAxis
                tickFormatter={(v) => v >= 1000 ? `${Math.round(v / 1000)}k` : String(v)}
                tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                axisLine={false}
                tickLine={false}
                width={44}
              />
              <Tooltip
                formatter={(val: unknown, name: unknown) => [
                  formatBRL(Number(val) || 0),
                  name === 'total' ? 'Com rendimentos' : 'Total aportado'
                ]}
                contentStyle={{
                  backgroundColor: 'var(--bg-secondary)',
                  borderColor: 'var(--border-glass)',
                  color: 'var(--text-title)',
                  borderRadius: '10px',
                  fontSize: '0.84rem'
                }}
              />
              <Area type="monotone" dataKey="total" stroke="#10B981" strokeWidth={2.5} fill="url(#invTotalGrad)" />
              <Area type="monotone" dataKey="aportado" stroke="#64748B" strokeWidth={1.5} strokeDasharray="4 4" fill="transparent" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Histórico de Aportes e Resgates */}
      <section className="glass-card" style={{ padding: '20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <h3 style={{ fontSize: '1rem', margin: 0 }}>Histórico de Aportes e Resgates</h3>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>
            {movements.length} movimentaç{movements.length === 1 ? 'ão' : 'ões'}
          </span>
        </div>

        {movements.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', fontSize: '0.86rem', textAlign: 'center', padding: '22px 0' }}>
            Nenhum aporte ou resgate lançado ainda. Use <strong>Novo Aporte</strong> ou lance despesas com a categoria <strong>Investimentos</strong>.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {movements.map((m) => {
              const dt = m.date ? m.date.split('-').reverse().join('/') : '--/--';
              const isAporte = m.kind === 'aporte';
              return (
                <div
                  key={m.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    padding: '10px 12px',
                    borderRadius: '12px',
                    background: 'var(--bg-primary)',
                    border: '1px solid var(--border-glass)'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <div style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '10px',
                      background: isAporte ? 'var(--color-primary-soft)' : 'var(--color-danger-glow)',
                      color: isAporte ? 'var(--color-primary)' : 'var(--color-danger)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0
                    }}>
                      {isAporte ? <ArrowUpRight size={16} /> : <ArrowDownLeft size={16} />}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-title)', wordBreak: 'break-word' }}>
                        {m.description}
                      </div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                        {dt} · {isAporte ? 'Aporte' : 'Resgate'} · {m.owner}
                      </div>
                    </div>
                  </div>
                  <strong style={{
                    color: isAporte ? 'var(--color-primary)' : 'var(--color-danger)',
                    fontSize: '0.92rem',
                    whiteSpace: 'nowrap'
                  }}>
                    {isAporte ? '+' : '-'} {formatBRL(m.value)}
                  </strong>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Modal: Novo Aporte ou Resgate */}
      {movementModal && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) setMovementModal(null);
          }}
        >
          <div className="modal-sheet" style={{ padding: '24px', maxWidth: '440px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '1.1rem', margin: 0 }}>
                {movementModal === 'aporte' ? 'Novo Aporte em Investimentos' : 'Registrar Resgate de Investimento'}
              </h3>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setMovementModal(null)}
                style={{ width: '32px', height: '32px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveMovement} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Descrição</label>
                <input
                  type="text"
                  className="form-control"
                  value={movDesc}
                  onChange={(e) => setMovDesc(e.target.value)}
                  placeholder={movementModal === 'aporte' ? 'Ex: CDB, Tesouro Selic, Reserva' : 'Ex: Resgate para viagem'}
                  required
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Valor (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="form-control"
                  value={movVal}
                  onChange={(e) => setMovVal(e.target.value)}
                  placeholder="0,00"
                  required
                  autoFocus
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Data</label>
                <input
                  type="date"
                  className="form-control"
                  value={movDate}
                  onChange={(e) => setMovDate(e.target.value)}
                  required
                />
              </div>

              <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                {movementModal === 'aporte'
                  ? 'Será salvo como lançamento na categoria Investimentos e somado ao seu patrimônio acumulado.'
                  : 'Será salvo como recebimento (Resgate Investimento) e abatido do patrimônio acumulado.'}
              </p>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setMovementModal(null)} style={{ width: 'auto' }}>
                  Cancelar
                </button>
                <button
                  type="submit"
                  className={movementModal === 'aporte' ? 'btn btn-primary' : 'btn btn-danger'}
                  disabled={submitting}
                  style={{ width: 'auto' }}
                >
                  {submitting ? 'Salvando...' : movementModal === 'aporte' ? 'Confirmar Aporte' : 'Confirmar Resgate'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
