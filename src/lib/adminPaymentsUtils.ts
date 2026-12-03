export type PaymentEnvironment = 'sandbox' | 'production';
export type NormalizedPaymentStatus = 'completed' | 'pending' | 'failed' | 'refunded';
export type PaymentPeriodFilter = 'all' | 'today' | '7d' | '30d' | '90d' | 'custom';

export interface PaymentGrantRecord {
  id: number;
  experience_id: number;
  experience_title?: string;
  status: string;
  origin_type?: string;
  origin_id?: number | null;
}

export interface PixTimelineEventRecord {
  type: 'created' | 'webhook' | 'poll' | 'admin_sync' | 'lookup' | 'refund' | 'error';
  event: string;
  status: string;
  returnCode?: string | null;
  returnMessage?: string | null;
  tid?: string | null;
  txId?: string | null;
  e2eId?: string | null;
  reference?: string | null;
  timestamp: string;
}

export interface EnrichedAdminPayment {
  id: number;
  order_id: number;
  reference: string;
  provider?: string;
  payment_method: string;
  installments: number;
  status: string;
  order_status?: string | null;
  amount: number;
  order_total?: number;
  gateway_transaction_id?: string | null;
  gateway_environment: PaymentEnvironment;
  is_sandbox: boolean;
  environment_inferred?: boolean;
  product_title: string;
  offer_title?: string | null;
  experiences?: Array<{ id: number; title: string }>;
  user?: { id?: number; name?: string; email?: string } | null;
  return_code?: string | null;
  return_message?: string | null;
  refund_id?: string | null;
  authorization_code?: string | null;
  nsu?: string | null;
  pix_tx_id?: string | null;
  pix_e2e_id?: string | null;
  pix_expires_at?: string | null;
  pix_status?: string | null;
  pix_events?: PixTimelineEventRecord[];
  gateway_response?: Record<string, any> | null;
  order_grants?: PaymentGrantRecord[];
  other_active_grants_count?: number;
  paid_at?: string | null;
  refunded_at?: string | null;
  created_at: string;
}

export interface EnvironmentPaymentKpis {
  environment: PaymentEnvironment;
  approvedCount: number;
  approvedAmount: number;
  pendingCount: number;
  refusedCount: number;
  refundedCount: number;
  refundedAmount: number;
  totalCount: number;
}

export interface SeparatedPaymentKpis {
  production: EnvironmentPaymentKpis;
  sandbox: EnvironmentPaymentKpis;
}

export interface PaymentFilterCriteria {
  search?: string;
  status?: 'all' | NormalizedPaymentStatus;
  environment?: 'all' | PaymentEnvironment;
  period?: PaymentPeriodFilter;
  startDate?: string;
  endDate?: string;
  now?: Date;
}

export function normalizePaymentStatus(status?: string | null): NormalizedPaymentStatus {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'completed' || s === 'approved' || s === 'paid' || s === 'concluded' || s === 'settled') return 'completed';
  if (s === 'refunded' || s === 'cancelled' || s === 'canceled') return 'refunded';
  if (s === 'failed' || s === 'denied' || s === 'declined' || s === 'refused' || s === 'expired' || s === 'error') return 'failed';
  return 'pending';
}

export function resolvePaymentEnvironment(payment: {
  gateway_environment?: string | null;
  is_sandbox?: boolean | null;
  gateway_response?: Record<string, any> | null;
}, defaultEnvironment: PaymentEnvironment = 'sandbox'): PaymentEnvironment {
  if (payment.gateway_environment === 'production') return 'production';
  if (payment.gateway_environment === 'sandbox') return 'sandbox';
  if (payment.is_sandbox === false) return 'production';
  if (payment.is_sandbox === true) return 'sandbox';

  const gw = payment.gateway_response;
  if (gw && typeof gw === 'object') {
    if (
      gw.environment === 'production' ||
      gw.is_sandbox === false ||
      gw.isSandbox === false ||
      gw.live_production_settlement === true ||
      gw.financialMode === 'live_production' ||
      gw.financial_mode === 'live_production'
    ) {
      return 'production';
    }
    if (
      gw.environment === 'sandbox' ||
      gw.is_sandbox === true ||
      gw.isSandbox === true ||
      gw.sandbox_confirmed === true ||
      gw.financialMode === 'sandbox_test' ||
      gw.financial_mode === 'sandbox_test'
    ) {
      return 'sandbox';
    }
  }

  return defaultEnvironment;
}

export function isPaymentRefundEligible(
  payment: {
    status?: string | null;
    gateway_transaction_id?: string | null;
    payment_method?: string | null;
  },
  liveRedeStatus?: string | null
): boolean {
  if (normalizePaymentStatus(payment.status) !== 'completed') {
    return false;
  }
  const tid = String(payment.gateway_transaction_id || '').trim();
  if (!tid || tid.startsWith('PIX-SANDBOX-')) {
    return false;
  }
  if (liveRedeStatus) {
    const normalizedLive = liveRedeStatus.trim().toLowerCase();
    if (
      normalizedLive === 'refunded' ||
      normalizedLive === 'cancelled' ||
      normalizedLive === 'canceled' ||
      normalizedLive === 'denied' ||
      normalizedLive === 'declined' ||
      normalizedLive === 'expired'
    ) {
      return false;
    }
  }
  return true;
}

