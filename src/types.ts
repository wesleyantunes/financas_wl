// Tipos usados pelo app e pelo servidor (api/).

export interface RawExpense {
  ID?: string;
  id?: string;
  Data?: string | Date;
  data?: string | Date;
  /** Quando a compra foi feita. Em parcelas do cartão, Data é o mês em que a parcela é cobrada. */
  dataCompra?: string;
  Descrição?: string;
  desc?: string;
  Valor?: string | number;
  valor?: string | number;
  Tag?: string;
  tag?: string;
  Compartilhado?: boolean | string;
  ['ID Parcelamento']?: string;
  ['Meio de Pagamento']?: string;
  meioPagamento?: string;
  ['Divisão Wesley (%)']?: string | number;
  divisaoWesley?: string | number;
}

export interface RawRecurringRule {
  ID?: string;
  id?: string;
  Descrição?: string;
  desc?: string;
  ValorEstimado?: string | number;
  ['Valor Estimado']?: string | number;
  ['valor estimado']?: string | number;
  DiaVencimento?: string | number;
  ['Dia Vencimento']?: string | number;
  ['dia vencimento']?: string | number;
  DiaRecebimento?: string | number;
  ['Dia Recebimento']?: string | number;
  ['dia recebimento']?: string | number;
  Tipo?: string;
  tipo?: string;
  Dono?: string;
  dono?: string;
  Ativo?: boolean | string | number;
  ativo?: boolean | string | number;
  start_month?: string | null;
  notes?: string | null;
  skipped_months?: string[];
}

export interface CreditCardItem {
  id: string;
  name: string;
  payment_method: string;
  owner: 'Wesley' | 'Luana';
  closing_day: number;
  due_day: number;
  color: string;
  has_additional_luana: boolean;
  anticipate_weekend_closing?: boolean;
  active: boolean;
  created_at?: string;
}

/** Pagamento confirmado de uma fatura ou de uma conta avulsa. */
export interface PaymentRecord {
  id: string;
  paid_at: string;
  amount: number;
}

/** Fatura de cartão ou lançamento avulso que precisa ser confirmado quando for pago. */
export interface Bill {
  id: string;
  kind: 'invoice' | 'expense' | 'transfer';
  /** Lançamentos cobertos por este pagamento */
  expenseIds: string[];
  description: string;
  value: number;
  dueDate: string;
  owner: 'Wesley' | 'Luana' | 'Compartilhado';
  payment: PaymentRecord | null;
}
