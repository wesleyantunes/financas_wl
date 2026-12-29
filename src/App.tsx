import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './services/supabase';
import { clearApiCache } from './services/api';
import { BRAND } from './brand';
import { AuthScreen } from './components/AuthScreen';
import { BrandMark } from './components/BrandMark';
import { Dashboard } from './components/Dashboard';
import { ExpenseForm } from './components/ExpenseForm';
import { LoadingState } from './components/LoadingState';
import { MonthSwitcher } from './components/MonthSwitcher';
import { NotificationBell } from './components/NotificationBell';
import { Segmented } from './components/Segmented';
import { Toaster } from './components/Toaster';
import { useEscape } from './utils/useEscape';
import { MIN_MONTH } from './utils/bills';
import {
  LogOut,
  Plus,
  Home,
  CalendarClock,
  ReceiptText,
  CreditCard,
  LayoutGrid,
  Target,
  Scale,
  TrendingUp,
  BarChart2,
  Upload,
  Tags,
  PiggyBank,
  QrCode,
  X,
  Sun,
  Moon
} from 'lucide-react';

// Cada tela vira um arquivo próprio: o Início abre sem baixar gráficos, leitor de PDF e câmera.
const loadRecurring = () => import('./components/RecurringPanel');
const loadCards = () => import('./components/CardInvoicePanel');
const loadHistory = () => import('./components/HistoryPanel');

const RecurringPanel = lazy(() => loadRecurring().then((m) => ({ default: m.RecurringPanel })));
const CardInvoicePanel = lazy(() => loadCards().then((m) => ({ default: m.CardInvoicePanel })));
const HistoryPanel = lazy(() => loadHistory().then((m) => ({ default: m.HistoryPanel })));
const BudgetPanel = lazy(() => import('./components/BudgetPanel').then((m) => ({ default: m.BudgetPanel })));
const SettlementPanel = lazy(() => import('./components/SettlementPanel').then((m) => ({ default: m.SettlementPanel })));
const ForecastPanel = lazy(() => import('./components/ForecastPanel').then((m) => ({ default: m.ForecastPanel })));
const ComparisonPanel = lazy(() => import('./components/ComparisonPanel').then((m) => ({ default: m.ComparisonPanel })));
const ImportPanel = lazy(() => import('./components/ImportPanel').then((m) => ({ default: m.ImportPanel })));
const CategoriesPanel = lazy(() => import('./components/CategoriesPanel').then((m) => ({ default: m.CategoriesPanel })));
const InvestmentsPanel = lazy(() => import('./components/InvestmentsPanel').then((m) => ({ default: m.InvestmentsPanel })));
const ReceiptScannerPanel = lazy(() => import('./components/ReceiptScannerPanel').then((m) => ({ default: m.ReceiptScannerPanel })));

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

interface NavItem {
  id: AppTab;
  label: string;
  slug: string;
  icon: typeof Home;
}

const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: '',
    items: [
      { id: 'dashboard', label: 'Início', slug: 'inicio', icon: Home },
      { id: 'recurring', label: 'Contas', slug: 'contas', icon: CalendarClock },
      { id: 'cards', label: 'Cartões', slug: 'cartoes', icon: CreditCard },
      { id: 'history', label: 'Extrato', slug: 'extrato', icon: ReceiptText }
    ]
  },
  {
    title: 'Planejar',
    items: [
      { id: 'settlement', label: 'Acerto do casal', slug: 'acerto', icon: Scale },
      { id: 'budget', label: 'Orçamento', slug: 'orcamento', icon: Target },
      { id: 'investments', label: 'Reserva', slug: 'reserva', icon: PiggyBank },
      { id: 'forecast', label: 'Previsão', slug: 'previsao', icon: TrendingUp },
      { id: 'comparison', label: 'Comparar meses', slug: 'comparar', icon: BarChart2 }
    ]
  },
  {
    title: 'Registrar',
    items: [
      { id: 'scanner', label: 'Ler cupom', slug: 'cupom', icon: QrCode },
      { id: 'import', label: 'Importar extrato', slug: 'importar', icon: Upload },
      { id: 'categories', label: 'Categorias', slug: 'categorias', icon: Tags }
    ]
  }
];

const NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);
const [HOME_ITEM, RECURRING_ITEM, CARDS_ITEM, HISTORY_ITEM] = NAV_GROUPS[0].items;

