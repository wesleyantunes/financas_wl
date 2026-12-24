import { useState, useEffect, useRef } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './services/supabase';
import { clearApiCache } from './services/api';
import { AuthScreen } from './components/AuthScreen';
import { ExpenseForm } from './components/ExpenseForm';
import { RecurringPanel } from './components/RecurringPanel';
import { Dashboard } from './components/Dashboard';
import { HistoryPanel } from './components/HistoryPanel';
import { CardInvoicePanel } from './components/CardInvoicePanel';
import { BudgetPanel } from './components/BudgetPanel';
import { SettlementPanel } from './components/SettlementPanel';
import { ForecastPanel } from './components/ForecastPanel';
import { ComparisonPanel } from './components/ComparisonPanel';
import { ImportPanel } from './components/ImportPanel';
import { CategoriesPanel } from './components/CategoriesPanel';
import { InvestmentsPanel } from './components/InvestmentsPanel';
import { ReceiptScannerPanel } from './components/ReceiptScannerPanel';
import {
  Wallet,
  LogOut,
  Plus,
  Home,
  CalendarClock,
  ReceiptText,
  CreditCard,
  Target,
  Scale,
  TrendingUp,
  BarChart2,
  Upload,
  Tags,
  PiggyBank,
  QrCode,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  X,
  Sun,
  Moon
} from 'lucide-react';

export type AppTab =
  | 'dashboard'
  | 'recurring'
  | 'cards'
  | 'history'
  | 'scanner'
  | 'investments'
  | 'categories'
  | 'forecast'
  | 'comparison'
  | 'settlement'
  | 'budget'
  | 'import';

const TAB_TITLES: Record<AppTab, string> = {
  dashboard: 'Início',
  recurring: 'Contas',
  cards: 'Carteira',
  history: 'Extrato',
  scanner: 'Cupom NFC-e',
  investments: 'Reserva',
  categories: 'Categorias',
  forecast: 'Previsão',
  comparison: 'Comparar',
  settlement: 'Acerto',
  budget: 'Orçamento',
  import: 'Importar'
};

const MONTHLY_TABS = new Set<AppTab>(['dashboard', 'recurring', 'cards', 'history', 'investments', 'scanner']);
const MIN_MONTH = '2027-01';

const clampMinMonth = (ym: string) => (ym < MIN_MONTH ? MIN_MONTH : ym);

const formatMonthShort = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1, 1);
  const monthName = d.toLocaleDateString('pt-BR', { month: 'long' });
  const capitalized = monthName.charAt(0).toUpperCase() + monthName.slice(1);
  return `${capitalized} ${String(y).slice(-2)}`;
};

