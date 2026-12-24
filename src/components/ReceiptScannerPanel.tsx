import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  fetchNfceFromQrUrl,
  getItemCategoryMemory,
  checkReceiptExists,
  saveReceiptWithExpense,
  getMarketAnalytics,
  getCreditCards,
  buildPaymentMethodOptions,
  DEFAULT_CREDIT_CARDS
} from '../services/api';
import type {
  ParsedNfceReceipt,
  ParsedNfceItem,
  CreditCardItem,
  MarketItemRecord,
  ReceiptRecord
} from '../services/api';
import {
  MARKET_ITEM_CATEGORIES,
  STORE_ORIGINS,
  MARKET_CATEGORY_COLORS,
  classifyMarketItem,
  normalizeProductKey
} from '../utils/itemClassifier';
import { getInvoiceDueMonthForPurchase, isCardPaymentMethod } from '../utils/cardBilling';
import { LoadingState } from './LoadingState';
import {
  QrCode,
  Camera,
  CameraOff,
  ShoppingBasket,
  CheckCircle2,
  AlertCircle,
  Link2,
  CreditCard,
  Users,
  Plus,
  Check,
  Sparkles,
  RotateCcw,
  Receipt,
  BarChart3
} from 'lucide-react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip
} from 'recharts';

interface ReceiptScannerPanelProps {
  currentUser: 'Wesley' | 'Luana';
  selectedMonth: string;
  onSaved?: () => void;
}

type ClassifiedItem = ParsedNfceItem & {
  itemCategory: string;
  source: 'memory' | 'ncm' | 'keyword' | 'store' | 'default' | 'manual';
};

const formatBRL = (v: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);

const QR_READER_ELEMENT_ID = 'nfce-qr-reader-viewport';

