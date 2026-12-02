import React, { useState, useEffect } from 'react';
import { RefreshCw, RotateCcw, CheckCircle2, AlertCircle, X, Search } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { apiFetch } from '../../lib/api';

interface RedeLookupTransactionSummary {
  success: boolean;
  environment: 'sandbox' | 'production';
  isSandbox: boolean;
  transactionId: string;
  reference?: string;
  status: string;
  amount: number;
  authorizationCode?: string;
  nsu?: string;
  refundId?: string;
  returnCode?: string;
  returnMessage?: string;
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
    total_amount: number | null;
    payment_id: number | null;
    payment_status: string | null;
    gateway_transaction_id: string | null;
    active_grants_count: number;
    revoked_grants_count: number;
  } | null;
}

export default function AdminPayments() {
  const [payments, setPayments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [processingRefundId, setProcessingRefundId] = useState<number | null>(null);
  const [confirmPayment, setConfirmPayment] = useState<any | null>(null);
  const [lookupTid, setLookupTid] = useState('');
  const [lookupReference, setLookupReference] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupResult, setLookupResult] = useState<RedeLookupResponse | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const loadPayments = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<any[]>('/api/admin/payments');
      setPayments(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Erro ao carregar pagamentos.' });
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
    setTimeout(() => setFeedback(null), 7000);
  };

  const runRedeLookup = async (tidParam?: string, referenceParam?: string) => {
    const tid = (tidParam ?? lookupTid).trim();
    const reference = (referenceParam ?? lookupReference).trim();
    if (!tid && !reference) {
      showBanner('error', 'Informe um TID ou referência (ORD-{orderId}) para consultar na Rede.');
      return;
    }

    setLookingUp(true);
    setLookupResult(null);
    try {
      const qs = new URLSearchParams();
      if (tid) qs.set('tid', tid);
      if (reference) qs.set('reference', reference);
      const data = await apiFetch<RedeLookupResponse>(`/api/admin/payments/rede/lookup?${qs.toString()}`);
      setLookupResult(data);
    } catch (err: any) {
      showBanner('error', err?.message || 'Falha ao consultar transação na Rede.');
    } finally {
      setLookingUp(false);
    }
  };

  const handleConfirmRefund = async () => {
    if (!confirmPayment) return;
    const paymentId = confirmPayment.id;
    setProcessingRefundId(paymentId);

    try {
      const data = await apiFetch<any>(`/api/admin/payments/${paymentId}/refund`, {
        method: 'POST',
      });
      setConfirmPayment(null);
      const metaParts: string[] = [];
      if (data?.refund?.returnCode) metaParts.push(`código ${data.refund.returnCode}`);
      if (data?.refund?.refundId) metaParts.push(`refundId ${data.refund.refundId}`);
      metaParts.push(`${data.grants_revoked ?? 0} acesso(s) revogado(s)`);
      showBanner('success', `Estorno processado na Rede (${metaParts.join(' · ')}).`);
      await loadPayments();
    } catch (err: any) {
      setConfirmPayment(null);
      showBanner('error', err?.message || 'Erro ao processar estorno na Rede.');
    } finally {
      setProcessingRefundId(null);
    }
  };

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
      <div className="flex items-center justify-between bg-white p-6 rounded-[32px] border border-slate-200">
        <div>
          <h3 className="font-bold text-slate-900 font-display text-lg">Transações & Pagamentos (e.Rede)</h3>
          <p className="text-xs text-slate-500">
            Histórico de cobranças, consulta real na Rede por TID/referência e estornos com revogação seletiva por pedido.
          </p>
        </div>

        <button
          onClick={loadPayments}
          className="p-2.5 text-slate-400 hover:text-slate-700 hover:bg-slate-50 rounded-xl transition-all"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      {/* Live Gateway Lookup */}
      <div className="bg-white p-6 rounded-[32px] border border-slate-200 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-bold text-slate-900 font-display text-sm">
              Consulta Real na API e.Rede v2 (TID e Referência ORD-{'{orderId}'})
            </h4>
            <p className="text-xs text-slate-500">
              Consulta diretamente o gateway Rede (Sandbox ou Produção) e compara com o pedido/acessos no banco.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <input
            type="text"
            placeholder="TID (ex: 100322...)"
            value={lookupTid}
            onChange={e => setLookupTid(e.target.value)}
            className="md:col-span-5 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono outline-none"
          />
          <input
            type="text"
            placeholder="Referência (ex: ORD-123 ou 123)"
            value={lookupReference}
            onChange={e => setLookupReference(e.target.value)}
            className="md:col-span-4 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono outline-none"
          />
          <button
            type="button"
            onClick={() => runRedeLookup()}
            disabled={lookingUp}
            className="md:col-span-3 px-4 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-bold font-display hover:bg-slate-800 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Search size={14} />
            {lookingUp ? 'Consultando...' : 'Consultar na Rede'}
          </button>
        </div>

        {lookupResult && (
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-600">
              <span>Ambiente Rede: <strong>{lookupResult.environment}</strong> ({lookupResult.isSandbox ? 'Sandbox' : 'Produção'})</span>
              <span>Consultado em: {new Date(lookupResult.checkedAt).toLocaleString('pt-BR')}</span>
            </div>

            {lookupResult.byTid && (
              <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                <div className="font-bold text-slate-800 font-display">Consulta por TID</div>
                <div className="font-mono text-[11px] text-slate-700 flex flex-wrap gap-x-4 gap-y-1">
                  <span>Status: <strong>{lookupResult.byTid.status}</strong></span>
                  <span>TID: {lookupResult.byTid.transactionId}</span>
                  {lookupResult.byTid.reference ? <span>Ref: {lookupResult.byTid.reference}</span> : null}
                  {lookupResult.byTid.returnCode ? <span>Código: {lookupResult.byTid.returnCode}</span> : null}
                  {lookupResult.byTid.authorizationCode ? <span>Auth: {lookupResult.byTid.authorizationCode}</span> : null}
                  {lookupResult.byTid.nsu ? <span>NSU: {lookupResult.byTid.nsu}</span> : null}
                  {lookupResult.byTid.refundId ? <span>RefundId: {lookupResult.byTid.refundId}</span> : null}
                </div>
                {lookupResult.byTid.returnMessage && (
                  <div className="text-slate-500">{lookupResult.byTid.returnMessage}</div>
                )}
              </div>
            )}

            {lookupResult.byReference && (
              <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                <div className="font-bold text-slate-800 font-display">
                  Consulta por Referência ({lookupResult.byReference.reference})
                </div>
                {lookupResult.byReference.found && lookupResult.byReference.transaction ? (
                  <div className="font-mono text-[11px] text-slate-700 flex flex-wrap gap-x-4 gap-y-1">
                    <span>Status: <strong>{lookupResult.byReference.transaction.status}</strong></span>
                    <span>TID: {lookupResult.byReference.transaction.transactionId}</span>
                    {lookupResult.byReference.transaction.returnCode ? (
                      <span>Código: {lookupResult.byReference.transaction.returnCode}</span>
                    ) : null}
                    {lookupResult.byReference.transaction.refundId ? (
                      <span>RefundId: {lookupResult.byReference.transaction.refundId}</span>
                    ) : null}
                  </div>
                ) : (
                  <div className="text-slate-500">
                    {lookupResult.byReference.notFound
                      ? `Não encontrada na Rede (código ${lookupResult.byReference.returnCode || '78'}).`
                      : lookupResult.byReference.returnMessage || 'Não foi possível concluir a consulta por referência.'}
                  </div>
                )}
              </div>
            )}

            {lookupResult.localRecord && (
              <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                <div className="font-bold text-slate-800 font-display">
                  Registro Local no EAD (Pedido #{lookupResult.localRecord.order_id})
                </div>
                <div className="font-mono text-[11px] text-slate-700 flex flex-wrap gap-x-4 gap-y-1">
                  <span>Status Pedido: <strong>{lookupResult.localRecord.order_status}</strong></span>
                  <span>Status Pagamento: <strong>{lookupResult.localRecord.payment_status}</strong></span>
                  <span>Acessos ativos: <strong>{lookupResult.localRecord.active_grants_count}</strong></span>
                  <span>Acessos revogados: <strong>{lookupResult.localRecord.revoked_grants_count}</strong></span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Table */}
      <div className="bg-white rounded-[36px] border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50 text-slate-400 text-[10px] font-bold uppercase tracking-[0.2em] border-b border-slate-100">
                <th className="px-8 py-4">ID Transação / Gateway</th>
                <th className="px-6 py-4">Aluna</th>
                <th className="px-6 py-4">Valor</th>
                <th className="px-6 py-4">Método</th>
                <th className="px-6 py-4">Status Gateway</th>
                <th className="px-6 py-4">Data</th>
                <th className="px-8 py-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {payments.map(payment => (
                <tr key={payment.id} className="hover:bg-slate-50/50 transition-colors">
                  <td className="px-8 py-5">
                    <div className="font-bold text-slate-800 text-xs font-mono">{payment.gateway_transaction_id || `TID-${payment.id}`}</div>
                    <div className="text-[10px] text-slate-400 uppercase tabular-nums">
                      Pedido #{payment.order_id} · ORD-{payment.order_id} · e.Rede
                    </div>
                  </td>
                  <td className="px-6 py-5">
                    <div className="font-bold text-slate-800 text-sm font-display">{payment.user?.name || 'Aluna Poli'}</div>
                    <div className="text-xs text-slate-400">{payment.user?.email}</div>
                  </td>
                  <td className="px-6 py-5 font-bold text-slate-900 text-sm font-display tabular-nums">
                    R$ {Number(payment.amount).toFixed(2)}
                  </td>
                  <td className="px-6 py-5 text-xs font-semibold uppercase text-slate-600 tabular-nums">
                    {payment.payment_method === 'pix'
                      ? 'PIX'
                      : `Cartão · ${payment.installments || 1}x`}
                  </td>
                  <td className="px-6 py-5">
                    <span className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider ${
                      payment.status === 'completed' ? 'bg-emerald-100 text-emerald-800' :
                      payment.status === 'refunded' ? 'bg-purple-100 text-purple-800' : 'bg-amber-100 text-amber-800'
                    }`}>
                      {payment.status === 'completed' ? 'Aprovado' : payment.status === 'refunded' ? 'Estornado' : 'Pendente'}
                    </span>
                  </td>
                  <td className="px-6 py-5 text-xs text-slate-400 tabular-nums">
                    {new Date(payment.paid_at || payment.created_at).toLocaleDateString('pt-BR')}
                  </td>
                  <td className="px-8 py-5 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const tid = payment.gateway_transaction_id || '';
                          const ref = `ORD-${payment.order_id}`;
                          setLookupTid(tid);
                          setLookupReference(ref);
                          runRedeLookup(tid, ref);
                        }}
                        className="px-3 py-1.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-xl text-xs font-bold font-display transition-all flex items-center gap-1"
                      >
                        <Search size={12} /> Rede
                      </button>

                      {payment.status === 'completed' && (
                        <button
                          onClick={() => setConfirmPayment(payment)}
                          disabled={processingRefundId === payment.id}
                          className="px-3 py-1.5 bg-rose-50 text-rose-700 hover:bg-rose-100 rounded-xl text-xs font-bold font-display transition-all disabled:opacity-50 flex items-center gap-1.5"
                        >
                          <RotateCcw size={12} /> {processingRefundId === payment.id ? 'Estornando...' : 'Estornar'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {!loading && payments.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-8 py-12 text-center text-xs text-slate-400">
                    Nenhuma transação registrada até o momento.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Refund Confirmation Modal */}
      <AnimatePresence>
        {confirmPayment && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-[32px] shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-4"
            >
              <h4 className="text-base font-bold text-slate-900 font-display">Confirmar Estorno na Rede?</h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                O valor de <strong className="tabular-nums">R$ {Number(confirmPayment.amount).toFixed(2)}</strong> (Pedido #{confirmPayment.order_id}) será estornado e apenas os direitos de acesso originados por este pedido serão revogados.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => setConfirmPayment(null)}
                  disabled={processingRefundId !== null}
                  className="px-4 py-2 text-xs font-bold text-slate-500 hover:bg-slate-100 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleConfirmRefund}
                  disabled={processingRefundId !== null}
                  className="px-5 py-2 bg-rose-600 text-white rounded-xl text-xs font-bold font-display hover:bg-rose-700 disabled:opacity-50"
                >
                  {processingRefundId !== null ? 'Processando...' : 'Confirmar Estorno'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

