import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  getInvestmentsData,
  getReserveSettings,
  saveReserveSettings,
  addExpenses
} from '../services/api';
import type { InvestmentMovement, ReserveSettings, RecurringReserveRule } from '../services/api';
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
  X,
  SlidersHorizontal,
  Target,
  ShieldCheck,
  CalendarClock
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
  selectedMonth: string;
}

const formatBRL = (v: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);

const formatMonthLabel = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  const d = new Date(y, m - 1, 1);
  const name = d.toLocaleDateString('pt-BR', { month: 'long' });
  return `${name.charAt(0).toUpperCase() + name.slice(1)} ${String(y).slice(-2)}`;
};

const normalizeText = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/**
 * Calcula juros compostos com aportes mensais regulares.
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

export const InvestmentsPanel: React.FC<InvestmentsPanelProps> = ({ currentUser, selectedMonth }) => {
  const [subTab, setSubTab] = useState<'reserve' | 'projection'>('reserve');
  const [loading, setLoading] = useState(true);
  const [movements, setMovements] = useState<InvestmentMovement[]>([]);
  const [recurringRules, setRecurringRules] = useState<RecurringReserveRule[]>([]);
  const [totalAportes, setTotalAportes] = useState(0);
  const [totalResgates, setTotalResgates] = useState(0);
  const [netAccumulated, setNetAccumulated] = useState(0);
  const [monthlyAverageRealized, setMonthlyAverageRealized] = useState(0);
  const [recurringMonthlyTarget, setRecurringMonthlyTarget] = useState(0);

  // Configurações da Reserva (sincronizadas com Supabase + fallback local)
  const [reserveSettings, setReserveSettings] = useState<ReserveSettings>({
    id: 'default',
    name: 'Reserva de Emergência',
    initial_balance: 0,
    target_goal: 0,
    annual_yield: 10
  });
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [cfgName, setCfgName] = useState('');
  const [cfgInitial, setCfgInitial] = useState('');
  const [cfgGoal, setCfgGoal] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  // Parâmetros da projeção
  const [horizonYears, setHorizonYears] = useState<1 | 5 | 10>(5);
  const [annualRate, setAnnualRate] = useState<number>(10);
  const [customMonthly, setCustomMonthly] = useState<number | null>(null);

  // Modal de Aporte ou Resgate rápido
  const [movementModal, setMovementModal] = useState<'aporte' | 'resgate' | null>(null);
  const [movDesc, setMovDesc] = useState('');
  const [movVal, setMovVal] = useState('');
  const [movShared, setMovShared] = useState(false);
  const [movOwner, setMovOwner] = useState<string>(currentUser);
  const [movDate, setMovDate] = useState(() => {
    const today = new Date().toISOString().split('T')[0];
    return today < '2027-01-01' ? '2027-01-05' : today;
  });
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState('');

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [invRes, cfgRes] = await Promise.all([
        getInvestmentsData(),
        getReserveSettings()
      ]);
      setMovements(invRes.movements);
      setRecurringRules(invRes.recurringRules);
      setTotalAportes(invRes.totalAportes);
      setTotalResgates(invRes.totalResgates);
      setNetAccumulated(invRes.netAccumulated);
      setMonthlyAverageRealized(invRes.monthlyAverageRealized);
      setRecurringMonthlyTarget(invRes.recurringMonthlyTarget);
      setReserveSettings(cfgRes.settings);
      setAnnualRate(cfgRes.settings.annual_yield);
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

  const currentTotalReserve = Math.max(0, reserveSettings.initial_balance + netAccumulated);

  // Verifica quais metas recorrentes (ex: Guardar) estão previstas ou já confirmadas no mês selecionado
  const monthLabel = formatMonthLabel(selectedMonth);
  const monthlyPlannedItems = useMemo(() => {
    const monthAportes = movements.filter(
      (m) => m.kind === 'aporte' && m.date.startsWith(selectedMonth)
    );
    return recurringRules.map((rule) => {
      const ruleKey = normalizeText(rule.description);
      const matched = monthAportes.find((m) => {
        const movKey = normalizeText(m.description);
        return movKey.includes(ruleKey) || ruleKey.includes(movKey);
      });
      return {
        rule,
        confirmed: Boolean(matched),
        confirmedValue: matched ? matched.value : 0
      };
    });
  }, [recurringRules, movements, selectedMonth]);

  const pendingPlannedTotal = useMemo(
    () =>
      monthlyPlannedItems
        .filter((item) => !item.confirmed)
        .reduce((acc, item) => acc + item.rule.estimated_value, 0),
    [monthlyPlannedItems]
  );

  const projectedReserveWithPlanned = currentTotalReserve + pendingPlannedTotal;

  const baseMonthlyRate = monthlyAverageRealized > 0
    ? monthlyAverageRealized
    : (recurringMonthlyTarget > 0 ? recurringMonthlyTarget : 2000);
  const effectiveMonthly = customMonthly !== null ? customMonthly : baseMonthlyRate;

  const goalProgressPct = reserveSettings.target_goal > 0
    ? Math.min(100, (currentTotalReserve / reserveSettings.target_goal) * 100)
    : 0;
  const remainingToGoal = Math.max(0, reserveSettings.target_goal - currentTotalReserve);
  const monthsToGoal = remainingToGoal > 0 && effectiveMonthly > 0
    ? Math.ceil(remainingToGoal / effectiveMonthly)
    : 0;

  const proj1y = useMemo(
    () => simulateCompound(currentTotalReserve, effectiveMonthly, annualRate, 12),
    [currentTotalReserve, effectiveMonthly, annualRate]
  );
  const proj5y = useMemo(
    () => simulateCompound(currentTotalReserve, effectiveMonthly, annualRate, 60),
    [currentTotalReserve, effectiveMonthly, annualRate]
  );
  const proj10y = useMemo(
    () => simulateCompound(currentTotalReserve, effectiveMonthly, annualRate, 120),
    [currentTotalReserve, effectiveMonthly, annualRate]
  );

  const chartData = useMemo(() => {
    const points: { label: string; total: number; aportado: number }[] = [];
    if (horizonYears === 1) {
      for (let m = 0; m <= 12; m++) {
        const sim = simulateCompound(currentTotalReserve, effectiveMonthly, annualRate, m);
        points.push({
          label: m === 0 ? 'Hoje' : `Mês ${m}`,
          total: parseFloat(sim.total.toFixed(2)),
          aportado: parseFloat(sim.contributed.toFixed(2))
        });
      }
    } else {
      for (let y = 0; y <= horizonYears; y++) {
        const sim = simulateCompound(currentTotalReserve, effectiveMonthly, annualRate, y * 12);
        points.push({
          label: y === 0 ? 'Hoje' : `${y} ano${y > 1 ? 's' : ''}`,
          total: parseFloat(sim.total.toFixed(2)),
          aportado: parseFloat(sim.contributed.toFixed(2))
        });
      }
    }
    return points;
  }, [currentTotalReserve, effectiveMonthly, annualRate, horizonYears]);

  const openSettingsModal = () => {
    setCfgName(reserveSettings.name);
    setCfgInitial(reserveSettings.initial_balance > 0 ? String(reserveSettings.initial_balance) : '');
    setCfgGoal(reserveSettings.target_goal > 0 ? String(reserveSettings.target_goal) : '');
    setSettingsModalOpen(true);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await saveReserveSettings({
        name: cfgName.trim() || 'Reserva de Emergência',
        initial_balance: Math.max(0, parseFloat(cfgInitial) || 0),
        target_goal: Math.max(0, parseFloat(cfgGoal) || 0),
        annual_yield: annualRate
      });
      setReserveSettings(res.settings);
      setSettingsModalOpen(false);
      setToast(res.syncedToCloud ? 'Reserva salva na nuvem!' : 'Reserva atualizada!');
      setTimeout(() => setToast(''), 2600);
    } finally {
      setSavingSettings(false);
    }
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
        const targetOwner = movOwner === 'Wesley' || movOwner === 'Luana' ? movOwner : currentUser;
        await addExpenses('', '', `Despesas [${targetOwner}]`, [[
          id,
          movDate,
          movDesc.trim() || 'Aporte na Reserva',
          valNum,
          'Investimentos',
          movShared,
          '',
          'Pix'
        ]]);
        setToast('Valor guardado na Reserva!');
      } else {
        const id = `rec_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        await addExpenses('', '', `Recebimentos [${currentUser}]`, [[
          id,
          movDate,
          movDesc.trim() || 'Resgate da Reserva',
          valNum,
          'Resgate Investimento'
        ]]);
        setToast('Resgate registrado e abatido da Reserva!');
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

  if (loading && movements.length === 0 && reserveSettings.initial_balance === 0) {
    return <LoadingState message="Carregando reserva e projeções..." />;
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

      {/* Seletor de visualização: Minha Reserva | Projeção 1/5/10 anos */}
      <div style={{
        display: 'flex',
        backgroundColor: 'var(--bg-tertiary)',
        borderRadius: '14px',
        padding: '4px',
        border: '1px solid var(--border-glass)'
      }}>
        <button
          type="button"
          onClick={() => setSubTab('reserve')}
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '7px',
            padding: '10px 12px',
            borderRadius: '10px',
            border: 'none',
            backgroundColor: subTab === 'reserve' ? 'var(--color-primary)' : 'transparent',
            color: subTab === 'reserve' ? 'var(--text-on-primary)' : 'var(--text-muted)',
            fontWeight: 700,
            fontSize: '0.88rem',
            cursor: 'pointer',
            transition: 'all 0.15s ease'
          }}
        >
          <ShieldCheck size={16} />
          Minha Reserva
        </button>
        <button
          type="button"
          onClick={() => setSubTab('projection')}
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '7px',
            padding: '10px 12px',
            borderRadius: '10px',
            border: 'none',
            backgroundColor: subTab === 'projection' ? 'var(--color-primary)' : 'transparent',
            color: subTab === 'projection' ? 'var(--text-on-primary)' : 'var(--text-muted)',
            fontWeight: 700,
            fontSize: '0.88rem',
            cursor: 'pointer',
            transition: 'all 0.15s ease'
          }}
        >
          <TrendingUp size={16} />
          Projeção 1/5/10 anos
        </button>
      </div>

      {/* Hero Card — Saldo Atual da Reserva */}
      <div className="glass-card" style={{
        background: 'linear-gradient(155deg, var(--bg-secondary) 0%, var(--color-primary-soft) 100%)',
        borderColor: 'var(--border-glass)',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '0.75rem',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.07em',
              color: 'var(--color-primary)',
              marginBottom: '6px'
            }}>
              <PiggyBank size={15} />
              {reserveSettings.name}
            </div>
            <div style={{
              fontSize: 'clamp(1.85rem, 5vw, 2.5rem)',
              fontWeight: 800,
              letterSpacing: '-0.03em',
              color: 'var(--text-title)',
              lineHeight: 1.05,
              fontVariantNumeric: 'tabular-nums'
            }}>
              {formatBRL(currentTotalReserve)}
            </div>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '6px' }}>
              Saldo anterior {formatBRL(reserveSettings.initial_balance)} · +{formatBRL(totalAportes)} guardados · -{formatBRL(totalResgates)} resgates
            </div>
            {pendingPlannedTotal > 0 && (
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                marginTop: '10px',
                padding: '6px 12px',
                borderRadius: '999px',
                backgroundColor: 'var(--color-warning-soft)',
                color: 'var(--color-warning)',
                fontSize: '0.8rem',
                fontWeight: 700,
                flexWrap: 'wrap'
              }}>
                <CalendarClock size={14} />
                <span>
                  + {formatBRL(pendingPlannedTotal)} previsto em {monthLabel} → Saldo previsto: {formatBRL(projectedReserveWithPlanned)}
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={openSettingsModal}
            style={{ padding: '8px 14px', fontSize: '0.82rem', borderRadius: '10px' }}
          >
            <SlidersHorizontal size={14} />
            Configurar saldo e meta
          </button>
        </div>

        {/* Alerta amigável se ainda não informou o saldo que já possui */}
        {reserveSettings.initial_balance === 0 && (
          <button
            type="button"
            onClick={openSettingsModal}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              padding: '12px 14px',
              borderRadius: '12px',
              border: '1px dashed var(--color-primary)',
              backgroundColor: 'var(--bg-secondary)',
              color: 'var(--text-main)',
              textAlign: 'left',
              cursor: 'pointer'
            }}
          >
            <span style={{ fontSize: '0.83rem' }}>
              Já tem um saldo guardado na reserva? <strong style={{ color: 'var(--color-primary)' }}>Toque aqui para informar o valor atual</strong> e continuar acumulando.
            </span>
            <Plus size={16} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
          </button>
        )}

        {/* Barra de Progresso da Meta da Reserva */}
        {reserveSettings.target_goal > 0 && (
          <div style={{
            padding: '12px 14px',
            borderRadius: '12px',
            backgroundColor: 'var(--bg-secondary)',
            border: '1px solid var(--border-glass)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem', marginBottom: '8px', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 700, color: 'var(--text-title)' }}>
                <Target size={14} style={{ color: 'var(--color-primary)' }} />
                Meta: {formatBRL(reserveSettings.target_goal)}
              </span>
              <span style={{ fontWeight: 700, color: 'var(--color-primary)' }}>
                {goalProgressPct.toFixed(1)}% atingido
              </span>
            </div>
            <div style={{
              height: '8px',
              borderRadius: '999px',
              backgroundColor: 'var(--bg-tertiary)',
              overflow: 'hidden'
            }}>
              <div style={{
                height: '100%',
                width: `${goalProgressPct}%`,
                borderRadius: '999px',
                backgroundColor: 'var(--color-primary)',
                transition: 'width 0.3s ease'
              }} />
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '6px' }}>
              {remainingToGoal === 0
                ? 'Meta da reserva atingida! Vocês já bateram o objetivo.'
                : `Faltam ${formatBRL(remainingToGoal)}${monthsToGoal > 0 ? ` (~${monthsToGoal} ${monthsToGoal === 1 ? 'mês' : 'meses'} mantendo ${formatBRL(effectiveMonthly)}/mês)` : ''}`}
            </div>
          </div>
        )}

        {/* Botões de Ação Rápida */}
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setMovDesc('Aporte na Reserva');
              setMovVal('');
              setMovShared(false);
              setMovOwner(currentUser);
              setMovDate(`${selectedMonth}-05`);
              setMovementModal('aporte');
            }}
            style={{ flex: 1, minWidth: '150px', borderRadius: '12px', padding: '11px 16px' }}
          >
            <Plus size={16} />
            Guardar na Reserva
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setMovDesc('Resgate da Reserva');
              setMovVal('');
              setMovShared(false);
              setMovOwner(currentUser);
              setMovDate(`${selectedMonth}-05`);
              setMovementModal('resgate');
            }}
            style={{ flex: 1, minWidth: '150px', borderRadius: '12px', padding: '11px 16px', color: 'var(--color-danger)' }}
          >
            <Minus size={16} />
            Registrar Resgate
          </button>
        </div>
      </div>

      {/* ABA 1: MINHA RESERVA */}
      {subTab === 'reserve' && (
        <>
          {/* Aportes Previstos do Mês (vinculados às despesas recorrentes como "Guardar") */}
          {monthlyPlannedItems.length > 0 && (
            <div className="glass-card" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                  <CalendarClock size={16} style={{ color: 'var(--color-warning)' }} />
                  <h3 style={{ fontSize: '0.96rem', fontWeight: 700, color: 'var(--text-title)' }}>
                    Previsto para {monthLabel}
                  </h3>
                </div>
                <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                  Comprometido nas Contas Recorrentes
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {monthlyPlannedItems.map(({ rule, confirmed, confirmedValue }) => {
                  const dueDayStr = String(rule.due_day).padStart(2, '0');
                  return (
                    <div
                      key={rule.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        padding: '12px 14px',
                        borderRadius: '12px',
                        backgroundColor: 'var(--bg-primary)',
                        border: `1px solid ${confirmed ? 'var(--color-primary)' : 'var(--border-glass)'}`,
                        flexWrap: 'wrap'
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-title)' }}>
                            {rule.description}
                          </span>
                          <span style={{
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            backgroundColor: confirmed ? 'var(--color-primary-soft)' : 'var(--color-warning-soft)',
                            color: confirmed ? 'var(--color-primary)' : 'var(--color-warning)'
                          }}>
                            {confirmed ? 'Confirmado no mês' : 'Previsto'}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                          Vence dia {rule.due_day} · {rule.owner}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginLeft: 'auto' }}>
                        <strong style={{
                          fontSize: '0.98rem',
                          fontWeight: 800,
                          color: confirmed ? 'var(--color-primary)' : 'var(--text-title)',
                          fontVariantNumeric: 'tabular-nums'
                        }}>
                          {formatBRL(confirmed ? confirmedValue : rule.estimated_value)}
                        </strong>

                        {!confirmed && (
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => {
                              setMovDesc(rule.description);
                              setMovVal(String(rule.estimated_value));
                              setMovDate(`${selectedMonth}-${dueDayStr}`);
                              setMovShared(rule.owner === 'Compartilhado');
                              setMovOwner(rule.owner === 'Compartilhado' ? currentUser : rule.owner);
                              setMovementModal('aporte');
                            }}
                            style={{ padding: '7px 14px', fontSize: '0.82rem', borderRadius: '10px' }}
                          >
                            Confirmar
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {/* Mini KPIs */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            gap: '12px'
          }}>
            <div className="glass-card" style={{ padding: '14px 16px' }}>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                Saldo inicial
              </div>
              <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-title)', marginTop: '4px', fontVariantNumeric: 'tabular-nums' }}>
                {formatBRL(reserveSettings.initial_balance)}
              </div>
            </div>
            <div className="glass-card" style={{ padding: '14px 16px' }}>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                Total guardado
              </div>
              <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--color-primary)', marginTop: '4px', fontVariantNumeric: 'tabular-nums' }}>
                + {formatBRL(totalAportes)}
              </div>
            </div>
            <div className="glass-card" style={{ padding: '14px 16px' }}>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                Média mensal atual
              </div>
              <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-title)', marginTop: '4px', fontVariantNumeric: 'tabular-nums' }}>
                {formatBRL(baseMonthlyRate)}/mês
              </div>
            </div>
          </div>

          {/* Histórico de Aportes e Resgates da Reserva */}
          <div className="glass-card" style={{ padding: '18px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-title)' }}>
                Extrato da Reserva
              </h3>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                {movements.length} {movements.length === 1 ? 'movimentação' : 'movimentações'}
              </span>
            </div>

            {movements.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '28px 12px', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                Nenhum depósito ou resgate registrado ainda. Use <strong>Guardar na Reserva</strong> acima ou confirme sua conta recorrente <em>Guardar</em>.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {movements.map((m) => {
                  const isAporte = m.kind === 'aporte';
                  const parts = m.date.split('-');
                  const brDate = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : m.date;
                  return (
                    <div
                      key={m.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        padding: '11px 12px',
                        borderRadius: '12px',
                        backgroundColor: 'var(--bg-primary)',
                        border: '1px solid var(--border-glass)'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                        <div style={{
                          width: '34px',
                          height: '34px',
                          borderRadius: '10px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          backgroundColor: isAporte ? 'var(--color-primary-soft)' : 'var(--color-danger-glow)',
                          color: isAporte ? 'var(--color-primary)' : 'var(--color-danger)'
                        }}>
                          {isAporte ? <ArrowUpRight size={17} /> : <ArrowDownLeft size={17} />}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{
                            fontWeight: 600,
                            fontSize: '0.9rem',
                            color: 'var(--text-title)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                          }}>
                            {m.description}
                          </div>
                          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                            {brDate} · {m.owner} · {isAporte ? 'Depósito' : 'Resgate'}
                          </div>
                        </div>
                      </div>
                      <div style={{
                        fontWeight: 800,
                        fontSize: '0.95rem',
                        color: isAporte ? 'var(--color-primary)' : 'var(--color-danger)',
                        whiteSpace: 'nowrap',
                        fontVariantNumeric: 'tabular-nums'
                      }}>
                        {isAporte ? '+' : '-'} {formatBRL(m.value)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {/* ABA 2: PROJEÇÃO 1 / 5 / 10 ANOS */}
      {subTab === 'projection' && (
        <>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '12px'
          }}>
            {([
              { years: 1 as const, label: 'Próximo ano (1 ano)', data: proj1y },
              { years: 5 as const, label: 'Em 5 anos', data: proj5y },
              { years: 10 as const, label: 'Em 10 anos', data: proj10y }
            ]).map((item) => {
              const active = horizonYears === item.years;
              return (
                <button
                  key={item.years}
                  type="button"
                  onClick={() => setHorizonYears(item.years)}
                  className="glass-card"
                  style={{
                    textAlign: 'left',
                    cursor: 'pointer',
                    padding: '16px 18px',
                    borderColor: active ? 'var(--color-primary)' : 'var(--border-glass)',
                    background: active ? 'var(--color-primary-soft)' : 'var(--bg-secondary)',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <span style={{ fontSize: '0.76rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: active ? 'var(--color-primary)' : 'var(--text-muted)' }}>
                      {item.label}
                    </span>
                    <TrendingUp size={15} style={{ color: active ? 'var(--color-primary)' : 'var(--text-muted)' }} />
                  </div>
                  <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-title)', letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums' }}>
                    {formatBRL(item.data.total)}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '6px' }}>
                    Aportado: {formatBRL(item.data.contributed)}
                    {item.data.earnings > 0 && (
                      <span style={{ color: 'var(--color-primary)', fontWeight: 600 }}>
                        {' '}· +{formatBRL(item.data.earnings)} rend.
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-title)', display: 'flex', alignItems: 'center', gap: '7px' }}>
                  <Sparkles size={17} style={{ color: 'var(--color-primary)' }} />
                  Evolução projetada ({horizonYears === 1 ? '12 meses' : `${horizonYears} anos`})
                </h3>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                  Partindo dos {formatBRL(currentTotalReserve)} da reserva + {formatBRL(effectiveMonthly)}/mês
                  {customMonthly === null && (
                    monthlyAverageRealized > 0
                      ? ' (média mensal realizada)'
                      : recurringMonthlyTarget > 0
                        ? ' (meta recorrente "Guardar")'
                        : ' (simulação inicial)'
                  )}
                </p>
              </div>

              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {[0, 8, 10, 12].map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setAnnualRate(rate)}
                    style={{
                      padding: '6px 11px',
                      borderRadius: '999px',
                      border: `1px solid ${annualRate === rate ? 'var(--color-primary)' : 'var(--border-glass)'}`,
                      background: annualRate === rate ? 'var(--color-primary-soft)' : 'var(--bg-tertiary)',
                      color: annualRate === rate ? 'var(--color-primary)' : 'var(--text-muted)',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    {rate === 0 ? 'Sem juros' : `${rate}% a.a.`}
                  </button>
                ))}
              </div>
            </div>

            <div style={{
              backgroundColor: 'var(--bg-primary)',
              border: '1px solid var(--border-glass)',
              borderRadius: '12px',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.84rem' }}>
                <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>Aporte mensal simulado</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <strong style={{ color: 'var(--color-primary)', fontSize: '0.95rem' }}>{formatBRL(effectiveMonthly)}/mês</strong>
                  {customMonthly !== null && (
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => setCustomMonthly(null)}
                      style={{ padding: '2px 8px', fontSize: '0.74rem', borderRadius: '6px', cursor: 'pointer' }}
                    >
                      Usar média atual
                    </button>
                  )}
                </div>
              </div>
              <input
                type="range"
                min="200"
                max={Math.max(10000, Math.ceil(baseMonthlyRate * 3 / 500) * 500)}
                step="100"
                value={effectiveMonthly}
                onChange={(e) => setCustomMonthly(Number(e.target.value))}
                style={{ width: '100%', accentColor: 'var(--color-primary)', cursor: 'pointer' }}
              />
            </div>

            <div style={{ width: '100%', height: '260px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="invTotalGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-glass)" vertical={false} />
                  <XAxis dataKey="label" stroke="var(--text-muted)" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis
                    stroke="var(--text-muted)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v: number) => v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)}
                  />
                  <Tooltip
                    formatter={(val: unknown, name: unknown) => [
                      formatBRL(Number(val) || 0),
                      name === 'total' ? 'Total com rendimento' : 'Total aportado'
                    ]}
                    contentStyle={{
                      backgroundColor: 'var(--bg-secondary)',
                      border: '1px solid var(--border-glass)',
                      borderRadius: '10px',
                      fontSize: '0.84rem'
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="total"
                    stroke="#10B981"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#invTotalGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="aportado"
                    stroke="#64748B"
                    strokeWidth={1.8}
                    strokeDasharray="4 4"
                    fill="transparent"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}

      {/* Modal Configurar Saldo Inicial e Meta da Reserva */}
      {settingsModalOpen && (
        <div
          className="modal-backdrop"
          onClick={() => setSettingsModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1500,
            padding: '16px'
          }}
        >
          <div
            className="glass-card"
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: '440px', padding: '24px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-title)' }}>
                Configurar Reserva
              </h3>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setSettingsModalOpen(false)}
                style={{ width: '32px', height: '32px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveSettings} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="form-group">
                <label className="form-label" htmlFor="cfg-name">Nome / Onde está guardado</label>
                <input
                  id="cfg-name"
                  type="text"
                  className="form-control"
                  value={cfgName}
                  onChange={(e) => setCfgName(e.target.value)}
                  placeholder="Ex: Reserva de Emergência · Caixinha"
                />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="cfg-initial">Saldo que já temos guardado (R$)</label>
                <input
                  id="cfg-initial"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  className="form-control"
                  value={cfgInitial}
                  onChange={(e) => setCfgInitial(e.target.value)}
                  placeholder="0,00"
                />
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                  Novos aportes e resgates serão somados ou descontados automaticamente deste saldo.
                </span>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="cfg-goal">Meta da Reserva (R$) — opcional</label>
                <input
                  id="cfg-goal"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  className="form-control"
                  value={cfgGoal}
                  onChange={(e) => setCfgGoal(e.target.value)}
                  placeholder="Ex: 50000"
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                disabled={savingSettings}
                style={{ width: '100%', padding: '12px', borderRadius: '12px', marginTop: '4px' }}
              >
                {savingSettings ? 'Salvando...' : 'Salvar configurações'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Aporte / Resgate Rápido */}
      {movementModal && (
        <div
          className="modal-backdrop"
          onClick={() => setMovementModal(null)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1500,
            padding: '16px'
          }}
        >
          <div
            className="glass-card"
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: '420px', padding: '24px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-title)' }}>
                {movementModal === 'aporte' ? 'Guardar na Reserva' : 'Resgatar da Reserva'}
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
              <div className="form-group">
                <label className="form-label" htmlFor="inv-desc">Descrição</label>
                <input
                  id="inv-desc"
                  type="text"
                  className="form-control"
                  value={movDesc}
                  onChange={(e) => setMovDesc(e.target.value)}
                  placeholder={movementModal === 'aporte' ? 'Ex: Aporte mensal, Caixinha CDI' : 'Ex: Resgate para viagem/imprevisto'}
                />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="inv-val">Valor (R$)</label>
                <input
                  id="inv-val"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0.01"
                  className="form-control"
                  value={movVal}
                  onChange={(e) => setMovVal(e.target.value)}
                  placeholder="0,00"
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="inv-date">Data</label>
                <input
                  id="inv-date"
                  type="date"
                  className="form-control"
                  value={movDate}
                  onChange={(e) => setMovDate(e.target.value)}
                  required
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting}
                style={{
                  width: '100%',
                  padding: '12px',
                  borderRadius: '12px',
                  marginTop: '4px',
                  backgroundColor: movementModal === 'resgate' ? 'var(--color-danger)' : undefined
                }}
              >
                {submitting
                  ? 'Salvando...'
                  : movementModal === 'aporte'
                    ? 'Confirmar depósito'
                    : 'Confirmar resgate'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