export const ReceiptScannerPanel: React.FC<ReceiptScannerPanelProps> = ({
  currentUser,
  selectedMonth,
  onSaved
}) => {
  const [subTab, setSubTab] = useState<'scan' | 'analytics'>('scan');

  // Pré-configuração antes de escanear
  const [storeOrigin, setStoreOrigin] = useState<string>('Supermercado');
  const [expenseTag, setExpenseTag] = useState<string>('Supermercado');
  const [creditCards, setCreditCards] = useState<CreditCardItem[]>(DEFAULT_CREDIT_CARDS);
  const [paymentMethod, setPaymentMethod] = useState<string>('Pix');
  const [isShared, setIsShared] = useState<boolean>(true);
  const [wesleySplit, setWesleySplit] = useState<number>(50);

  // Scanner e entrada manual de URL
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [manualUrl, setManualUrl] = useState('');
  const [loadingReceipt, setLoadingReceipt] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const scannerRef = useRef<Html5Qrcode | null>(null);

  // Cupom lido + itens classificados
  const [rawUrl, setRawUrl] = useState('');
  const [receipt, setReceipt] = useState<ParsedNfceReceipt | null>(null);
  const [classifiedItems, setClassifiedItems] = useState<ClassifiedItem[]>([]);
  const [isDuplicate, setIsDuplicate] = useState(false);
  const [memoryMap, setMemoryMap] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');

  // Analytics de Mercado
  const [analyticsScope, setAnalyticsScope] = useState<'month' | 'all'>('month');
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [marketByCategory, setMarketByCategory] = useState<{ category: string; total: number; count: number; percentage: number }[]>([]);
  const [marketItems, setMarketItems] = useState<MarketItemRecord[]>([]);
  const [marketReceipts, setMarketReceipts] = useState<ReceiptRecord[]>([]);
  const [marketTotal, setMarketTotal] = useState(0);
  const [selectedMarketCat, setSelectedMarketCat] = useState<string>('');
  const [analyticsTableMissing, setAnalyticsTableMissing] = useState(false);

  const paymentMethodOptions = useMemo(() => buildPaymentMethodOptions(creditCards), [creditCards]);

  useEffect(() => {
    let active = true;
    Promise.all([getCreditCards(), getItemCategoryMemory()]).then(([cardsRes, mem]) => {
      if (!active) return;
      setCreditCards(cardsRes.cards);
      setMemoryMap(mem);
    });
    return () => {
      active = false;
    };
  }, []);

  const stopCamera = useCallback(async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        scannerRef.current.clear();
      } catch {
        // ignora erro ao parar câmera
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, [stopCamera]);

  const loadAnalytics = useCallback(async () => {
    setAnalyticsLoading(true);
    try {
      const res = await getMarketAnalytics(analyticsScope === 'month' ? selectedMonth : undefined);
      setMarketByCategory(res.byCategory);
      setMarketItems(res.items);
      setMarketReceipts(res.receipts);
      setMarketTotal(res.totalSpent);
      setAnalyticsTableMissing(Boolean(res.tableMissing));
    } finally {
      setAnalyticsLoading(false);
    }
  }, [analyticsScope, selectedMonth]);

  useEffect(() => {
    if (subTab !== 'analytics') return;
    let active = true;
    const run = async () => {
      await Promise.resolve();
      if (active) await loadAnalytics();
    };
    void run();
    return () => {
      active = false;
    };
  }, [subTab, loadAnalytics]);

  const processQrUrl = useCallback(async (urlToRead: string) => {
    const clean = urlToRead.trim();
    if (!clean) return;

    setFetchError('');
    setLoadingReceipt(true);
    setRawUrl(clean);

    try {
      const res = await fetchNfceFromQrUrl(clean);
      if (!res.success || !res.receipt) {
        setFetchError(res.error || 'Não foi possível ler o cupom fiscal.');
        return;
      }

      const parsed = res.receipt;
      const duplicate = await checkReceiptExists(parsed.accessKey);
      setIsDuplicate(duplicate);

      const classified: ClassifiedItem[] = parsed.items.map((item) => {
        const result = classifyMarketItem({
          description: item.description,
          ncm: item.ncm,
          storeOrigin,
          memoryMap
        });
        return {
          ...item,
          itemCategory: result.category,
          source: result.source
        };
      });

      setReceipt(parsed);
      setClassifiedItems(classified);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'Erro ao processar cupom.');
    } finally {
      setLoadingReceipt(false);
    }
  }, [storeOrigin, memoryMap]);

  const startCamera = async () => {
    setCameraError('');
    setFetchError('');
    setCameraActive(true);

    // Aguarda o container do vídeo montar no DOM
    await new Promise((r) => setTimeout(r, 120));

    try {
      const html5QrCode = new Html5Qrcode(QR_READER_ELEMENT_ID);
      scannerRef.current = html5QrCode;

      await html5QrCode.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 240, height: 240 },
          aspectRatio: 1
        },
        async (decodedText) => {
          if (navigator.vibrate) {
            navigator.vibrate(80);
          }
          await stopCamera();
          setManualUrl(decodedText);
          await processQrUrl(decodedText);
        },
        () => {
          // frame sem QR code — ignora
        }
      );
    } catch (err) {
      setCameraActive(false);
      setCameraError(
        err instanceof Error
          ? `Não foi possível abrir a câmera (${err.message}). Você pode colar o link do QR Code abaixo.`
          : 'Permissão de câmera negada. Você pode colar o link do QR Code abaixo.'
      );
    }
  };

  const handleOriginSelect = (originId: string, defaultTag: string) => {
    setStoreOrigin(originId);
    setExpenseTag(defaultTag);
  };

  const handleChangeItemCategory = (index: number, newCategory: string) => {
    setClassifiedItems((prev) =>
      prev.map((item, idx) =>
        idx === index ? { ...item, itemCategory: newCategory, source: 'manual' } : item
      )
    );
  };

  const receiptSummaryByCategory = useMemo(() => {
    const map = new Map<string, { total: number; count: number }>();
    classifiedItems.forEach((item) => {
      const prev = map.get(item.itemCategory) || { total: 0, count: 0 };
      map.set(item.itemCategory, {
        total: prev.total + item.totalPrice,
        count: prev.count + 1
      });
    });
    const gross = classifiedItems.reduce((acc, i) => acc + i.totalPrice, 0);
    return Array.from(map.entries())
      .map(([category, info]) => ({
        category,
        total: Number(info.total.toFixed(2)),
        count: info.count,
        pct: gross > 0 ? Math.round((info.total / gross) * 100) : 0
      }))
      .sort((a, b) => b.total - a.total);
  }, [classifiedItems]);

  const handleConfirmSave = async () => {
    if (!receipt) return;
    setSaving(true);
    setFetchError('');
    try {
      const learnedRules = classifiedItems
        .filter((item) => item.source === 'manual')
        .map((item) => ({
          normalized_key: normalizeProductKey(item.description),
          category: item.itemCategory
        }))
        .filter((r) => r.normalized_key.length >= 3);

      const res = await saveReceiptWithExpense({
        currentUser,
        storeOrigin,
        expenseTag,
        paymentMethod,
        isShared,
        wesleySplit,
        rawUrl,
        receipt,
        classifiedItems,
        learnedRules
      });

      // Atualiza memória em sessão
      if (learnedRules.length > 0) {
        setMemoryMap((prev) => {
          const next = { ...prev };
          learnedRules.forEach((r) => {
            next[r.normalized_key] = r.category;
          });
          return next;
        });
      }

      setToast(
        res.receiptSaved
          ? `Cupom salvo! 1 lançamento no extrato + ${classifiedItems.length} itens registrados.`
          : 'Lançamento salvo no extrato! (Rode o SQL do Supabase para gravar os itens detalhados.)'
      );
      setReceipt(null);
      setClassifiedItems([]);
      setManualUrl('');
      setRawUrl('');
      setIsDuplicate(false);
      if (onSaved) onSaved();
      setTimeout(() => setToast(''), 3600);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'Erro ao salvar cupom.');
    } finally {
      setSaving(false);
    }
  };

  const filteredAnalyticsItems = useMemo(() => {
    if (!selectedMarketCat) return marketItems.slice(0, 40);
    return marketItems.filter((i) => i.item_category === selectedMarketCat).slice(0, 60);
  }, [marketItems, selectedMarketCat]);

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '16px' }}>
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
          fontSize: '0.86rem',
          fontWeight: 600,
          maxWidth: '92vw'
        }}>
          <CheckCircle2 size={17} style={{ flexShrink: 0 }} />
          <span>{toast}</span>
        </div>
      )}

      {/* Sub-tabs: Escanear Cupom | Análise de Mercado */}
      <div style={{
        display: 'flex',
        backgroundColor: 'var(--bg-tertiary)',
        borderRadius: '14px',
        padding: '4px',
        border: '1px solid var(--border-glass)'
      }}>
        <button
          type="button"
          onClick={() => setSubTab('scan')}
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '7px',
            padding: '10px 12px',
            borderRadius: '10px',
            border: 'none',
            backgroundColor: subTab === 'scan' ? 'var(--color-primary)' : 'transparent',
            color: subTab === 'scan' ? 'var(--text-on-primary)' : 'var(--text-muted)',
            fontWeight: 700,
            fontSize: '0.86rem',
            cursor: 'pointer'
          }}
        >
          <QrCode size={16} />
          Escanear Cupom
        </button>
        <button
          type="button"
          onClick={() => {
            void stopCamera();
            setSubTab('analytics');
          }}
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '7px',
            padding: '10px 12px',
            borderRadius: '10px',
            border: 'none',
            backgroundColor: subTab === 'analytics' ? 'var(--color-primary)' : 'transparent',
            color: subTab === 'analytics' ? 'var(--text-on-primary)' : 'var(--text-muted)',
            fontWeight: 700,
            fontSize: '0.86rem',
            cursor: 'pointer'
          }}
        >
          <BarChart3 size={16} />
          Análise de Mercado
        </button>
      </div>

      {/* ABA 1: ESCANEAR CUPOM */}
      {subTab === 'scan' && (
        <>
          {!receipt ? (
            <div className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-title)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <ShoppingBasket size={18} style={{ color: 'var(--color-primary)' }} />
                  1. Categorize antes de escanear
                </h3>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                  Escolha de onde veio o cupom e como foi pago. Os itens serão classificados automaticamente.
                </p>
              </div>

              {/* Origem do Cupom */}
              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '8px' }}>
                  Origem do cupom
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {STORE_ORIGINS.map((origin) => {
                    const active = storeOrigin === origin.id;
                    return (
                      <button
                        key={origin.id}
                        type="button"
                        onClick={() => handleOriginSelect(origin.id, origin.defaultTag)}
                        style={{
                          padding: '8px 14px',
                          borderRadius: '999px',
                          border: `1px solid ${active ? 'var(--color-primary)' : 'var(--border-glass)'}`,
                          backgroundColor: active ? 'var(--color-primary-soft)' : 'var(--bg-tertiary)',
                          color: active ? 'var(--color-primary)' : 'var(--text-main)',
                          fontSize: '0.84rem',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        {origin.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Meio de pagamento + Divisão */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="nfce-pay">
                    <CreditCard size={13} style={{ marginRight: '5px', verticalAlign: 'middle' }} />
                    Meio de Pagamento
                  </label>
                  <select
                    id="nfce-pay"
                    className="form-control"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                  >
                    {paymentMethodOptions.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                  <button
                    type="button"
                    onClick={() => setIsShared((prev) => !prev)}
                    style={{
                      width: '100%',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      padding: '10px 14px',
                      borderRadius: '10px',
                      border: `1px solid ${isShared ? 'var(--color-primary)' : 'var(--border-glass)'}`,
                      backgroundColor: isShared ? 'var(--color-primary-soft)' : 'var(--bg-tertiary)',
                      color: isShared ? 'var(--color-primary)' : 'var(--text-main)',
                      fontSize: '0.84rem',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    {isShared ? <Check size={14} /> : <Plus size={14} />}
                    <Users size={14} />
                    Dividir ({wesleySplit}/{100 - wesleySplit})
                  </button>
                </div>
              </div>

              {isShared && (
                <div style={{
                  padding: '10px 14px',
                  borderRadius: '12px',
                  backgroundColor: 'var(--bg-primary)',
                  border: '1px solid var(--border-glass)'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', fontWeight: 700, marginBottom: '6px' }}>
                    <span style={{ color: 'var(--color-wesley)' }}>Wesley {wesleySplit}%</span>
                    <span style={{ color: 'var(--color-luana)' }}>Luana {100 - wesleySplit}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    value={wesleySplit}
                    onChange={(e) => setWesleySplit(Number(e.target.value))}
                    style={{ width: '100%', accentColor: 'var(--color-primary)', cursor: 'pointer' }}
                  />
                </div>
              )}

              {/* Câmera */}
              {!cameraActive ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={startCamera}
                  disabled={loadingReceipt}
                  style={{ width: '100%', padding: '14px', borderRadius: '14px', fontSize: '0.96rem' }}
                >
                  <Camera size={19} />
                  Abrir câmera e escanear QR Code
                </button>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div
                    id={QR_READER_ELEMENT_ID}
                    style={{
                      width: '100%',
                      maxWidth: '380px',
                      margin: '0 auto',
                      borderRadius: '14px',
                      overflow: 'hidden',
                      border: '2px solid var(--color-primary)'
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void stopCamera()}
                    style={{ width: '100%', borderRadius: '12px' }}
                  >
                    <CameraOff size={16} />
                    Fechar câmera
                  </button>
                </div>
              )}

              {cameraError && (
                <div style={{
                  display: 'flex',
                  gap: '8px',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  backgroundColor: 'var(--color-warning-soft)',
                  color: 'var(--color-warning)',
                  fontSize: '0.82rem'
                }}>
                  <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
                  <span>{cameraError}</span>
                </div>
              )}

              {/* Alternativa: colar link do QR Code */}
              <div style={{
                borderTop: '1px solid var(--border-glass)',
                paddingTop: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
              }}>
                <label htmlFor="manual-qr-url" style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Link2 size={13} />
                  Ou cole o link do QR Code da NFC-e
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    id="manual-qr-url"
                    type="url"
                    className="form-control"
                    placeholder="https://www.dfe.ms.gov.br/nfce/qrcode/?p=..."
                    value={manualUrl}
                    onChange={(e) => setManualUrl(e.target.value)}
                    disabled={loadingReceipt}
                    style={{ flex: 1 }}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void processQrUrl(manualUrl)}
                    disabled={loadingReceipt || !manualUrl.trim()}
                    style={{ whiteSpace: 'nowrap', borderRadius: '10px' }}
                  >
                    {loadingReceipt ? 'Lendo...' : 'Ler Cupom'}
                  </button>
                </div>
              </div>

              {loadingReceipt && <LoadingState message="Consultando cupom na SEFAZ e classificando itens..." />}

              {fetchError && (
                <div style={{
                  display: 'flex',
                  gap: '8px',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  backgroundColor: 'var(--color-danger-glow)',
                  border: '1px solid var(--color-danger)',
                  color: 'var(--color-danger)',
                  fontSize: '0.84rem'
                }}>
                  <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
                  <span>{fetchError}</span>
                </div>
              )}
            </div>
          ) : (
            /* TELA DE REVISÃO DO CUPOM LIDO */
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {isDuplicate && (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '12px 14px',
                  borderRadius: '12px',
                  backgroundColor: 'var(--color-warning-soft)',
                  border: '1px solid var(--color-warning)',
                  color: 'var(--color-warning)',
                  fontSize: '0.84rem',
                  fontWeight: 600
                }}>
                  <AlertCircle size={18} style={{ flexShrink: 0 }} />
                  <span>Atenção: esta chave de NFC-e já foi registrada anteriormente no sistema.</span>
                </div>
              )}

              {/* Cabeçalho do Cupom */}
              <div className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                  <div>
                    <div style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-primary)' }}>
                      {storeOrigin} · {expenseTag} · {paymentMethod}
                    </div>
                    <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--text-title)', marginTop: '2px' }}>
                      {receipt.storeName}
                    </h3>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      {receipt.issuedAtLabel} · {receipt.itemCount} itens
                      {receipt.storeCnpj ? ` · CNPJ ${receipt.storeCnpj}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      setReceipt(null);
                      setClassifiedItems([]);
                      setIsDuplicate(false);
                    }}
                    style={{ padding: '7px 12px', fontSize: '0.8rem', borderRadius: '10px' }}
                  >
                    <RotateCcw size={14} />
                    Outro
                  </button>
                </div>

                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'baseline',
                  padding: '12px 14px',
                  borderRadius: '12px',
                  backgroundColor: 'var(--bg-primary)',
                  border: '1px solid var(--border-glass)'
                }}>
                  <div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>Valor a lançar no Extrato</div>
                    {receipt.discountTotal > 0 && (
                      <div style={{ fontSize: '0.75rem', color: 'var(--color-primary)' }}>
                        Bruto {formatBRL(receipt.grossTotal)} · Desconto -{formatBRL(receipt.discountTotal)}
                      </div>
                    )}
                  </div>
                  <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--text-title)', fontVariantNumeric: 'tabular-nums' }}>
                    {formatBRL(receipt.netTotal)}
                  </div>
                </div>

                {isCardPaymentMethod(paymentMethod) && (() => {
                  const matchedCard = creditCards.find(
                    (c) => c.payment_method === paymentMethod || (paymentMethod === 'Cartão Luana' && c.has_additional_luana)
                  );
                  const info = getInvoiceDueMonthForPurchase(
                    receipt.issuedDate,
                    matchedCard?.closing_day ?? 26,
                    matchedCard?.due_day ?? 10,
                    Boolean(matchedCard?.anticipate_weekend_closing)
                  );
                  if (!info) return null;
                  return (
                    <div style={{
                      fontSize: '0.78rem',
                      color: 'var(--color-primary)',
                      backgroundColor: 'var(--color-primary-soft)',
                      padding: '7px 10px',
                      borderRadius: '8px',
                      fontWeight: 600
                    }}>
                      Entrará na fatura de <strong>{info.monthLabel}</strong> (vence {info.dueDateFormatted})
                    </div>
                  );
                })()}

                {/* Resumo agrupado por categoria de item */}
                <div>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Sparkles size={14} style={{ color: 'var(--color-primary)' }} />
                    Classificação automática dos itens
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {receiptSummaryByCategory.map((group) => (
                      <div
                        key={group.category}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '6px 10px',
                          borderRadius: '999px',
                          backgroundColor: 'var(--bg-primary)',
                          border: '1px solid var(--border-glass)',
                          fontSize: '0.78rem',
                          fontWeight: 600
                        }}
                      >
                        <span style={{
                          width: '8px',
                          height: '8px',
                          borderRadius: '999px',
                          backgroundColor: MARKET_CATEGORY_COLORS[group.category] || '#64748B'
                        }} />
                        <span style={{ color: 'var(--text-title)' }}>{group.category}</span>
                        <span style={{ color: 'var(--text-muted)' }}>
                          {formatBRL(group.total)} ({group.pct}%)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Lista de itens para conferência / ajuste com aprendizado */}
              <div className="glass-card" style={{ padding: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <h4 style={{ fontSize: '0.94rem', fontWeight: 700, color: 'var(--text-title)' }}>
                    Itens do cupom ({classifiedItems.length})
                  </h4>
                  <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                    Ajustes são memorizados
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '380px', overflowY: 'auto' }}>
                  {classifiedItems.map((item, idx) => (
                    <div
                      key={`${item.code}-${idx}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        padding: '10px 12px',
                        borderRadius: '10px',
                        backgroundColor: 'var(--bg-primary)',
                        border: '1px solid var(--border-glass)',
                        flexWrap: 'wrap'
                      }}
                    >
                      <div style={{ flex: 1, minWidth: '160px' }}>
                        <div style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--text-title)' }}>
                          {item.description}
                        </div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          {item.quantity} {item.unit} × {formatBRL(item.unitPrice)}
                          {item.ncm ? ` · NCM ${item.ncm}` : ''}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginLeft: 'auto' }}>
                        <select
                          aria-label={`Categoria de ${item.description}`}
                          value={item.itemCategory}
                          onChange={(e) => handleChangeItemCategory(idx, e.target.value)}
                          style={{
                            padding: '5px 8px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-glass)',
                            backgroundColor: 'var(--bg-secondary)',
                            color: 'var(--text-title)',
                            fontSize: '0.76rem',
                            fontWeight: 600,
                            cursor: 'pointer'
                          }}
                        >
                          {MARKET_ITEM_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>{cat}</option>
                          ))}
                        </select>
                        <strong style={{ fontSize: '0.86rem', color: 'var(--text-title)', minWidth: '68px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          {formatBRL(item.totalPrice)}
                        </strong>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {fetchError && (
                <div style={{
                  padding: '10px 12px',
                  borderRadius: '10px',
                  backgroundColor: 'var(--color-danger-glow)',
                  color: 'var(--color-danger)',
                  fontSize: '0.84rem'
                }}>
                  {fetchError}
                </div>
              )}

              <button
                type="button"
                className="btn btn-primary"
                onClick={handleConfirmSave}
                disabled={saving}
                style={{ width: '100%', padding: '14px', borderRadius: '14px', fontSize: '0.96rem' }}
              >
                {saving
                  ? 'Salvando cupom e itens...'
                  : `Confirmar (${formatBRL(receipt.netTotal)} + ${classifiedItems.length} itens)`}
              </button>
            </div>
          )}
        </>
      )}

      {/* ABA 2: ANÁLISE DE MERCADO (ONDE ESTÁ PESANDO MAIS) */}
      {subTab === 'analytics' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                onClick={() => setAnalyticsScope('month')}
                style={{
                  padding: '7px 12px',
                  borderRadius: '999px',
                  border: `1px solid ${analyticsScope === 'month' ? 'var(--color-primary)' : 'var(--border-glass)'}`,
                  backgroundColor: analyticsScope === 'month' ? 'var(--color-primary-soft)' : 'var(--bg-secondary)',
                  color: analyticsScope === 'month' ? 'var(--color-primary)' : 'var(--text-muted)',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Mês ({selectedMonth})
              </button>
              <button
                type="button"
                onClick={() => setAnalyticsScope('all')}
                style={{
                  padding: '7px 12px',
                  borderRadius: '999px',
                  border: `1px solid ${analyticsScope === 'all' ? 'var(--color-primary)' : 'var(--border-glass)'}`,
                  backgroundColor: analyticsScope === 'all' ? 'var(--color-primary-soft)' : 'var(--bg-secondary)',
                  color: analyticsScope === 'all' ? 'var(--color-primary)' : 'var(--text-muted)',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Todo o período
              </button>
            </div>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              {marketReceipts.length} {marketReceipts.length === 1 ? 'cupom' : 'cupons'} · {marketItems.length} itens
            </span>
          </div>

          {analyticsLoading ? (
            <LoadingState message="Analisando itens de mercado..." />
          ) : analyticsTableMissing ? (
            <div className="glass-card" style={{ textAlign: 'center', padding: '28px 18px', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
              Crie as tabelas <code>receipts</code> e <code>market_items</code> no Supabase para visualizar os gráficos detalhados de mercado.
            </div>
          ) : marketByCategory.length === 0 ? (
            <div className="glass-card" style={{ textAlign: 'center', padding: '32px 18px', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
              Nenhum cupom escaneado neste período ainda. Use a aba <strong>Escanear Cupom</strong> para registrar sua primeira compra!
            </div>
          ) : (
            <>
              {/* Gráfico + Ranking */}
              <div className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <div>
                    <div style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                      Total detalhado em itens
                    </div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--text-title)', fontVariantNumeric: 'tabular-nums' }}>
                      {formatBRL(marketTotal)}
                    </div>
                  </div>
                  <Receipt size={22} style={{ color: 'var(--color-primary)' }} />
                </div>

                <div style={{ width: '100%', height: '210px' }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={marketByCategory}
                        dataKey="total"
                        nameKey="category"
                        cx="50%"
                        cy="50%"
                        innerRadius={56}
                        outerRadius={86}
                        paddingAngle={2}
                        onClick={(_data, index) => {
                          const entry = marketByCategory[index];
                          if (entry?.category) {
                            setSelectedMarketCat((prev) => (prev === entry.category ? '' : entry.category));
                          }
                        }}
                      >
                        {marketByCategory.map((entry) => (
                          <Cell
                            key={entry.category}
                            fill={MARKET_CATEGORY_COLORS[entry.category] || '#64748B'}
                            style={{ cursor: 'pointer' }}
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(val: unknown) => formatBRL(Number(val) || 0)}
                        contentStyle={{
                          backgroundColor: 'var(--bg-secondary)',
                          border: '1px solid var(--border-glass)',
                          borderRadius: '10px',
                          fontSize: '0.84rem'
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                {/* Ranking clicável */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {marketByCategory.map((cat) => {
                    const active = selectedMarketCat === cat.category;
                    return (
                      <button
                        key={cat.category}
                        type="button"
                        onClick={() => setSelectedMarketCat((prev) => (prev === cat.category ? '' : cat.category))}
                        style={{
                          width: '100%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                          padding: '10px 12px',
                          borderRadius: '10px',
                          border: `1px solid ${active ? 'var(--color-primary)' : 'var(--border-glass)'}`,
                          backgroundColor: active ? 'var(--color-primary-soft)' : 'var(--bg-primary)',
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{
                            width: '10px',
                            height: '10px',
                            borderRadius: '999px',
                            backgroundColor: MARKET_CATEGORY_COLORS[cat.category] || '#64748B',
                            flexShrink: 0
                          }} />
                          <span style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-title)' }}>
                            {cat.category}
                          </span>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                            ({cat.count} {cat.count === 1 ? 'item' : 'itens'})
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                            {cat.percentage}%
                          </span>
                          <strong style={{ fontSize: '0.9rem', color: 'var(--text-title)', fontVariantNumeric: 'tabular-nums' }}>
                            {formatBRL(cat.total)}
                          </strong>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Lista dos itens filtrados */}
              <div className="glass-card" style={{ padding: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <h4 style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-title)' }}>
                    {selectedMarketCat ? `Itens de ${selectedMarketCat}` : 'Últimos itens comprados'}
                  </h4>
                  {selectedMarketCat && (
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => setSelectedMarketCat('')}
                      style={{ fontSize: '0.76rem', padding: '4px 8px', borderRadius: '6px', cursor: 'pointer' }}
                    >
                      Limpar filtro
                    </button>
                  )}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                  {filteredAnalyticsItems.map((item) => (
                    <div
                      key={item.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '9px 11px',
                        borderRadius: '10px',
                        backgroundColor: 'var(--bg-primary)',
                        border: '1px solid var(--border-glass)'
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {item.description}
                        </div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          {item.purchased_at} · {item.item_category} · {item.quantity} {item.unit}
                        </div>
                      </div>
                      <strong style={{ fontSize: '0.86rem', color: 'var(--text-title)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                        {formatBRL(item.total_price)}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
