import React, { useEffect, useMemo, useState } from 'react';
import {
  RefreshCw,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  X,
  Search,
  Eye,
  ShieldAlert,
  ShieldCheck,
  Filter,
  ArrowLeftRight,
  Clock,
  Ban,
  FlaskConical,
  Building2,
  QrCode,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { apiFetch } from '../../lib/api';
import {
  EnrichedAdminPayment,
  NormalizedPaymentStatus,
  PaymentEnvironment,
  PaymentPeriodFilter,
  computeSeparatedPaymentKpis,
  filterAdminPayments,
  formatCurrencyBRL,
  isPaymentRefundEligible,
  normalizePaymentStatus,
  resolvePaymentEnvironment,
} from '../../lib/adminPaymentsUtils';

interface RedeLookupTransactionSummary {
  success: boolean;
  kind?: 'credit' | 'debit' | 'pix';
  environment: 'sandbox' | 'production';
  isSandbox: boolean;
  financialMode?: string;
  transactionId: string;
  reference?: string;
  status: string;
  amount: number;
  authorizationCode?: string;
  nsu?: string;
  refundId?: string;
  returnCode?: string;
  returnMessage?: string;
  pixTxId?: string;
  pixE2eId?: string;
  pixExpiresAt?: string;
  errorCode?: string;
}

interface RedeLookupResponse {
  environment: 'sandbox' | 'production';
  isSandbox: boolean;
  checkedAt: string;
  query: { tid: string | null; reference: string | null };
  byTid: RedeLookupTransactionSummary | null;
  byReference: {
    found: boolean;
    notFound: boolean;
    reference: string;
    returnCode?: string;
    returnMessage?: string;
    errorCode?: string;
    transaction: RedeLookupTransactionSummary | null;
  } | null;
  localRecord: {
    order_id: number;
    order_status: string | null;
    product_title?: string | null;
    total_amount: number | null;
    payment_id: number | null;
    payment_method?: string | null;
    payment_status: string | null;
    gateway_transaction_id: string | null;
    return_code?: string | null;
    refund_id?: string | null;
    pix_tx_id?: string | null;
    pix_e2e_id?: string | null;
    pix_expires_at?: string | null;
    pix_status?: string | null;
    paid_at?: string | null;
    refunded_at?: string | null;
    active_grants_count: number;
    revoked_grants_count: number;
    grants?: Array<{
      id: number;
      experience_id: number;
      experience_title?: string;
      status: string;
    }>;
  } | null;
}

interface RefundOutcome {
  paymentId: number;
  orderId: number;
  reference: string;
  message: string;
  returnCode?: string | null;
  refundId?: string | null;
  paymentStatus: string;
  orderStatus: string;
  grantsRevoked: number;
  affectedExperienceIds: number[];
  preservedOtherGrants: number;
}

function getStatusBadge(status?: string | null, pixStatus?: string | null): { label: string; className: string } {
  const norm = normalizePaymentStatus(status);
  const pixSub = String(pixStatus || '').trim().toLowerCase();
  switch (norm) {
    case 'completed':
      return { label: 'Aprovado', className: 'bg-emerald-100 text-emerald-800 border-emerald-200' };
    case 'refunded':
      if (pixSub === 'cancelled' || pixSub === 'canceled') {
        return { label: 'Cancelado', className: 'bg-slate-100 text-slate-700 border-slate-300' };
      }
      return { label: 'Estornado', className: 'bg-purple-100 text-purple-800 border-purple-200' };
    case 'failed':
      if (pixSub === 'expired') {
        return { label: 'Expirado', className: 'bg-amber-100 text-amber-800 border-amber-200' };
      }
      if (pixSub === 'cancelled' || pixSub === 'canceled') {
        return { label: 'Cancelado', className: 'bg-slate-100 text-slate-700 border-slate-300' };
      }
      return { label: 'Recusado', className: 'bg-rose-100 text-rose-800 border-rose-200' };
    default:
      return { label: 'Pendente', className: 'bg-amber-100 text-amber-800 border-amber-200' };
  }
}

function getEnvironmentBadge(env: PaymentEnvironment) {
  return env === 'production'
    ? {
        label: 'Production',
        shortLabel: 'Produção',
        className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      }
    : {
        label: 'Sandbox',
        shortLabel: 'Sandbox',
        className: 'bg-amber-50 text-amber-800 border-amber-200',
      };
}

function doesRedeStatusMatchLocal(localStatus: string | null | undefined, redeStatus: string | null | undefined): boolean | null {
  if (!redeStatus) return null;
  const normLocal = normalizePaymentStatus(localStatus);
  const s = redeStatus.trim().toLowerCase();
  if (normLocal === 'completed') return s === 'approved' || s === 'captured' || s === 'paid' || s === 'concluded' || s === 'settled';
  if (normLocal === 'refunded') return s === 'refunded' || s === 'cancelled' || s === 'canceled';
  if (normLocal === 'failed') return s === 'denied' || s === 'declined' || s === 'expired' || s === 'error';
  if (normLocal === 'pending') return s === 'pending';
  return null;
}

export default function AdminPayments() {
  const [payments, setPayments] = useState<EnrichedAdminPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | NormalizedPaymentStatus>('all');
  const [envFilter, setEnvFilter] = useState<'all' | PaymentEnvironment>('all');
  const [periodFilter, setPeriodFilter] = useState<PaymentPeriodFilter>('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  // Standalone direct Rede lookup bar
  const [showDirectLookup, setShowDirectLookup] = useState(false);
  const [lookupTid, setLookupTid] = useState('');
  const [lookupReference, setLookupReference] = useState('');
  const [lookingUpDirect, setLookingUpDirect] = useState(false);
  const [directLookupResult, setDirectLookupResult] = useState<RedeLookupResponse | null>(null);

  // Transaction Detail Modal
  const [selectedPayment, setSelectedPayment] = useState<EnrichedAdminPayment | null>(null);
  const [detailLookupLoading, setDetailLookupLoading] = useState(false);
  const [detailLookupError, setDetailLookupError] = useState<string | null>(null);
  const [detailLookupResult, setDetailLookupResult] = useState<RedeLookupResponse | null>(null);

  // Refund Flow Modal
  const [refundTarget, setRefundTarget] = useState<EnrichedAdminPayment | null>(null);
  const [refundPrecheckLoading, setRefundPrecheckLoading] = useState(false);
  const [refundPrecheckError, setRefundPrecheckError] = useState<string | null>(null);
  const [refundPrecheckResult, setRefundPrecheckResult] = useState<RedeLookupResponse | null>(null);
  const [refundConfirmedCheck, setRefundConfirmedCheck] = useState(false);
  const [processingRefundId, setProcessingRefundId] = useState<number | null>(null);
  const [syncingPixId, setSyncingPixId] = useState<number | null>(null);
  const [refundOutcome, setRefundOutcome] = useState<RefundOutcome | null>(null);
  const [refundError, setRefundError] = useState<string | null>(null);

  const loadPayments = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<EnrichedAdminPayment[]>('/api/admin/payments');
      const list = Array.isArray(data) ? data : [];
      setPayments(list);
      setSelectedPayment(prev => (prev ? list.find(p => p.id === prev.id) || prev : null));
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Erro ao carregar histórico de pagamentos.' });
      setPayments([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPayments();
  }, []);

  const showBanner = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
  };

  const kpis = useMemo(() => computeSeparatedPaymentKpis(payments), [payments]);

  const filteredPayments = useMemo(
    () =>
      filterAdminPayments(payments, {
        search: searchTerm,
        status: statusFilter,
        environment: envFilter,
        period: periodFilter,
        startDate: customStartDate,
        endDate: customEndDate,
      }),
    [payments, searchTerm, statusFilter, envFilter, periodFilter, customStartDate, customEndDate]
  );

  const hasActiveFilters =
    searchTerm.trim() !== '' ||
    statusFilter !== 'all' ||
    envFilter !== 'all' ||
    periodFilter !== 'all';

  const clearFilters = () => {
    setSearchTerm('');
    setStatusFilter('all');
    setEnvFilter('all');
    setPeriodFilter('all');
    setCustomStartDate('');
    setCustomEndDate('');
  };

  const fetchRedeLookup = async (tid?: string | null, reference?: string | null): Promise<RedeLookupResponse> => {
    const qs = new URLSearchParams();
    if (tid && tid.trim()) qs.set('tid', tid.trim());
    if (reference && reference.trim()) qs.set('reference', reference.trim());
    return apiFetch<RedeLookupResponse>(`/api/admin/payments/rede/lookup?${qs.toString()}`);
  };

  const runDirectRedeLookup = async (tidParam?: string, referenceParam?: string) => {
    const tid = (tidParam ?? lookupTid).trim();
    const reference = (referenceParam ?? lookupReference).trim();
    if (!tid && !reference) {
      showBanner('error', 'Informe um TID ou referência (ORD-{orderId}) para consultar na Rede.');
      return;
    }

    setLookingUpDirect(true);
    setDirectLookupResult(null);
    try {
      const data = await fetchRedeLookup(tid, reference);
      setDirectLookupResult(data);
    } catch (err: any) {
      showBanner('error', err?.message || 'Falha ao consultar transação na e.Rede v2.');
    } finally {
      setLookingUpDirect(false);
    }
  };

  const openPaymentDetails = (payment: EnrichedAdminPayment) => {
    setSelectedPayment(payment);
    setDetailLookupResult(null);
    setDetailLookupError(null);
  };

  const runDetailLookup = async (mode: 'both' | 'tid' | 'reference') => {
    if (!selectedPayment) return;
    const tid = mode === 'reference' ? '' : selectedPayment.gateway_transaction_id || '';
    const ref = mode === 'tid' ? '' : selectedPayment.reference || `ORD-${selectedPayment.order_id}`;
    if (!tid && !ref) {
      setDetailLookupError('Esta transação não possui TID nem referência válida para consulta.');
      return;
    }

    setDetailLookupLoading(true);
    setDetailLookupError(null);
    try {
      const data = await fetchRedeLookup(tid, ref);
      setDetailLookupResult(data);
    } catch (err: any) {
      setDetailLookupError(err?.message || 'Erro ao consultar transação na API e.Rede v2.');
    } finally {
      setDetailLookupLoading(false);
    }
  };

  const handleSyncPix = async (payment: EnrichedAdminPayment) => {
    setSyncingPixId(payment.id);
    setDetailLookupError(null);
    try {
      const data = await apiFetch<any>(`/api/admin/payments/${payment.id}/sync-pix`, {
        method: 'POST',
      });
      await loadPayments();
      if (selectedPayment?.id === payment.id) {
        await runDetailLookup('both');
      }
      showBanner('success', data?.message || `Status PIX sincronizado (${data?.pix_status || 'atualizado'}).`);
    } catch (err: any) {
      const msg = err?.message || 'Erro ao sincronizar PIX na e.Rede v2.';
      setDetailLookupError(msg);
      showBanner('error', msg);
    } finally {
      setSyncingPixId(null);
    }
  };

  const runRefundPrecheck = async (payment: EnrichedAdminPayment) => {
    setRefundPrecheckLoading(true);
    setRefundPrecheckError(null);
    setRefundPrecheckResult(null);
    try {
      const data = await fetchRedeLookup(
        payment.gateway_transaction_id || '',
        payment.reference || `ORD-${payment.order_id}`
      );
      setRefundPrecheckResult(data);
    } catch (err: any) {
      setRefundPrecheckError(err?.message || 'Não foi possível consultar a situação atual na e.Rede v2.');
    } finally {
      setRefundPrecheckLoading(false);
    }
  };

  const openRefundModal = (payment: EnrichedAdminPayment) => {
    setRefundTarget(payment);
    setRefundConfirmedCheck(false);
    setRefundOutcome(null);
    setRefundError(null);
    runRefundPrecheck(payment);
  };

  const closeRefundModal = () => {
    if (processingRefundId !== null) return;
    setRefundTarget(null);
    setRefundPrecheckResult(null);
    setRefundPrecheckError(null);
    setRefundConfirmedCheck(false);
    setRefundOutcome(null);
    setRefundError(null);
  };

  const livePrecheckTx =
    refundPrecheckResult?.byTid || refundPrecheckResult?.byReference?.transaction || null;
  const livePrecheckStatus = livePrecheckTx?.status || null;
  const isDuplicateOrIneligibleOnRede =
    Boolean(livePrecheckStatus) &&
    ['refunded', 'cancelled', 'canceled', 'denied', 'declined'].includes(
      livePrecheckStatus!.trim().toLowerCase()
    );

  const handleExecuteRefund = async () => {
    if (!refundTarget) return;
    if (normalizePaymentStatus(refundTarget.status) === 'refunded' || isDuplicateOrIneligibleOnRede) {
      setRefundError('Estorno duplicado bloqueado: a transação já consta como estornada, cancelada ou recusada.');
      return;
    }

    setProcessingRefundId(refundTarget.id);
    setRefundError(null);
    try {
      const data = await apiFetch<any>(`/api/admin/payments/${refundTarget.id}/refund`, {
        method: 'POST',
      });
      setRefundOutcome({
        paymentId: refundTarget.id,
        orderId: refundTarget.order_id,
        reference: refundTarget.reference || `ORD-${refundTarget.order_id}`,
        message: data?.message || 'Estorno processado com sucesso na e.Rede!',
        returnCode: data?.refund?.returnCode || null,
        refundId: data?.refund?.refundId || null,
        paymentStatus: 'refunded',
        orderStatus: 'refunded',
        grantsRevoked: Number(data?.grants_revoked ?? 0),
        affectedExperienceIds: Array.isArray(data?.affected_experience_ids)
          ? data.affected_experience_ids
          : [],
        preservedOtherGrants: Number(refundTarget.other_active_grants_count || 0),
      });
      await loadPayments();
    } catch (err: any) {
      setRefundError(err?.message || 'Erro ao processar estorno administrativo na Rede.');
    } finally {
      setProcessingRefundId(null);
    }
  };

  const renderEnvironmentKpiGroup = (
    title: string,
    subtitle: string,
    bucket: ReturnType<typeof computeSeparatedPaymentKpis>['production'],
    isProduction: boolean
  ) => {
    const Icon = isProduction ? Building2 : FlaskConical;
    return (
      <section
        aria-label={title}
        className={`rounded-[32px] border p-5 sm:p-6 space-y-4 ${
          isProduction
            ? 'bg-white border-emerald-200/80 shadow-xs'
            : 'bg-amber-50/40 border-amber-200/80 shadow-xs'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-9 h-9 rounded-2xl flex items-center justify-center border ${
                isProduction
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-100/80 text-amber-800 border-amber-200'
              }`}
            >
              <Icon size={17} />
            </div>
            <div>
              <h4 className="font-bold text-slate-900 font-display text-sm">{title}</h4>
              <p className="text-[11px] text-slate-500">{subtitle}</p>
            </div>
          </div>
          <span
            className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
              isProduction
                ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                : 'bg-amber-100 text-amber-800 border-amber-200'
            }`}
          >
            {isProduction ? 'Production · Real' : 'Sandbox · Homologação'}
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl p-4 border border-slate-200/80">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <span>Aprovados</span>
              <CheckCircle2 size={14} className="text-emerald-600" />
            </div>
            <div className="text-2xl font-bold text-slate-900 font-display mt-1 tabular-nums">
              {bucket.approvedCount}
            </div>
            <div className="text-[11px] text-slate-500 font-medium tabular-nums mt-0.5">
              {formatCurrencyBRL(bucket.approvedAmount)}
            </div>
          </div>

          <div className="bg-white rounded-2xl p-4 border border-slate-200/80">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <span>Pendentes</span>
              <Clock size={14} className="text-amber-600" />
            </div>
            <div className="text-2xl font-bold text-slate-900 font-display mt-1 tabular-nums">
              {bucket.pendingCount}
            </div>
            <div className="text-[11px] text-slate-500 font-medium mt-0.5">Aguardando captura/PIX</div>
          </div>

          <div className="bg-white rounded-2xl p-4 border border-slate-200/80">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <span>Recusados</span>
              <Ban size={14} className="text-rose-600" />
            </div>
            <div className="text-2xl font-bold text-slate-900 font-display mt-1 tabular-nums">
              {bucket.refusedCount}
            </div>
            <div className="text-[11px] text-slate-500 font-medium mt-0.5">Negados / Falhos</div>
          </div>

          <div className="bg-white rounded-2xl p-4 border border-slate-200/80">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <span>Valores Estornados</span>
              <RotateCcw size={14} className="text-purple-600" />
            </div>
            <div className="text-xl sm:text-2xl font-bold text-purple-900 font-display mt-1 tabular-nums">
              {formatCurrencyBRL(bucket.refundedAmount)}
            </div>
            <div className="text-[11px] text-slate-500 font-medium tabular-nums mt-0.5">
              {bucket.refundedCount} estorno(s)
            </div>
          </div>
        </div>
      </section>
    );
  };

  const detailLiveTx =
    detailLookupResult?.byTid || detailLookupResult?.byReference?.transaction || null;
  const detailStatusSyncMatch = selectedPayment
    ? doesRedeStatusMatchLocal(selectedPayment.status, detailLiveTx?.status)
    : null;

  return (
    <div className="space-y-6">
      <AnimatePresence>
        {feedback && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className={`p-4 rounded-2xl border text-xs font-semibold flex items-center justify-between gap-3 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'success' ? (
                <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle size={16} className="text-rose-600 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
            <button onClick={() => setFeedback(null)} className="text-slate-400 hover:text-slate-700">
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white p-6 rounded-[32px] border border-slate-200">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-widest text-brand-secondary font-display block mb-1">
            Acesso Exclusivo da Administração
          </span>
          <h3 className="font-bold text-slate-900 font-display text-lg sm:text-xl">
            Central de Pagamentos (e.Rede v2)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Histórico financeiro separado por ambiente (Sandbox e Production), conferência ao vivo por TID/referência e estornos com revogação seletiva de acessos.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowDirectLookup(v => !v)}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold font-display border transition-all flex items-center gap-1.5 ${
              showDirectLookup
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Search size={14} />
            <span>Consulta Avulsa na Rede</span>
          </button>

          <button
            type="button"
            onClick={loadPayments}
            aria-label="Atualizar pagamentos"
            className="px-4 py-2.5 bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-bold font-display transition-all flex items-center gap-1.5"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Atualizar</span>
          </button>
        </div>
      </div>

      {/* Separated KPIs: Production vs Sandbox */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {renderEnvironmentKpiGroup(
          'Produção (Resultados Comerciais)',
          'Transações financeiras reais confirmadas em ambiente Production.',
          kpis.production,
          true
        )}
        {renderEnvironmentKpiGroup(
          'Sandbox (Homologação e Testes)',
          'Transações de teste executadas no Sandbox da Rede sem cobrança real.',
          kpis.sandbox,
          false
        )}
      </div>

      {/* Optional Standalone Direct Lookup Panel */}
      <AnimatePresence>
        {showDirectLookup && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="bg-white p-6 rounded-[32px] border border-slate-200 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="font-bold text-slate-900 font-display text-sm">
                    Consulta Avulsa na API e.Rede v2 (TID ou Referência ORD-{'{orderId}'})
                  </h4>
                  <p className="text-xs text-slate-500">
                    Útil para auditar tentativas recusadas ou consultar transações diretamente pelo TID ou pedido sem depender da listagem local.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowDirectLookup(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <input
                  type="text"
                  placeholder="TID da Rede (ex: 100124000000000001)"
                  value={lookupTid}
                  onChange={e => setLookupTid(e.target.value)}
                  className="md:col-span-5 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-brand-secondary"
                />
                <input
                  type="text"
                  placeholder="Referência (ex: ORD-123 ou 123)"
                  value={lookupReference}
                  onChange={e => setLookupReference(e.target.value)}
                  className="md:col-span-4 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-brand-secondary"
                />
                <button
                  type="button"
                  onClick={() => runDirectRedeLookup()}
                  disabled={lookingUpDirect}
                  className="md:col-span-3 px-4 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-bold font-display hover:bg-slate-800 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Search size={14} />
                  {lookingUpDirect ? 'Consultando...' : 'Consultar na Rede'}
                </button>
              </div>

              {directLookupResult && (
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-600">
                    <span>
                      Ambiente Rede: <strong>{directLookupResult.environment}</strong> ({directLookupResult.isSandbox ? 'Sandbox' : 'Produção'})
                    </span>
                    <span>Consultado em: {new Date(directLookupResult.checkedAt).toLocaleString('pt-BR')}</span>
                  </div>

                  {directLookupResult.byTid && (
                    <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                      <div className="font-bold text-slate-800 font-display">Resultado por TID</div>
                      <div className="font-mono text-[11px] text-slate-700 flex flex-wrap gap-x-4 gap-y-1">
                        <span>Status: <strong>{directLookupResult.byTid.status}</strong></span>
                        <span>TID: {directLookupResult.byTid.transactionId}</span>
                        {directLookupResult.byTid.reference ? <span>Ref: {directLookupResult.byTid.reference}</span> : null}
                        {directLookupResult.byTid.pixTxId ? <span>txId: {directLookupResult.byTid.pixTxId}</span> : null}
                        {directLookupResult.byTid.pixE2eId ? <span>E2E: {directLookupResult.byTid.pixE2eId}</span> : null}
                        {directLookupResult.byTid.returnCode ? <span>Código: {directLookupResult.byTid.returnCode}</span> : null}
                        {directLookupResult.byTid.authorizationCode ? <span>Auth: {directLookupResult.byTid.authorizationCode}</span> : null}
                        {directLookupResult.byTid.nsu ? <span>NSU: {directLookupResult.byTid.nsu}</span> : null}
                        {directLookupResult.byTid.refundId ? <span>RefundId: {directLookupResult.byTid.refundId}</span> : null}
                      </div>
                      {directLookupResult.byTid.returnMessage && (
                        <div className="text-slate-500">{directLookupResult.byTid.returnMessage}</div>
                      )}
                    </div>
                  )}

                  {directLookupResult.byReference && (
                    <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                      <div className="font-bold text-slate-800 font-display">
                        Resultado por Referência ({directLookupResult.byReference.reference})
                      </div>
                      {directLookupResult.byReference.found && directLookupResult.byReference.transaction ? (
                        <div className="font-mono text-[11px] text-slate-700 flex flex-wrap gap-x-4 gap-y-1">
                          <span>Status: <strong>{directLookupResult.byReference.transaction.status}</strong></span>
                          <span>TID: {directLookupResult.byReference.transaction.transactionId}</span>
                          {directLookupResult.byReference.transaction.pixTxId ? (
                            <span>txId: {directLookupResult.byReference.transaction.pixTxId}</span>
                          ) : null}
                          {directLookupResult.byReference.transaction.returnCode ? (
                            <span>Código: {directLookupResult.byReference.transaction.returnCode}</span>
                          ) : null}
                          {directLookupResult.byReference.transaction.refundId ? (
                            <span>RefundId: {directLookupResult.byReference.transaction.refundId}</span>
                          ) : null}
                        </div>
                      ) : (
                        <div className="text-slate-500">
                          {directLookupResult.byReference.notFound
                            ? `Não encontrada na Rede (código ${directLookupResult.byReference.returnCode || '78'}).`
                            : directLookupResult.byReference.returnMessage || 'Não foi possível concluir a consulta por referência.'}
                        </div>
                      )}
                    </div>
                  )}

                  {directLookupResult.localRecord && (
                    <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                      <div className="font-bold text-slate-800 font-display">
                        Registro Local (Pedido #{directLookupResult.localRecord.order_id})
                      </div>
                      <div className="font-mono text-[11px] text-slate-700 flex flex-wrap gap-x-4 gap-y-1">
                        <span>Status Pedido: <strong>{directLookupResult.localRecord.order_status}</strong></span>
                        <span>Status Pagamento: <strong>{directLookupResult.localRecord.payment_status}</strong></span>
                        <span>Acessos ativos: <strong>{directLookupResult.localRecord.active_grants_count}</strong></span>
                        <span>Acessos revogados: <strong>{directLookupResult.localRecord.revoked_grants_count}</strong></span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Search & Filters */}
      <div className="bg-white p-5 rounded-[32px] border border-slate-200 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700 font-display">
            <Filter size={14} className="text-brand-secondary" />
            <span>Busca e Filtros do Histórico</span>
            <span className="text-[11px] font-medium text-slate-400 tabular-nums">
              ({filteredPayments.length} de {payments.length} registro{payments.length === 1 ? '' : 's'})
            </span>
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-bold text-brand-secondary hover:underline font-display"
            >
              Limpar filtros
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 relative">
            <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Buscar por aluna, e-mail, nº pedido, ORD-..., TID, txId ou E2E"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-brand-secondary"
            />
          </div>

          <select
            aria-label="Filtrar por ambiente financeiro"
            value={envFilter}
            onChange={e => setEnvFilter(e.target.value as 'all' | PaymentEnvironment)}
            className="md:col-span-2 px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-none focus:border-brand-secondary"
          >
            <option value="all">Todos ambientes</option>
            <option value="production">Production</option>
            <option value="sandbox">Sandbox</option>
          </select>

          <select
            aria-label="Filtrar por status do pagamento"
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as 'all' | NormalizedPaymentStatus)}
            className="md:col-span-2 px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-none focus:border-brand-secondary"
          >
            <option value="all">Todos status</option>
            <option value="completed">Aprovado</option>
            <option value="pending">Pendente</option>
            <option value="failed">Recusado</option>
            <option value="refunded">Estornado</option>
          </select>

          <select
            aria-label="Filtrar por período"
            value={periodFilter}
            onChange={e => setPeriodFilter(e.target.value as PaymentPeriodFilter)}
            className="md:col-span-3 px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-none focus:border-brand-secondary"
          >
            <option value="all">Todo o período</option>
            <option value="today">Hoje</option>
            <option value="7d">Últimos 7 dias</option>
            <option value="30d">Últimos 30 dias</option>
            <option value="90d">Últimos 90 dias</option>
            <option value="custom">Período personalizado</option>
          </select>
        </div>

        {periodFilter === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-600 font-medium">
              <span>De:</span>
              <input
                type="date"
                value={customStartDate}
                onChange={e => setCustomStartDate(e.target.value)}
                className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none"
              />
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-600 font-medium">
              <span>Até:</span>
              <input
                type="date"
                value={customEndDate}
                onChange={e => setCustomEndDate(e.target.value)}
                className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none"
              />
            </label>
          </div>
        )}
      </div>

      {/* Payments Table */}
      <div className="bg-white rounded-[36px] border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50 text-slate-400 text-[10px] font-bold uppercase tracking-[0.16em] border-b border-slate-100">
                <th className="px-6 py-4">Pedido / Ref.</th>
                <th className="px-5 py-4">Aluna</th>
                <th className="px-5 py-4">Produto / Experiência</th>
                <th className="px-5 py-4">Data</th>
                <th className="px-5 py-4">Valor & Forma</th>
                <th className="px-5 py-4">Status</th>
                <th className="px-5 py-4">TID Rede & Ambiente</th>
                <th className="px-6 py-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredPayments.map(payment => {
                const env = resolvePaymentEnvironment(payment);
                const envBadge = getEnvironmentBadge(env);
                const pixSubStatus = payment.pix_status || payment.gateway_response?.pix_status || null;
                const pixTxId = payment.pix_tx_id || payment.gateway_response?.pix_tx_id || null;
                const statusBadge = getStatusBadge(payment.status, pixSubStatus);
                const eligible = isPaymentRefundEligible(payment);
                const txDate = payment.paid_at || payment.created_at;
                const reference = payment.reference || `ORD-${payment.order_id}`;

                return (
                  <tr
                    key={payment.id}
                    className="hover:bg-slate-50/70 transition-colors cursor-pointer"
                    onClick={() => openPaymentDetails(payment)}
                  >
                    <td className="px-6 py-4 align-top">
                      <div className="font-bold text-slate-900 text-xs font-display tabular-nums">
                        Pedido #{payment.order_id}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5">{reference}</div>
                    </td>

                    <td className="px-5 py-4 align-top">
                      <div className="font-bold text-slate-800 text-xs sm:text-sm font-display">
                        {payment.user?.name || 'Aluna Poli'}
                      </div>
                      <div className="text-[11px] text-slate-500">{payment.user?.email || '—'}</div>
                    </td>

                    <td className="px-5 py-4 align-top max-w-[230px]">
                      <div className="font-semibold text-slate-800 text-xs leading-snug">
                        {payment.product_title || `Pedido #${payment.order_id}`}
                      </div>
                      {Array.isArray(payment.experiences) && payment.experiences.length > 0 && (
                        <div className="text-[11px] text-slate-400 mt-0.5 truncate" title={payment.experiences.map(e => e.title).join(', ')}>
                          {payment.experiences.map(e => e.title).join(' · ')}
                        </div>
                      )}
                    </td>

                    <td className="px-5 py-4 align-top text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      <div>{new Date(txDate).toLocaleDateString('pt-BR')}</div>
                      <div className="text-[10px] text-slate-400">
                        {new Date(txDate).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </td>

                    <td className="px-5 py-4 align-top whitespace-nowrap">
                      <div className="font-bold text-slate-900 text-xs sm:text-sm font-display tabular-nums">
                        {formatCurrencyBRL(payment.amount)}
                      </div>
                      <div className="text-[11px] text-slate-500 font-medium tabular-nums mt-0.5">
                        {payment.payment_method === 'pix'
                          ? 'PIX · 1x'
                          : `Cartão · ${payment.installments || 1}x`}
                      </div>
                    </td>

                    <td className="px-5 py-4 align-top whitespace-nowrap">
                      <span className={`inline-flex px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider border ${statusBadge.className}`}>
                        {statusBadge.label}
                      </span>
                      {payment.return_code && (
                        <div className="text-[10px] font-mono text-slate-400 mt-1">
                          Cód: {payment.return_code}
                        </div>
                      )}
                    </td>

                    <td className="px-5 py-4 align-top">
                      <div className="font-mono text-[11px] font-semibold text-slate-700 break-all max-w-[175px]">
                        {payment.gateway_transaction_id || 'Sem TID registrado'}
                      </div>
                      {pixTxId && (
                        <div className="font-mono text-[10px] text-slate-400 break-all max-w-[175px] mt-0.5">
                          txId: {pixTxId}
                        </div>
                      )}
                      <div className="mt-1">
                        <span className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold border ${envBadge.className}`}>
                          {envBadge.label}
                        </span>
                      </div>
                    </td>

                    <td className="px-6 py-4 align-top text-right whitespace-nowrap" onClick={e => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openPaymentDetails(payment)}
                          className="px-3 py-1.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-xl text-xs font-bold font-display transition-all inline-flex items-center gap-1"
                        >
                          <Eye size={12} /> Detalhes
                        </button>

                        {eligible && (
                          <button
                            type="button"
                            onClick={() => openRefundModal(payment)}
                            disabled={processingRefundId === payment.id}
                            className="px-3 py-1.5 bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 rounded-xl text-xs font-bold font-display transition-all disabled:opacity-50 inline-flex items-center gap-1"
                          >
                            <RotateCcw size={12} /> Estornar
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {!loading && filteredPayments.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-8 py-12 text-center text-xs text-slate-400">
                    {payments.length === 0
                      ? 'Nenhuma transação registrada até o momento.'
                      : 'Nenhum pagamento corresponde aos filtros aplicados.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Transaction Details + Live e.Rede v2 Comparison Modal */}
      <AnimatePresence>
        {selectedPayment && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="bg-white rounded-[32px] shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 sm:p-8 space-y-6"
            >
              {/* Modal Header */}
              <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-brand-secondary font-display">
                      Detalhes da Transação
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                        getEnvironmentBadge(resolvePaymentEnvironment(selectedPayment)).className
                      }`}
                    >
                      {getEnvironmentBadge(resolvePaymentEnvironment(selectedPayment)).label}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                        getStatusBadge(
                          selectedPayment.status,
                          selectedPayment.pix_status || selectedPayment.gateway_response?.pix_status
                        ).className
                      }`}
                    >
                      {
                        getStatusBadge(
                          selectedPayment.status,
                          selectedPayment.pix_status || selectedPayment.gateway_response?.pix_status
                        ).label
                      }
                    </span>
                  </div>
                  <h4 className="text-xl font-bold text-slate-900 font-display mt-1">
                    Pedido #{selectedPayment.order_id} · {selectedPayment.reference || `ORD-${selectedPayment.order_id}`}
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {selectedPayment.product_title}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedPayment(null)}
                  className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Core Summary Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Aluna</div>
                  <div className="font-bold text-slate-900 text-sm font-display">
                    {selectedPayment.user?.name || 'Aluna Poli'}
                  </div>
                  <div className="text-slate-500">{selectedPayment.user?.email || '—'}</div>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Pagamento</div>
                  <div className="font-bold text-slate-900 text-sm font-display tabular-nums">
                    {formatCurrencyBRL(selectedPayment.amount)}
                  </div>
                  <div className="text-slate-500">
                    {selectedPayment.payment_method === 'pix'
                      ? 'PIX · À vista (1x)'
                      : `Cartão de Crédito · ${selectedPayment.installments || 1}x`}
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Identificadores & Data</div>
                  <div className="font-mono text-[11px] text-slate-800 break-all">
                    TID: {selectedPayment.gateway_transaction_id || '—'}
                  </div>
                  <div className="text-slate-500 tabular-nums">
                    {new Date(selectedPayment.paid_at || selectedPayment.created_at).toLocaleString('pt-BR')}
                  </div>
                </div>
              </div>

              {/* Live e.Rede v2 Lookup & Side-by-Side Comparison */}
              <div className="rounded-2xl border border-slate-200 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <ArrowLeftRight size={16} className="text-brand-secondary" />
                    <div>
                      <h5 className="font-bold text-slate-900 font-display text-sm">
                        Conferência Direta na API e.Rede v2 vs. Registro Local
                      </h5>
                      <p className="text-[11px] text-slate-500">
                        Consulte a transação ao vivo pelo TID ou pela referência {selectedPayment.reference || `ORD-${selectedPayment.order_id}`}.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={detailLookupLoading}
                      onClick={() => runDetailLookup('both')}
                      className="px-3.5 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold font-display hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5"
                    >
                      <Search size={13} />
                      {detailLookupLoading ? 'Consultando...' : 'Consultar na Rede'}
                    </button>
                    {selectedPayment.payment_method === 'pix' && (
                      <button
                        type="button"
                        disabled={syncingPixId === selectedPayment.id}
                        onClick={() => handleSyncPix(selectedPayment)}
                        className="px-3.5 py-2 bg-brand-primary text-white rounded-xl text-xs font-bold font-display hover:bg-brand-primary/90 disabled:opacity-50 inline-flex items-center gap-1.5"
                      >
                        <RefreshCw size={13} className={syncingPixId === selectedPayment.id ? 'animate-spin' : ''} />
                        {syncingPixId === selectedPayment.id ? 'Sincronizando...' : 'Sincronizar PIX'}
                      </button>
                    )}
                    {selectedPayment.gateway_transaction_id && (
                      <button
                        type="button"
                        disabled={detailLookupLoading}
                        onClick={() => runDetailLookup('tid')}
                        className="px-3 py-2 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-xl text-xs font-bold font-display disabled:opacity-50"
                      >
                        Só TID
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={detailLookupLoading}
                      onClick={() => runDetailLookup('reference')}
                      className="px-3 py-2 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-xl text-xs font-bold font-display disabled:opacity-50"
                    >
                      Só {selectedPayment.reference || `ORD-${selectedPayment.order_id}`}
                    </button>
                  </div>
                </div>

                {detailLookupError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                    <AlertCircle size={14} className="shrink-0" />
                    <span>{detailLookupError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  {/* Local column */}
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                    <div className="font-bold text-slate-800 font-display">Registro Local (Banco EAD)</div>
                    <div className="space-y-1 text-[11px] font-mono text-slate-700">
                      <div>Pagamento: <strong>{selectedPayment.status}</strong></div>
                      <div>Pedido: <strong>{selectedPayment.order_status || '—'}</strong></div>
                      <div>Valor: <strong>{formatCurrencyBRL(selectedPayment.amount)}</strong></div>
                      <div className="break-all">TID: {selectedPayment.gateway_transaction_id || '—'}</div>
                      <div>Return Code: <strong>{selectedPayment.return_code || '—'}</strong></div>
                      {selectedPayment.refund_id && <div className="break-all">Refund ID: <strong>{selectedPayment.refund_id}</strong></div>}
                      {selectedPayment.authorization_code && <div>Auth Code: {selectedPayment.authorization_code}</div>}
                      {selectedPayment.nsu && <div>NSU: {selectedPayment.nsu}</div>}
                      {(selectedPayment.pix_tx_id || selectedPayment.gateway_response?.pix_tx_id) && (
                        <div className="break-all">
                          txId PIX: <strong>{selectedPayment.pix_tx_id || selectedPayment.gateway_response?.pix_tx_id}</strong>
                        </div>
                      )}
                      {(selectedPayment.pix_e2e_id || selectedPayment.gateway_response?.pix_e2e_id) && (
                        <div className="break-all">
                          E2E PIX: <strong>{selectedPayment.pix_e2e_id || selectedPayment.gateway_response?.pix_e2e_id}</strong>
                        </div>
                      )}
                      {(selectedPayment.pix_expires_at || selectedPayment.gateway_response?.pix_expires_at) && (
                        <div>
                          Expira em:{' '}
                          <strong>
                            {new Date(
                              selectedPayment.pix_expires_at || selectedPayment.gateway_response?.pix_expires_at
                            ).toLocaleString('pt-BR')}
                          </strong>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Live Rede column */}
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-800 font-display">Retorno Ao Vivo (e.Rede v2)</span>
                      {detailStatusSyncMatch !== null && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            detailStatusSyncMatch
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                              : 'bg-rose-100 text-rose-800 border-rose-200'
                          }`}
                        >
                          {detailStatusSyncMatch ? 'Sincronizado' : 'Divergência'}
                        </span>
                      )}
                    </div>

                    {!detailLookupResult ? (
                      <p className="text-[11px] text-slate-500 leading-relaxed">
                        Clique em <strong>Consultar na Rede</strong> para comparar o estado real da transação na e.Rede v2 com os dados locais.
                      </p>
                    ) : (
                      <div className="space-y-2 text-[11px] font-mono text-slate-700">
                        <div>
                          Ambiente consultado: <strong>{detailLookupResult.isSandbox ? 'Sandbox' : 'Production'}</strong>
                        </div>
                        {detailLookupResult.byTid && (
                          <div className="p-2.5 rounded-xl bg-white border border-slate-200 space-y-1">
                            <div className="font-sans font-bold text-slate-700">Por TID</div>
                            <div>Status Rede: <strong>{detailLookupResult.byTid.status}</strong></div>
                            <div>Return Code: <strong>{detailLookupResult.byTid.returnCode || '—'}</strong></div>
                            {detailLookupResult.byTid.pixTxId && (
                              <div className="break-all">txId PIX: <strong>{detailLookupResult.byTid.pixTxId}</strong></div>
                            )}
                            {detailLookupResult.byTid.pixE2eId && (
                              <div className="break-all">E2E PIX: <strong>{detailLookupResult.byTid.pixE2eId}</strong></div>
                            )}
                            {detailLookupResult.byTid.pixExpiresAt && (
                              <div>Expiração Rede: {new Date(detailLookupResult.byTid.pixExpiresAt).toLocaleString('pt-BR')}</div>
                            )}
                            {detailLookupResult.byTid.returnMessage && (
                              <div className="font-sans text-slate-500">{detailLookupResult.byTid.returnMessage}</div>
                            )}
                            {detailLookupResult.byTid.refundId && (
                              <div>Refund ID: <strong>{detailLookupResult.byTid.refundId}</strong></div>
                            )}
                            {detailLookupResult.byTid.nsu && <div>NSU: {detailLookupResult.byTid.nsu}</div>}
                            {detailLookupResult.byTid.authorizationCode && (
                              <div>Auth Code: {detailLookupResult.byTid.authorizationCode}</div>
                            )}
                          </div>
                        )}
                        {detailLookupResult.byReference && (
                          <div className="p-2.5 rounded-xl bg-white border border-slate-200 space-y-1">
                            <div className="font-sans font-bold text-slate-700">
                              Por Referência ({detailLookupResult.byReference.reference})
                            </div>
                            {detailLookupResult.byReference.found && detailLookupResult.byReference.transaction ? (
                              <>
                                <div>
                                  Status Rede: <strong>{detailLookupResult.byReference.transaction.status}</strong>
                                </div>
                                <div>
                                  Return Code: <strong>{detailLookupResult.byReference.transaction.returnCode || '—'}</strong>
                                </div>
                                <div>TID: {detailLookupResult.byReference.transaction.transactionId}</div>
                                {detailLookupResult.byReference.transaction.pixTxId && (
                                  <div className="break-all">
                                    txId PIX: <strong>{detailLookupResult.byReference.transaction.pixTxId}</strong>
                                  </div>
                                )}
                                {detailLookupResult.byReference.transaction.refundId && (
                                  <div>Refund ID: <strong>{detailLookupResult.byReference.transaction.refundId}</strong></div>
                                )}
                              </>
                            ) : (
                              <div className="font-sans text-slate-500">
                                {detailLookupResult.byReference.notFound
                                  ? `Não encontrada (código ${detailLookupResult.byReference.returnCode || '78'}).`
                                  : detailLookupResult.byReference.returnMessage || 'Sem retorno da consulta por referência.'}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* PIX Webhook & Reconciliation Timeline */}
              {selectedPayment.payment_method === 'pix' && (
                <div className="rounded-2xl border border-slate-200 p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <QrCode size={16} className="text-brand-secondary" />
                    <h5 className="font-bold text-slate-900 font-display text-sm">
                      Linha do Tempo PIX (Cobrança, Webhooks e Conferências)
                    </h5>
                  </div>
                  {(() => {
                    const events = Array.isArray(selectedPayment.pix_events) && selectedPayment.pix_events.length > 0
                      ? selectedPayment.pix_events
                      : Array.isArray(selectedPayment.gateway_response?.pix_events)
                        ? selectedPayment.gateway_response.pix_events
                        : [];

                    if (events.length === 0) {
                      return (
                        <p className="text-xs text-slate-500">
                          Nenhum evento de webhook (<code className="font-mono">PV.UPDATE_TRANSACTION_PIX</code>) ou consulta registrado ainda para este pagamento.
                        </p>
                      );
                    }

                    return (
                      <div className="divide-y divide-slate-100 rounded-xl border border-slate-100 overflow-hidden">
                        {events.map((ev: any, idx: number) => (
                          <div key={`${ev.timestamp}-${idx}`} className="px-4 py-2.5 bg-white text-xs space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-bold text-slate-800 font-mono text-[11px]">
                                {ev.event || ev.type} · <span className="text-brand-secondary">{ev.status}</span>
                              </span>
                              <span className="text-[11px] text-slate-400 tabular-nums">
                                {ev.timestamp ? new Date(ev.timestamp).toLocaleString('pt-BR') : '—'}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] font-mono text-slate-500">
                              {ev.returnCode ? <span>Código: {ev.returnCode}</span> : null}
                              {ev.txId ? <span>txId: {ev.txId}</span> : null}
                              {ev.e2eId ? <span>E2E: {ev.e2eId}</span> : null}
                            </div>
                            {ev.returnMessage && (
                              <div className="text-[11px] text-slate-600">{ev.returnMessage}</div>
                            )}
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Linked Access Grants */}
              <div className="rounded-2xl border border-slate-200 p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck size={16} className="text-brand-secondary" />
                    <h5 className="font-bold text-slate-900 font-display text-sm">
                      Acessos Vinculados ao Pedido #{selectedPayment.order_id}
                    </h5>
                  </div>
                  {(selectedPayment.other_active_grants_count ?? 0) > 0 && (
                    <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
                      +{selectedPayment.other_active_grants_count} outro(s) acesso(s) manual/de outra compra preservado(s)
                    </span>
                  )}
                </div>

                {(() => {
                  const grantsToShow =
                    detailLookupResult?.localRecord?.grants && detailLookupResult.localRecord.grants.length > 0
                      ? detailLookupResult.localRecord.grants
                      : selectedPayment.order_grants || [];

                  if (grantsToShow.length === 0) {
                    return (
                      <p className="text-xs text-slate-500">
                        Nenhum acesso de origem <code className="font-mono">purchase</code> registrado para este pedido.
                      </p>
                    );
                  }

                  return (
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-100 overflow-hidden">
                      {grantsToShow.map(grant => (
                        <div key={grant.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs bg-white">
                          <div>
                            <span className="font-semibold text-slate-800">
                              {grant.experience_title || `Experiência #${grant.experience_id}`}
                            </span>
                            <span className="text-[11px] font-mono text-slate-400 ml-2">
                              Grant #{grant.id}
                            </span>
                          </div>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              grant.status === 'active'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {grant.status === 'active' ? 'Ativo' : grant.status === 'revoked' ? 'Revogado' : grant.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>

              {/* Detail Modal Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setSelectedPayment(null)}
                  className="px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl font-display"
                >
                  Fechar
                </button>

                {isPaymentRefundEligible(selectedPayment, detailLiveTx?.status) && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedPayment;
                      setSelectedPayment(null);
                      openRefundModal(target);
                    }}
                    className="px-5 py-2.5 bg-rose-600 text-white rounded-xl text-xs font-bold font-display hover:bg-rose-700 inline-flex items-center gap-2"
                  >
                    <RotateCcw size={14} />
                    Solicitar Estorno na Rede
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Refund Confirmation & Post-Refund Result Modal */}
      <AnimatePresence>
        {refundTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="bg-white rounded-[32px] shadow-2xl border border-slate-200 w-full max-w-lg p-6 sm:p-7 space-y-5"
            >
              {refundOutcome ? (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                        <CheckCircle2 size={20} />
                      </div>
                      <div>
                        <h4 className="text-base font-bold text-slate-900 font-display">
                          Estorno Concluído na e.Rede
                        </h4>
                        <p className="text-xs text-slate-500">{refundOutcome.message}</p>
                      </div>
                    </div>
                    <button onClick={closeRefundModal} className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg">
                      <X size={16} />
                    </button>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                    <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                      <div>
                        <span className="text-slate-400 block">Pedido / Ref.</span>
                        <strong className="text-slate-900">#{refundOutcome.orderId} ({refundOutcome.reference})</strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Código de Retorno</span>
                        <strong className="text-slate-900">{refundOutcome.returnCode || '—'}</strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Refund ID (Rede)</span>
                        <strong className="text-slate-900 break-all">{refundOutcome.refundId || '—'}</strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Status Atualizados</span>
                        <strong className="text-purple-800">
                          Pagamento: {refundOutcome.paymentStatus} · Pedido: {refundOutcome.orderStatus}
                        </strong>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-800 font-display">
                        Acessos revogados neste pedido: {refundOutcome.grantsRevoked}
                      </span>
                      {refundOutcome.preservedOtherGrants > 0 && (
                        <span className="text-[11px] text-emerald-700 font-semibold">
                          {refundOutcome.preservedOtherGrants} acesso(s) manual/de outras compras preservado(s)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={closeRefundModal}
                      className="px-5 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-bold font-display hover:bg-slate-800"
                    >
                      Concluir e Voltar ao Histórico
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                        <ShieldAlert size={20} />
                      </div>
                      <div>
                        <h4 className="text-base font-bold text-slate-900 font-display">
                          Confirmar Estorno Administrativo
                        </h4>
                        <p className="text-xs text-slate-500">
                          Verificação prévia na Rede + revogação restrita ao pedido #{refundTarget.order_id}.
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={closeRefundModal}
                      disabled={processingRefundId !== null}
                      className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  {/* Summary of Order, Product, Student, Value */}
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Pedido / Referência</span>
                      <strong className="font-mono text-slate-900">
                        #{refundTarget.order_id} · {refundTarget.reference || `ORD-${refundTarget.order_id}`}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-500">Produto</span>
                      <strong className="text-slate-900 text-right">{refundTarget.product_title}</strong>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-500">Aluna</span>
                      <strong className="text-slate-900 text-right">
                        {refundTarget.user?.name || 'Aluna Poli'} ({refundTarget.user?.email || '—'})
                      </strong>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Valor a estornar</span>
                      <strong className="text-slate-900 font-display text-sm tabular-nums">
                        {formatCurrencyBRL(refundTarget.amount)}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-500">Ambiente / TID</span>
                      <span className="font-mono text-[11px] text-slate-700 text-right break-all">
                        {getEnvironmentBadge(resolvePaymentEnvironment(refundTarget)).label} ·{' '}
                        {refundTarget.gateway_transaction_id}
                      </span>
                    </div>
                  </div>

                  {/* Live Rede Pre-check */}
                  <div className="p-4 rounded-2xl border border-slate-200 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-800 font-display">
                        Situação Atual na API e.Rede v2
                      </span>
                      <button
                        type="button"
                        onClick={() => runRefundPrecheck(refundTarget)}
                        disabled={refundPrecheckLoading}
                        className="text-[11px] font-bold text-brand-secondary hover:underline"
                      >
                        {refundPrecheckLoading ? 'Consultando...' : 'Reconsultar'}
                      </button>
                    </div>

                    {refundPrecheckLoading && (
                      <p className="text-slate-500">Consultando situação real da transação na Rede...</p>
                    )}

                    {refundPrecheckError && (
                      <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
                        {refundPrecheckError}
                      </div>
                    )}

                    {!refundPrecheckLoading && livePrecheckTx && (
                      <div className="font-mono text-[11px] text-slate-700 space-y-1">
                        <div>
                          Status na Rede: <strong>{livePrecheckTx.status}</strong> · Código:{' '}
                          <strong>{livePrecheckTx.returnCode || '—'}</strong>
                        </div>
                        {livePrecheckTx.refundId && (
                          <div>Refund ID existente: <strong>{livePrecheckTx.refundId}</strong></div>
                        )}
                      </div>
                    )}

                    {isDuplicateOrIneligibleOnRede && (
                      <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-semibold">
                        Estorno duplicado bloqueado: a e.Rede já reporta status <strong>{livePrecheckStatus}</strong> para esta transação.
                      </div>
                    )}
                  </div>

                  {/* Selective revocation notice */}
                  <div className="text-[11px] text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-100">
                    Somente os direitos de acesso originados pelo pedido <strong>#{refundTarget.order_id}</strong> serão revogados. Acessos manuais ou provenientes de outras compras serão preservados.
                  </div>

                  {!isDuplicateOrIneligibleOnRede && (
                    <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={refundConfirmedCheck}
                        onChange={e => setRefundConfirmedCheck(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                      />
                      <span>
                        Confirmo administrativamente o estorno de{' '}
                        <strong>{formatCurrencyBRL(refundTarget.amount)}</strong> para o pedido{' '}
                        <strong>#{refundTarget.order_id}</strong>.
                      </span>
                    </label>
                  )}

                  {refundError && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium">
                      {refundError}
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={closeRefundModal}
                      disabled={processingRefundId !== null}
                      className="px-4 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100 rounded-xl font-display"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={handleExecuteRefund}
                      disabled={
                        processingRefundId !== null ||
                        refundPrecheckLoading ||
                        isDuplicateOrIneligibleOnRede ||
                        !refundConfirmedCheck
                      }
                      className="px-5 py-2.5 bg-rose-600 text-white rounded-xl text-xs font-bold font-display hover:bg-rose-700 disabled:opacity-50 inline-flex items-center gap-1.5"
                    >
                      <RotateCcw size={13} />
                      {processingRefundId !== null ? 'Processando Estorno...' : 'Confirmar Estorno na Rede'}
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