const MONTHLY_TABS = new Set<AppTab>([
  'dashboard', 'recurring', 'cards', 'history', 'investments', 'scanner', 'settlement', 'budget'
]);

const clampMinMonth = (ym: string) => (ym < MIN_MONTH ? MIN_MONTH : ym);

// A tela atual fica no endereço (#/extrato): o botão voltar e o recarregar funcionam como esperado.
const tabFromHash = (): AppTab =>
  NAV_ITEMS.find((item) => window.location.hash === `#/${item.slug}`)?.id ?? 'dashboard';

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
  const [activeTab, setActiveTab] = useState<AppTab>(tabFromHash);
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const saved = sessionStorage.getItem('finance_selected_month');
    if (saved && /^\d{4}-\d{2}$/.test(saved)) return clampMinMonth(saved);
    const now = new Date();
    const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return clampMinMonth(current);
  });
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [showMoreSheet, setShowMoreSheet] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [historyTagFilter, setHistoryTagFilter] = useState('');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    // index.html já resolveu o tema (salvo ou do sistema) antes da primeira pintura
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#110F1C' : '#F4F3F8');
  }, [theme]);

  const changeTheme = (next: 'light' | 'dark') => {
    setTheme(next);
    localStorage.setItem('finance_theme', next);
  };

  useEffect(() => {
    const onHashChange = () => setActiveTab(tabFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Toque num aviso de vencimento com o app já aberto
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (event.data === 'abrir-contas') window.location.assign('#/contas');
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    const item = NAV_ITEMS.find((i) => i.id === activeTab);
    document.title = `${item?.label} · ${BRAND.name}`;
    window.scrollTo(0, 0);
  }, [activeTab]);

  // Com o Início pronto, adianta as telas mais usadas para a troca ser imediata
  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(() => {
      void loadRecurring();
      void loadCards();
      void loadHistory();
    }, 1500);
    return () => clearTimeout(timer);
  }, [session]);

  const closeOverlays = useCallback(() => {
    setShowQuickAdd(false);
    setShowMoreSheet(false);
  }, []);
  useEscape(closeOverlays);

  // Atalho N: novo lançamento
  useEffect(() => {
    if (!session) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'n' || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement).closest('input, select, textarea') || document.querySelector('.modal-backdrop')) return;
      e.preventDefault();
      setShowQuickAdd(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [session]);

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

  const handleNavigate = (tab: AppTab) => {
    if (tab !== 'history') {
      setHistoryTagFilter('');
    }
    setShowMoreSheet(false);
    setActiveTab(tab);
    window.location.assign(`#/${NAV_ITEMS.find((i) => i.id === tab)?.slug}`);
  };

  const handleOpenHistoryByCategory = (category: string) => {
    setHistoryTagFilter(category);
    handleNavigate('history');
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
    setShowQuickAdd(false);
  };

  if (loadingSession) {
    return (
      <div className="splash" role="status" aria-label="Carregando">
        <BrandMark size={72} />
      </div>
    );
  }

  if (!session) {
    return <AuthScreen externalError={authError} />;
  }

  const activeLabel = NAV_ITEMS.find((i) => i.id === activeTab)?.label;
  const personClass = currentUser === 'Wesley' ? 'is-wesley' : 'is-luana';

  const renderBottomTab = (item: NavItem) => (
    <button
      type="button"
      className="mobile-nav-btn"
      aria-current={activeTab === item.id ? 'page' : undefined}
      onClick={() => handleNavigate(item.id)}
    >
      <item.icon size={22} />
      <span>{item.label}</span>
    </button>
  );

  return (
    <div className="app-shell">
      <aside className="desktop-sidebar">
        <div className="logo-text" style={{ padding: '0 10px 22px' }}>
          <BrandMark size={38} />
          {BRAND.name}
        </div>

        <button type="button" className="btn btn-primary" onClick={() => setShowQuickAdd(true)} style={{ marginBottom: '14px' }}>
          <Plus size={18} />
          Novo lançamento
          <kbd>N</kbd>
        </button>

        <nav className="sidebar-nav" aria-label="Navegação principal">
          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              {group.title && <div className="sidebar-section-label">{group.title}</div>}
              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="sidebar-nav-item"
                  aria-current={activeTab === item.id ? 'page' : undefined}
                  onClick={() => handleNavigate(item.id)}
                >
                  <item.icon size={18} />
                  {item.label}
                </button>
              ))}
            </div>
          ))}
        </nav>
      </aside>

      <div className="app-main-column">
        <header className="app-topbar">
          <h1>{activeLabel}</h1>

          <div className="topbar-controls">
            {MONTHLY_TABS.has(activeTab) && (
              <MonthSwitcher value={selectedMonth} min={MIN_MONTH} onChange={handleMonthChange} />
            )}
            <NotificationBell
              currentUser={currentUser}
              onOpenBills={(month) => {
                handleMonthChange(month);
                handleNavigate('recurring');
              }}
            />
            <button
              type="button"
              className="icon-btn icon-btn-outlined mobile-only"
              onClick={() => setShowMoreSheet(true)}
              aria-label="Mais opções"
            >
              <LayoutGrid size={19} />
            </button>
            <button
              type="button"
              className={`avatar desktop-only ${personClass}`}
              onClick={() => setShowMoreSheet(true)}
              aria-label={`Perfil de ${currentUser}: trocar pessoa, tema ou sair`}
              title={`Perfil: ${currentUser}`}
            >
              {currentUser[0]}
            </button>
          </div>
        </header>

        <main className="container">
          <Suspense fallback={<LoadingState message="Abrindo..." />}>
            {activeTab === 'dashboard' && (
              <Dashboard
                key={`dashboard-${refreshKey}`}
                url=""
                token=""
                selectedMonth={selectedMonth}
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
            {activeTab === 'settlement' && <SettlementPanel key={`settlement-${refreshKey}`} url="" token="" selectedMonth={selectedMonth} />}
            {activeTab === 'budget' && <BudgetPanel key={`budget-${refreshKey}`} url="" token="" selectedMonth={selectedMonth} />}
            {activeTab === 'import' && <ImportPanel key={`import-${refreshKey}`} url="" token="" />}
          </Suspense>
        </main>
      </div>

      <nav className="mobile-bottom-nav" aria-label="Navegação principal">
        {renderBottomTab(HOME_ITEM)}
        {renderBottomTab(RECURRING_ITEM)}
        <button type="button" className="mobile-fab-btn" onClick={() => setShowQuickAdd(true)} aria-label="Novo lançamento">
          <Plus size={26} strokeWidth={2.4} />
        </button>
        {renderBottomTab(CARDS_ITEM)}
        {renderBottomTab(HISTORY_ITEM)}
      </nav>

      {showQuickAdd && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowQuickAdd(false);
          }}
        >
          <div className="modal-sheet" role="dialog" aria-modal="true" aria-label="Novo lançamento">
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

      {showMoreSheet && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowMoreSheet(false);
          }}
        >
          <div className="modal-sheet" role="dialog" aria-modal="true" aria-label="Perfil e opções" style={{ padding: '22px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
              <span className={`avatar ${personClass}`}>{currentUser[0]}</span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="list-title">{currentUser}</div>
                <div className="list-meta truncate">{session.user?.email}</div>
              </div>
              <button type="button" className="icon-btn" onClick={() => setShowMoreSheet(false)} aria-label="Fechar">
                <X size={20} />
              </button>
            </div>

            {NAV_GROUPS.slice(1).map((group) => (
              <div key={group.title} className="mobile-only" style={{ flexDirection: 'column', gap: '8px', marginBottom: '18px' }}>
                <span className="form-label">{group.title}</span>
                <div className="shortcuts">
                  {group.items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="shortcut"
                      aria-current={activeTab === item.id ? 'page' : undefined}
                      onClick={() => handleNavigate(item.id)}
                    >
                      <item.icon size={18} />
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}

            <div className="form-group">
              <span className="form-label">Quem está usando</span>
              <Segmented
                label="Quem está usando"
                value={currentUser}
                onChange={handleUserToggle}
                options={[{ value: 'Wesley', label: 'Wesley' }, { value: 'Luana', label: 'Luana' }]}
              />
            </div>

            <div className="form-group">
              <span className="form-label">Aparência</span>
              <Segmented
                label="Aparência"
                value={theme}
                onChange={changeTheme}
                options={[
                  { value: 'light', label: 'Claro', icon: <Sun size={16} /> },
                  { value: 'dark', label: 'Escuro', icon: <Moon size={16} /> }
                ]}
              />
            </div>

            <button type="button" onClick={handleLogout} className="btn btn-secondary" style={{ color: 'var(--color-danger)' }}>
              <LogOut size={16} />
              Sair da conta
            </button>
          </div>
        </div>
      )}

      <Toaster />
    </div>
  );
}

export default App;
