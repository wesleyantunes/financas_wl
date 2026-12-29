import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, CheckCircle2, X } from 'lucide-react';
import { getDueSoon, onDataChange } from '../services/api';
import { daysUntil, dueLabel, isFor } from '../utils/bills';
import type { DueItem } from '../utils/bills';
import { notify } from '../utils/notify';
import { disablePush, enablePush, getPushState, sendTestPush } from '../utils/push';
import type { PushState } from '../utils/push';
import { useEscape } from '../utils/useEscape';

const DAYS_AHEAD = 7;

const PUSH_HINT: Record<PushState, string> = {
  on: 'Este aparelho avisa 3 dias antes, na véspera, no dia e no dia seguinte se a conta não for confirmada.',
  off: 'Receba um aviso neste aparelho mesmo com o app fechado.',
  blocked: 'Os avisos estão bloqueados. Libere as notificações deste site nas configurações do navegador.',
  'needs-install': 'No iPhone, toque em Compartilhar e em "Adicionar à Tela de Início". Depois abra o app por lá para ativar.',
  unsupported: 'Este navegador não recebe avisos com o app fechado.'
};

interface NotificationBellProps {
  currentUser: 'Wesley' | 'Luana';
  onOpenBills: (month: string) => void;
}

/** Sino com as contas vencidas e as que vencem nos próximos dias. */
export const NotificationBell: React.FC<NotificationBellProps> = ({ currentUser, onOpenBills }) => {
  const [due, setDue] = useState<{ items: DueItem[]; today: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [pushState, setPushState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);

  useEscape(() => setOpen(false));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let active = true;
    const load = () =>
      getDueSoon(DAYS_AHEAD)
        .then((result) => {
          if (!active) return;
          setDue(result);
          setFailed(false);
        })
        .catch(() => {
          if (active) setFailed(true);
        });
    // Espera a tela recarregar primeiro, para aproveitar o cache em vez de consultar em dobro
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(load, 1000);
    };
    // App reaberto no celular pode estar com a contagem de ontem
    const onVisible = () => {
      if (document.visibilityState === 'visible') schedule();
    };
    schedule();
    const unsubscribe = onDataChange(schedule);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      clearTimeout(timer);
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const items = (due?.items || []).filter((item) => isFor(item, currentUser));

  const handleOpen = () => {
    setOpen(true);
    void getPushState().then(setPushState);
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Não foi possível alterar os avisos.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className="icon-btn icon-btn-outlined bell-btn"
        onClick={handleOpen}
        aria-label={items.length > 0 ? `Vencimentos: ${items.length} para pagar` : 'Vencimentos'}
      >
        <Bell size={19} />
        {items.length > 0 && <span className="bell-count">{items.length > 9 ? '9+' : items.length}</span>}
      </button>

      {/* Fora da barra do topo: o desfoque dela prenderia a janela ali dentro */}
      {open && createPortal(
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div className="modal-sheet" role="dialog" aria-modal="true" aria-label="Vencimentos" style={{ padding: '22px' }}>
            <div className="section-head">
              <h2>Vencimentos</h2>
              <button type="button" className="icon-btn" onClick={() => setOpen(false)} aria-label="Fechar">
                <X size={20} />
              </button>
            </div>

            {failed ? (
              <div className="empty-state">Não foi possível carregar os vencimentos. Verifique a conexão.</div>
            ) : !due ? (
              <div className="empty-state" role="status">Carregando vencimentos...</div>
            ) : items.length === 0 ? (
              <div className="empty-state">
                <CheckCircle2 size={24} style={{ color: 'var(--color-success)' }} />
                Nada vencido nem vencendo nos próximos {DAYS_AHEAD} dias.
              </div>
            ) : (
              items.map((item) => {
                const days = daysUntil(item.dueDate, due.today);
                const color = days < 0 ? 'var(--color-danger)' : days <= 1 ? 'var(--color-warning)' : undefined;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="list-row due-row"
                    onClick={() => {
                      setOpen(false);
                      onOpenBills(item.dueDate.slice(0, 7));
                    }}
                  >
                    <span style={{ minWidth: 0 }}>
                      <span className="list-title" style={{ display: 'block' }}>{item.title}</span>
                      <span className="list-meta" style={{ color, fontWeight: color ? 600 : undefined }}>
                        {dueLabel(days)}, {item.dueDate.slice(5).split('-').reverse().join('/')}
                      </span>
                    </span>
                    <span className="list-value">
                      {item.value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                    </span>
                  </button>
                );
              })
            )}

            {pushState && (
              <div className="push-box">
                <strong className="list-title">Avisos neste aparelho</strong>
                <p className="list-meta">{PUSH_HINT[pushState]}</p>
                {pushState === 'off' && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={() => void run(async () => {
                      const next = await enablePush();
                      setPushState(next);
                      if (next === 'on') notify.success('Avisos ativados neste aparelho!');
                    })}
                  >
                    <Bell size={16} /> Ativar avisos
                  </button>
                )}
                {pushState === 'on' && (
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={busy}
                      onClick={() => void run(async () => {
                        await sendTestPush();
                        notify.success('Teste enviado. O aviso deve chegar em instantes.');
                      })}
                    >
                      Enviar teste
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={busy}
                      onClick={() => void run(async () => setPushState(await disablePush()))}
                    >
                      Desativar
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
};