export function computeSeparatedPaymentKpis(
  payments: Array<{
    status?: string | null;
    amount?: number | string | null;
    gateway_environment?: string | null;
    is_sandbox?: boolean | null;
    gateway_response?: Record<string, any> | null;
  }>,
  defaultEnvironment: PaymentEnvironment = 'sandbox'
): SeparatedPaymentKpis {
  const emptyBucket = (environment: PaymentEnvironment): EnvironmentPaymentKpis => ({
    environment,
    approvedCount: 0,
    approvedAmount: 0,
    pendingCount: 0,
    refusedCount: 0,
    refundedCount: 0,
    refundedAmount: 0,
    totalCount: 0,
  });

  const result: SeparatedPaymentKpis = {
    production: emptyBucket('production'),
    sandbox: emptyBucket('sandbox'),
  };

  for (const p of payments) {
    const env = resolvePaymentEnvironment(p, defaultEnvironment);
    const bucket = result[env];
    const status = normalizePaymentStatus(p.status);
    const amount = Number(p.amount || 0);

    bucket.totalCount += 1;
    if (status === 'completed') {
      bucket.approvedCount += 1;
      bucket.approvedAmount += amount;
    } else if (status === 'pending') {
      bucket.pendingCount += 1;
    } else if (status === 'failed') {
      bucket.refusedCount += 1;
    } else if (status === 'refunded') {
      bucket.refundedCount += 1;
      bucket.refundedAmount += amount;
    }
  }

  return result;
}

export function filterAdminPayments<T extends {
  id: number;
  order_id: number;
  reference?: string;
  status?: string | null;
  gateway_transaction_id?: string | null;
  pix_tx_id?: string | null;
  pix_e2e_id?: string | null;
  gateway_environment?: string | null;
  is_sandbox?: boolean | null;
  gateway_response?: Record<string, any> | null;
  product_title?: string | null;
  user?: { name?: string | null; email?: string | null } | null;
  paid_at?: string | null;
  created_at?: string | null;
}>(
  payments: T[],
  criteria: PaymentFilterCriteria,
  defaultEnvironment: PaymentEnvironment = 'sandbox'
): T[] {
  const searchTerm = (criteria.search || '').trim().toLowerCase();
  const statusFilter = criteria.status || 'all';
  const envFilter = criteria.environment || 'all';
  const period = criteria.period || 'all';
  const now = criteria.now || new Date();

  let minTimeMs: number | null = null;
  let maxTimeMs: number | null = null;

  if (period === 'today') {
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    minTimeMs = startOfDay.getTime();
  } else if (period === '7d') {
    minTimeMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  } else if (period === '30d') {
    minTimeMs = now.getTime() - 30 * 24 * 60 * 60 * 1000;
  } else if (period === '90d') {
    minTimeMs = now.getTime() - 90 * 24 * 60 * 60 * 1000;
  } else if (period === 'custom') {
    if (criteria.startDate) {
      const start = new Date(`${criteria.startDate}T00:00:00`);
      if (!Number.isNaN(start.getTime())) minTimeMs = start.getTime();
    }
    if (criteria.endDate) {
      const end = new Date(`${criteria.endDate}T23:59:59.999`);
      if (!Number.isNaN(end.getTime())) maxTimeMs = end.getTime();
    }
  }

  return payments.filter(p => {
    const env = resolvePaymentEnvironment(p, defaultEnvironment);
    if (envFilter !== 'all' && env !== envFilter) return false;

    const normStatus = normalizePaymentStatus(p.status);
    if (statusFilter !== 'all' && normStatus !== statusFilter) return false;

    if (minTimeMs !== null || maxTimeMs !== null) {
      const rawDate = p.paid_at || p.created_at;
      const txMs = rawDate ? new Date(rawDate).getTime() : NaN;
      if (Number.isNaN(txMs)) return false;
      if (minTimeMs !== null && txMs < minTimeMs) return false;
      if (maxTimeMs !== null && txMs > maxTimeMs) return false;
    }

    if (searchTerm) {
      const reference = (p.reference || `ORD-${p.order_id}`).toLowerCase();
      const orderStr = String(p.order_id || '');
      const tid = String(p.gateway_transaction_id || '').toLowerCase();
      const pixTxId = String(p.pix_tx_id || p.gateway_response?.pix_tx_id || '').toLowerCase();
      const pixE2eId = String(p.pix_e2e_id || p.gateway_response?.pix_e2e_id || '').toLowerCase();
      const studentName = String(p.user?.name || '').toLowerCase();
      const studentEmail = String(p.user?.email || '').toLowerCase();
      const productTitle = String(p.product_title || '').toLowerCase();

      const matches =
        reference.includes(searchTerm) ||
        orderStr.includes(searchTerm) ||
        `#${orderStr}`.includes(searchTerm) ||
        tid.includes(searchTerm) ||
        pixTxId.includes(searchTerm) ||
        pixE2eId.includes(searchTerm) ||
        studentName.includes(searchTerm) ||
        studentEmail.includes(searchTerm) ||
        productTitle.includes(searchTerm);

      if (!matches) return false;
    }

    return true;
  });
}

export function formatCurrencyBRL(value: number | string | null | undefined): string {
  return Number(value || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}