function App() {
  const [rawSession, setRawSession] = useState<Session | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [authError, setAuthError] = useState('');
  const verifiedEmailRef = useRef<string | null>(null);
  const [currentUser, setCurrentUser] = useState<'Wesley' | 'Luana'>(() => {
    const savedUser = localStorage.getItem('finance_active_user');
    return savedUser === 'Wesley' || savedUser === 'Luana' ? savedUser : 'Wesley';
  });
  const [activeTab, setActiveTab] = useState<AppTab>('dashboard');
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const saved = sessionStorage.getItem('finance_selected_month');
    if (saved && /^\d{4}-\d{2}$/.test(saved)) return clampMinMonth(saved);
    const now = new Date();
    const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return clampMinMonth(current);
  });
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [showMoreSheet, setShowMoreSheet] = useState(false);
  const [showExtraSidebar, setShowExtraSidebar] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [historyTagFilter, setHistoryTagFilter] = useState('');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('finance_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('finance_theme', theme);
  }, [theme]);

  const toggleTheme = () => setTheme((t) => (t === 'light' ? 'dark' : 'light'));

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session: initialSession } }) => {
      setRawSession(initialSession);
      if (!initialSession) {
        setLoadingSession(false);
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!nextSession) {
        verifiedEmailRef.current = null;
        setRawSession(null);
        setSession(null);
        clearApiCache();
        setLoadingSession(false);
        return;
      }

      const nextEmail = nextSession.user?.email?.trim().toLowerCase() || '';
      // Se o mesmo email já foi validado nesta sessão, apenas atualiza o token silenciosamente
      // sem desmontar a tela nem limpar formulários ao voltar para o navegador no celular.
      if (verifiedEmailRef.current && verifiedEmailRef.current === nextEmail) {
        setSession(nextSession);
        setLoadingSession(false);
        return;
      }

      setRawSession(nextSession);
    });

    return () => subscription.unsubscribe();
  }, []);

  // Valida se o email autenticado está na tabela public.allowed_users
  useEffect(() => {
    if (!rawSession) return;
    const userEmail = rawSession.user?.email?.trim().toLowerCase();
    if (userEmail && verifiedEmailRef.current === userEmail) {
      return;
    }

    let active = true;

    const verifyEmailAccess = async () => {
      setLoadingSession(true);

      if (!userEmail) {
        await supabase.auth.signOut();
        if (active) {
          verifiedEmailRef.current = null;
          setSession(null);
          setAuthError('Não foi possível identificar o email da conta Google.');
          setLoadingSession(false);
        }
        return;
      }

      try {
        const { data, error } = await supabase
          .from('allowed_users')
          .select('email, name')
          .ilike('email', userEmail)
          .maybeSingle();

        if (!active) return;

        if (error || !data) {
          verifiedEmailRef.current = null;
          await supabase.auth.signOut();
          clearApiCache();
          setSession(null);
          setAuthError(`Acesso não autorizado para "${userEmail}". Apenas emails cadastrados podem entrar.`);
        } else {
          verifiedEmailRef.current = userEmail;
          setAuthError('');
          setSession(rawSession);
          if (data.name === 'Wesley' || data.name === 'Luana') {
            setCurrentUser(data.name);
            localStorage.setItem('finance_active_user', data.name);
          }
        }
      } catch {
        if (!active) return;
        verifiedEmailRef.current = null;
        await supabase.auth.signOut();
        clearApiCache();
        setSession(null);
        setAuthError('Erro ao verificar permissão de acesso. Tente novamente.');
      } finally {
        if (active) {
          setLoadingSession(false);
        }
      }
    };

    verifyEmailAccess();

    return () => {
      active = false;
    };
  }, [rawSession]);

  const handleMonthChange = (newMonth: string) => {
    const clamped = clampMinMonth(newMonth);
    setSelectedMonth(clamped);
    sessionStorage.setItem('finance_selected_month', clamped);
  };

  const handleStepMonth = (delta: number) => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    const next = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (next < MIN_MONTH) return;
    handleMonthChange(next);
  };

  const isAtMinMonth = selectedMonth <= MIN_MONTH;

  const handleNavigate = (tab: AppTab) => {
    if (tab !== 'history') {
      setHistoryTagFilter('');
    }
    setActiveTab(tab);
  };

  const handleOpenHistoryByCategory = (category: string) => {
    setHistoryTagFilter(category);
    setActiveTab('history');
  };

  const handleLogout = async () => {
    verifiedEmailRef.current = null;
    setAuthError('');
    clearApiCache();
    await supabase.auth.signOut();
    setRawSession(null);
    setSession(null);
  };

  const handleUserToggle = (user: 'Wesley' | 'Luana') => {
    setCurrentUser(user);
    localStorage.setItem('finance_active_user', user);
  };

  const handleQuickSaved = () => {
    setRefreshKey((k) => k + 1);
    setTimeout(() => {
      setShowQuickAdd(false);
    }, 600);
  };

  if (loadingSession) {
    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100vh',
        gap: '14px',
        background: 'var(--bg-primary)'
      }}>
        <div className="logo-badge" style={{ width: '48px', height: '48px', borderRadius: '14px' }}>
          <Wallet size={24} />
        </div>
        <span style={{ fontSize: '0.92rem', color: 'var(--text-muted)', fontWeight: 500 }}>
          Carregando finanças...
        </span>
      </div>
    );
  }

  if (!session) {
    return <AuthScreen externalError={authError} />;
  }

  const primaryNav: { id: AppTab; label: string; icon: React.ReactNode }[] = [
    { id: 'dashboard', label: 'Início', icon: <Home size={19} /> },
    { id: 'recurring', label: 'Contas', icon: <CalendarClock size={19} /> },
    { id: 'cards', label: 'Carteira', icon: <CreditCard size={19} /> },
    { id: 'history', label: 'Extrato', icon: <ReceiptText size={19} /> }
  ];

  const extraNav: { id: AppTab; label: string; desc: string; icon: React.ReactNode }[] = [
    { id: 'scanner', label: 'Cupom NFC-e', desc: 'Escanear QR Code e itens', icon: <QrCode size={18} /> },
    { id: 'investments', label: 'Reserva', desc: 'Saldo, meta e projeção 1/5/10 anos', icon: <PiggyBank size={18} /> },
    { id: 'categories', label: 'Categorias', desc: 'Cadastrar e inativar tags', icon: <Tags size={18} /> },
    { id: 'forecast', label: 'Previsão', desc: 'Saldo projetado 30/60/90d', icon: <TrendingUp size={18} /> },
    { id: 'comparison', label: 'Comparar', desc: 'Evolução entre meses', icon: <BarChart2 size={18} /> },
    { id: 'settlement', label: 'Acerto', desc: 'Divisão entre o casal', icon: <Scale size={18} /> },
    { id: 'budget', label: 'Orçamento', desc: 'Limites por categoria', icon: <Target size={18} /> },
    { id: 'import', label: 'Importar', desc: 'Fatura PDF ou CSV', icon: <Upload size={18} /> }
  ];

  const isExtraActive = extraNav.some((item) => item.id === activeTab);

  return (
    <div className="app-shell">
      {/* Desktop Sidebar */}
      <aside className="desktop-sidebar">
        <div style={{ padding: '4px 8px 20px' }}>
          <div className="logo-text">
            <div className="logo-badge" style={{ fontWeight: 900, fontSize: '0.82rem', letterSpacing: '-0.04em' }}>
              WL
            </div>
            <span>Finanças <span style={{ color: 'var(--color-primary)' }}>DUO</span></span>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={() => setShowQuickAdd(true)}
          style={{ marginBottom: '18px', padding: '11px 16px', borderRadius: '12px' }}
        >
          <Plus size={18} />
          Novo lançamento
        </button>

        <nav style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: 1 }}>
          <span className="sidebar-section-label" style={{ paddingTop: '4px' }}>Principal</span>
          {primaryNav.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`sidebar-nav-item ${activeTab === item.id ? 'active' : ''}`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}

          <button
            type="button"
            onClick={() => setShowExtraSidebar(!showExtraSidebar)}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              padding: '18px 12px 6px',
              color: '#94A3B8',
              fontSize: '0.72rem',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.06em'
            }}
          >
            <span>Mais ferramentas</span>
            <ChevronDown
              size={14}
              style={{
                transform: showExtraSidebar || isExtraActive ? 'rotate(180deg)' : 'rotate(0deg)',
                transition: 'transform 0.2s ease'
              }}
            />
          </button>

          {(showExtraSidebar || isExtraActive) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              {extraNav.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`sidebar-nav-item ${activeTab === item.id ? 'active' : ''}`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          )}
        </nav>

        {/* Sidebar Footer */}
        <div style={{
          borderTop: '1px solid var(--border-glass)',
          paddingTop: '14px',
          marginTop: '12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px'
        }}>
          <div style={{ padding: '0 8px' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {session.user?.email}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="sidebar-nav-item"
            style={{ color: 'var(--text-muted)' }}
          >
            <LogOut size={17} />
            <span>Sair da conta</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="app-main-column">
        {/* Top Bar (DUO Mobile-First) */}
        <header className="app-topbar">
          <div className="topbar-row-main">
            {/* Left: Brand eyebrow + Page Title */}
            <div style={{ minWidth: 0 }}>
              <div className="mobile-only" style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-muted)', lineHeight: 1.1 }}>
                Finanças <span style={{ color: 'var(--color-primary)', fontWeight: 800, marginLeft: '3px' }}>DUO</span>
              </div>
              <h1 style={{
                fontSize: '1.2rem',
                fontWeight: 800,
                color: 'var(--text-title)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                lineHeight: 1.2
              }}>
                {TAB_TITLES[activeTab]}
              </h1>
            </div>

            {/* Right controls */}
            <div className="topbar-controls">
              {/* Month Switcher (grande e tátil: Janeiro 27) */}
              {MONTHLY_TABS.has(activeTab) && (
                <div style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  background: 'var(--bg-tertiary)',
                  border: '1px solid var(--border-glass)',
                  borderRadius: '14px',
                  padding: '4px',
                  gap: '2px'
                }}>
                  <button
                    type="button"
                    onClick={() => handleStepMonth(-1)}
                    disabled={isAtMinMonth}
                    aria-label="Mês anterior"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--text-main)',
                      width: '30px',
                      height: '30px',
                      borderRadius: '10px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: isAtMinMonth ? 'not-allowed' : 'pointer',
                      opacity: isAtMinMonth ? 0.3 : 1
                    }}
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <span style={{
                    fontSize: '0.88rem',
                    fontWeight: 700,
                    color: 'var(--text-title)',
                    minWidth: '94px',
                    textAlign: 'center',
                    userSelect: 'none'
                  }}>
                    {formatMonthShort(selectedMonth)}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleStepMonth(1)}
                    aria-label="Próximo mês"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--text-main)',
                      width: '30px',
                      height: '30px',
                      borderRadius: '10px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer'
                    }}
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              )}

              {/* Desktop Theme Toggle */}
              <button
                type="button"
                className="desktop-only"
                onClick={toggleTheme}
                aria-label={theme === 'light' ? 'Ativar tema escuro' : 'Ativar tema claro'}
                title={theme === 'light' ? 'Tema escuro' : 'Tema claro'}
                style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '12px',
                  border: '1px solid var(--border-glass)',
                  background: 'var(--bg-secondary)',
                  color: 'var(--text-main)',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
              </button>

              {/* Profile Avatar Button (abre Bottom Sheet de Perfil, Tema e Ferramentas) */}
              <button
                type="button"
                onClick={() => setShowMoreSheet(true)}
                aria-label="Perfil, Tema e Ferramentas"
                title={`Perfil ativo: ${currentUser} (clique para opções)`}
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '14px',
                  border: `1.5px solid var(--color-primary)`,
                  background: 'var(--color-primary-soft)',
                  color: 'var(--color-primary)',
                  fontWeight: 800,
                  fontSize: '0.92rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                {currentUser[0]}
              </button>
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main className="container animate-fade-in" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          {activeTab === 'dashboard' && (
            <Dashboard
              key={`dashboard-${refreshKey}`}
              url=""
              token=""
              selectedMonth={selectedMonth}
              onMonthChange={handleMonthChange}
              onNavigate={handleNavigate}
              onSelectCategory={handleOpenHistoryByCategory}
              onOpenQuickAdd={() => setShowQuickAdd(true)}
            />
          )}

          {activeTab === 'recurring' && (
            <RecurringPanel
              key={`recurring-${refreshKey}`}
              url=""
              token=""
              currentUser={currentUser}
              selectedMonth={selectedMonth}
              onMonthChange={handleMonthChange}
            />
          )}

          {activeTab === 'cards' && (
            <CardInvoicePanel
              key={`cards-${refreshKey}`}
              url=""
              token=""
              currentUser={currentUser}
              selectedMonth={selectedMonth}
              onMonthChange={handleMonthChange}
            />
          )}

          {activeTab === 'history' && (
            <HistoryPanel
              key={`history-${refreshKey}`}
              url=""
              token=""
              currentUser={currentUser}
              selectedMonth={selectedMonth}
              onMonthChange={handleMonthChange}
              initialTagFilter={historyTagFilter}
              onClearTagFilter={() => setHistoryTagFilter('')}
            />
          )}

          {activeTab === 'scanner' && (
            <ReceiptScannerPanel
              key={`scanner-${refreshKey}`}
              currentUser={currentUser}
              selectedMonth={selectedMonth}
              onSaved={() => setRefreshKey((k) => k + 1)}
            />
          )}

          {activeTab === 'investments' && (
            <InvestmentsPanel
              key={`investments-${refreshKey}`}
              currentUser={currentUser}
              selectedMonth={selectedMonth}
            />
          )}
          {activeTab === 'categories' && <CategoriesPanel key={`categories-${refreshKey}`} />}
          {activeTab === 'forecast' && <ForecastPanel key={`forecast-${refreshKey}`} url="" token="" />}
          {activeTab === 'comparison' && <ComparisonPanel key={`comparison-${refreshKey}`} url="" token="" />}
          {activeTab === 'settlement' && <SettlementPanel key={`settlement-${refreshKey}`} url="" token="" />}
          {activeTab === 'budget' && <BudgetPanel key={`budget-${refreshKey}`} url="" token="" />}
          {activeTab === 'import' && <ImportPanel key={`import-${refreshKey}`} url="" token="" />}
        </main>
      </div>

      {/* Mobile Bottom Navigation (4 main tabs + central FAB) */}
      <nav className="mobile-bottom-nav" aria-label="Navegação principal">
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'dashboard' ? 'active' : ''}`}
          onClick={() => setActiveTab('dashboard')}
        >
          <Home size={20} />
          <span>Início</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'recurring' ? 'active' : ''}`}
          onClick={() => handleNavigate('recurring')}
        >
          <CalendarClock size={20} />
          <span>Contas</span>
        </button>

        <button
          type="button"
          className="mobile-fab-btn"
          onClick={() => setShowQuickAdd(true)}
          aria-label="Novo lançamento"
        >
          <Plus size={24} strokeWidth={2.5} />
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'cards' ? 'active' : ''}`}
          onClick={() => handleNavigate('cards')}
        >
          <CreditCard size={20} />
          <span>Carteira</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'history' ? 'active' : ''}`}
          onClick={() => handleNavigate('history')}
        >
          <ReceiptText size={20} />
          <span>Extrato</span>
        </button>
      </nav>

      {/* Quick Add Modal / Drawer */}
      {showQuickAdd && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowQuickAdd(false);
          }}
        >
          <div className="modal-sheet">
            <ExpenseForm
              url=""
              token=""
              currentUser={currentUser}
              isModal
              defaultMonth={selectedMonth}
              onSaved={handleQuickSaved}
              onClose={() => setShowQuickAdd(false)}
            />
          </div>
        </div>
      )}

      {/* Profile, Theme & More Tools Bottom Sheet */}
      {showMoreSheet && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowMoreSheet(false);
          }}
        >
          <div className="modal-sheet" style={{ padding: '22px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                <div style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '14px',
                  border: '1.5px solid var(--color-primary)',
                  background: 'var(--color-primary-soft)',
                  color: 'var(--color-primary)',
                  fontWeight: 800,
                  fontSize: '1rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0
                }}>
                  {currentUser[0]}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--text-title)' }}>{currentUser}</div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {session.user?.email}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setShowMoreSheet(false)}
                style={{ width: '32px', height: '32px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Perfil ativo */}
            <div style={{ marginBottom: '16px' }}>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: '6px' }}>
                Perfil ativo para lançamentos
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', background: 'var(--bg-tertiary)', borderRadius: '12px', padding: '4px' }}>
                {(['Wesley', 'Luana'] as const).map((user) => (
                  <button
                    key={user}
                    type="button"
                    onClick={() => handleUserToggle(user)}
                    style={{
                      padding: '9px',
                      borderRadius: '9px',
                      border: 'none',
                      background: currentUser === user ? 'var(--color-primary)' : 'transparent',
                      color: currentUser === user ? 'var(--text-on-primary)' : 'var(--text-muted)',
                      fontWeight: 700,
                      fontSize: '0.86rem',
                      cursor: 'pointer'
                    }}
                  >
                    {user}
                  </button>
                ))}
              </div>
            </div>

            {/* Aparência (Tema) */}
            <div style={{ marginBottom: '18px' }}>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: '6px' }}>
                Aparência
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', background: 'var(--bg-tertiary)', borderRadius: '12px', padding: '4px' }}>
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  style={{
                    padding: '9px',
                    borderRadius: '9px',
                    border: 'none',
                    background: theme === 'dark' ? 'var(--bg-secondary)' : 'transparent',
                    color: theme === 'dark' ? 'var(--text-title)' : 'var(--text-muted)',
                    fontWeight: 700,
                    fontSize: '0.84rem',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px'
                  }}
                >
                  <Moon size={15} /> Escuro
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  style={{
                    padding: '9px',
                    borderRadius: '9px',
                    border: 'none',
                    background: theme === 'light' ? 'var(--bg-secondary)' : 'transparent',
                    color: theme === 'light' ? 'var(--text-title)' : 'var(--text-muted)',
                    fontWeight: 700,
                    fontSize: '0.84rem',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px'
                  }}
                >
                  <Sun size={15} /> Claro
                </button>
              </div>
            </div>

            {/* Mais ferramentas */}
            <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: '8px' }}>
              Mais ferramentas
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '18px' }}>
              {extraNav.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    handleNavigate(item.id);
                    setShowMoreSheet(false);
                  }}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: '6px',
                    padding: '13px',
                    borderRadius: '14px',
                    border: `1px solid ${activeTab === item.id ? 'var(--color-primary)' : 'var(--border-glass)'}`,
                    background: activeTab === item.id ? 'var(--color-primary-soft)' : 'var(--bg-primary)',
                    color: activeTab === item.id ? 'var(--color-primary)' : 'var(--text-title)',
                    cursor: 'pointer',
                    textAlign: 'left'
                  }}
                >
                  {item.icon}
                  <div>
                    <div style={{ fontSize: '0.88rem', fontWeight: 700 }}>{item.label}</div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', fontWeight: 400 }}>{item.desc}</div>
                  </div>
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="btn"
              style={{
                background: 'var(--color-danger-glow)',
                color: 'var(--color-danger)',
                padding: '11px',
                fontSize: '0.86rem'
              }}
            >
              <LogOut size={16} />
              Sair da conta
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
